using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// 两种窗口共用浏览器配置和本地图片服务。各自只接收自己页面的命令。
internal static class DesktopWeb
{
    public sealed class Message
    {
        public double[] alignment { get; set; }
        public int id { get; set; }
        public string tab { get; set; }
        public string cmd { get; set; }
        public string data { get; set; }
        public string lockBox { get; set; }
        public string theme { get; set; }
    }

    // 每个窗口有独立队列。退出 WebView2 的回调后再处理命令，避免系统对话框嵌套消息循环。
    public static void Listen(CoreWebView2 core,Control owner,Func<bool> closing,Action<Message> handle,Action<int,string> receivePose=null)
    {
        var messages=new PageMessageQueue(owner,msg=>{
            if (!closing()&&!owner.IsDisposed) owner.BeginInvoke(new Action(()=>handle(msg)));
        });
        core.WebMessageReceived+=(sender,e)=>{
            if (e.Source!="about:blank"||closing()) return;
            string raw=e.WebMessageAsJson;
            // 实时帧独立编号。文档窗口不接收骨骼数据，备忘录的保存队列仍按原顺序处理。
            if(receivePose!=null && raw.StartsWith("\"pose17|",StringComparison.Ordinal)){
                if(raw.Length>2400050)return;
                string wire=e.TryGetWebMessageAsString();
                int end=wire.IndexOf('|',7),number;
                if(end>7&&end<22&&Int32.TryParse(wire.Substring(7,end-7),out number))
                    receivePose(number,wire.Substring(end+1));
                return;
            }
            messages.Enqueue(raw);
        };
    }

    public static async Task<CoreWebView2> Attach(WebView2 web,Form owner)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(Program.PrepareLoader());
        var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.RuntimeDir,"WebView2"),null);
        var options=env.CreateCoreWebView2ControllerOptions();
        options.IsInPrivateModeEnabled=true;
        if (owner.IsDisposed) return null;
        await web.EnsureCoreWebView2Async(env,options);
        if (owner.IsDisposed) return null;
        var core=web.CoreWebView2;
        web.AllowExternalDrop=false;
        var prefs=core.Settings;
        prefs.IsStatusBarEnabled=false;
        prefs.IsZoomControlEnabled=false;
        prefs.AreDefaultContextMenusEnabled=false;
        prefs.AreBrowserAcceleratorKeysEnabled=false;
        prefs.AreDevToolsEnabled=false;
        prefs.AreHostObjectsAllowed=false;
        prefs.IsPasswordAutosaveEnabled=false;
        prefs.IsGeneralAutofillEnabled=false;
        prefs.IsWebMessageEnabled=true;
        core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
        core.DownloadStarting+=(s,e)=>e.Cancel=true;
        core.NewWindowRequested+=(sender,e)=>OpenExternalLink(owner,e);
        LocalImages.Register(core);
        // 只允许一次 NavigateToString。导航事件可能是 data URL，页面消息来自 about:blank。
        bool initialNavigation=true;
        core.NavigationStarting+=(s,e)=>{
            string uri=initialNavigation?e.Uri:null;
            if (uri==null || !(uri=="about:blank" || uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase)))
                e.Cancel=true;
            initialNavigation=false;
        };
        return core;
    }

    public static void Show(CoreWebView2 core,string page)
    {
        using (var reader=new StreamReader(Program.Resource(page)))
            core.NavigateToString(reader.ReadToEnd());
    }

    public static void OpenWithShell(string name,string args="")
    {
        using (Process.Start(new ProcessStartInfo(name,args){UseShellExecute=true})) {}
    }
    static void OpenExternalLink(Form panel,CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled=true;
        Uri uri;
        if (!e.IsUserInitiated || !Uri.TryCreate(e.Uri,UriKind.Absolute,out uri) || uri.UserInfo.Length!=0 ||
            (uri.Scheme!=Uri.UriSchemeHttp && uri.Scheme!=Uri.UriSchemeHttps)) return;
        panel.BeginInvoke(new Action(()=>{
            try { OpenWithShell(uri.AbsoluteUri); }
            catch (Exception) {MessageBox.Show(panel,"无法打开网页，请检查网址或默认浏览器。",Program.Name);}
        }));
    }

    public static void OfferRuntime()
    {
        if (MessageBox.Show("运行"+Program.Name+"需要 Microsoft Edge WebView2 运行时。现在打开微软下载页吗？",Program.Name,
            MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
            OpenWithShell("https://developer.microsoft.com/microsoft-edge/webview2/");
    }

    public static async Task CopyImages(Form owner,JavaScriptSerializer json,string data)
    {
        var parts=json.Deserialize<ImageClipboard.Part[]>(data);
        var content=await Task.Run(()=>ImageClipboard.Build(parts));
        try {
            if (!owner.IsDisposed) Clipboard.SetDataObject(content,true,5,40);
        } catch (ExternalException) {
            throw new InvalidOperationException("剪贴板正忙，请重试");
        } finally {ImageClipboard.Release(content);}
    }
    public static void WriteText(string text)
    {
        Clipboard.SetText(Regex.Replace(text,@"\r\n?|\n",Environment.NewLine),TextDataFormat.UnicodeText);
    }
}

// 大型保存消息只在后台解码。队列只在 UI 线程操作，同一时间最多有一次解码，
// 因此紧随其后的快捷键、另存和退出请求不会越过一条尚未解码的保存消息。
internal sealed class PageMessageQueue
{
    const int AsyncThreshold=32*1024;
    readonly Queue<string> pending=new Queue<string>();
    readonly JavaScriptSerializer reader=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
    readonly Control owner;
    readonly Action<DesktopWeb.Message> dispatch;
    public PageMessageQueue(Control panel,Action<DesktopWeb.Message> handler) {owner=panel;dispatch=handler;}

    DesktopWeb.Message Decode(string raw)
    {
        try {return reader.Deserialize<DesktopWeb.Message>(raw);}
        catch (ArgumentException) {return null;}
        catch (InvalidOperationException) {return null;}
        catch (FormatException) {return null;}
        catch (OverflowException) {return null;}
    }
    public void Enqueue(string raw)
    {
        pending.Enqueue(raw);
        if (pending.Count==1) Drain();
    }
    void Complete(DesktopWeb.Message msg)
    {
        try {if (msg!=null) dispatch(msg);}
        finally {pending.Dequeue();}
    }
    void DecodeLarge(string raw)
    {
        Task.Run(()=>{
            var msg=Decode(raw);
            // WebView 的回调不一定有 WinForms 同步上下文，明确回到窗口线程。
            try {owner.BeginInvoke(new Action(()=>{Complete(msg);Drain();}));}
            catch (InvalidOperationException) {} // 窗口退出，句柄已释放。
        });
    }
    void Drain()
    {
        while (pending.Count!=0) {
            var raw=pending.Peek();
            // 异步解码期间保留队首，避免第二条消息同时启动 Drain。
            if (raw.Length>=AsyncThreshold) { DecodeLarge(raw);return; }
            Complete(Decode(raw));
        }
    }
}
