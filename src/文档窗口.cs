using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// 标签 ID 不随另存为改变。每个标签保留自己的文件快照、编码、换行和冲突检测状态。
internal sealed class DocumentTabs
{
    readonly Dictionary<string,MarkdownFile> files=new Dictionary<string,MarkdownFile>();
    readonly List<string> offered=new List<string>();
    // 窗口关闭后清空。只记已授权的路径，不保留被放弃的正文。
    readonly List<string> closed=new List<string>();

    public void Offer(string[] paths) { offered.AddRange(paths); }
    public void Accept(string path)
    {
        if (!offered.Remove(path)) throw new InvalidOperationException("请先选择要打开的文档。");
    }

    public string Find(string path)
    {
        foreach (var item in files)
            if (String.Equals(item.Value.FilePath,path,StringComparison.OrdinalIgnoreCase)) return item.Key;
        return null;
    }

    public string Add(MarkdownFile file)
    {
        string id=Guid.NewGuid().ToString("N");
        files.Add(id,file);
        return id;
    }

    public MarkdownFile Get(string id)
    {
        MarkdownFile file;
        if (id==null||!files.TryGetValue(id,out file)) throw new InvalidOperationException("文档已经关闭。");
        return file;
    }

    public void CheckTarget(string id,string path)
    {
        string other=Find(path);
        if (other!=null&&other!=id) throw new IOException("该文件已在其他标签页打开，请选择其他文件名。");
    }

    public void Replace(string id,MarkdownFile file) {files[id]=file;}
    public void Release(string id)
    {
        string path=Get(id).FilePath;
        files.Remove(id);
        closed.RemoveAll(p=>String.Equals(p,path,StringComparison.OrdinalIgnoreCase));
        closed.Add(path);
        if (closed.Count>20) closed.RemoveAt(0);
    }

    public string RecentlyClosed()
    {
        while (closed.Count>0) {
            string path=closed[closed.Count-1];
            closed.RemoveAt(closed.Count-1);
            if (Find(path)==null) return path;
        }
        return null;
    }
}

internal sealed class DocumentWindow : Form
{
    readonly WebView2 web=new WebView2();
    readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
    readonly DocumentTabs tabs=new DocumentTabs();
    readonly SemaphoreSlim transfer=new SemaphoreSlim(1,1);
    readonly Queue<string> startup;
    readonly DocumentInstance instance;
    readonly Label loading;
    readonly DocumentTheme theme=new DocumentTheme();
    string lastTheme;
    CoreWebView2 core;
    string active,startupError;
    bool ready,dirty,closing,closePending;
    int jobs;

    public DocumentWindow(string[] paths,DocumentInstance owner)
    {
        startup=new Queue<string>(paths);
        instance=owner;
        AutoScaleMode=AutoScaleMode.None;
        StartPosition=FormStartPosition.Manual;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        float scale;
        using (var g=Graphics.FromHwnd(IntPtr.Zero)) scale=g.DpiX/96f;
        MinimumSize=new Size((int)(360*scale),(int)(280*scale));
        int w=Math.Min(area.Width,(int)(900*scale)),h=Math.Min(area.Height,(int)(760*scale));
        Bounds=new Rectangle(area.X+(area.Width-w)/2,area.Y+(area.Height-h)/2,w,h);
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var colors=DocumentTheme.Read().Split(',');
        BackColor=web.DefaultBackgroundColor=ColorTranslator.FromHtml(colors[1]);
        web.Dock=DockStyle.Fill;
        Controls.Add(web);
        loading=new Label {Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,ForeColor=ColorTranslator.FromHtml(colors[2]),
            Text="正在打开 "+Path.GetFileName(paths[0])+"…"};
        Controls.Add(loading);
        loading.BringToFront();
        UpdateTitle();
    }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attr,ref int value,int size);

    void SetFrame(Color surface)
    {
        // 不支持自定义标题栏颜色的 Windows 版本会保留系统配色。
        int dark=surface.GetBrightness()<.5f?1:0;
        int color=ColorTranslator.ToWin32(surface);
        DwmSetWindowAttribute(Handle,20,ref dark,sizeof(int));
        DwmSetWindowAttribute(Handle,35,ref color,sizeof(int));
        if (BackColor!=surface) BackColor=web.DefaultBackgroundColor=surface;
    }

    void SyncTheme()
    {
        if (closing||IsDisposed||core==null) return;
        var value=DocumentTheme.Read();
        if (lastTheme==value) return;
        core.PostWebMessageAsJson(json.Serialize(new {cmd="theme",theme=value.Split(',')[0]}));
        lastTheme=value;
    }

    void UpdateTitle()
    {
        string name=Path.GetFileName(active==null?startup.Peek():tabs.Get(active).FilePath);
        Text=(dirty?"* ":"")+name+" - "+Program.Name;
    }

    void Offer(string[] paths,string origin=null,string fragment=null)
    {
        if (paths==null||paths.Length==0||closing||IsDisposed) return;
        if (!ready) {
            foreach (string path in paths) startup.Enqueue(path);
            return;
        }
        tabs.Offer(paths);
        core.PostWebMessageAsJson(json.Serialize(new {cmd="openPaths",paths=paths,origin=origin,fragment=fragment}));
    }

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        if (ready && !closing && !IsDisposed) {
            SyncTheme();
            core.PostWebMessageAsJson("{\"cmd\":\"activated\"}");
        }
    }

    bool ActivateDocuments(string[] paths)
    {
        if (closing||IsDisposed) return false;
        Offer(paths);
        if (WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
        Activate();
        BringToFront();
        return true;
    }

    async Task OpenFirst()
    {
        // 多选时首个文件可能恰好被移动，继续尝试后面的文档。
        while (startup.Count>0) {
            string path=startup.Dequeue();
            try {
                active=tabs.Add(await Task.Run(()=>MarkdownFile.Open(path)));
                if (!IsDisposed) UpdateTitle();
                return;
            } catch (Exception ex) {
                if (startup.Count==0) throw;
                startupError="未能打开 "+Path.GetFileName(path)+"。"+ex.Message;
            }
        }
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try {
            SetFrame(BackColor);
            var incoming=instance.Listen(ActivateDocuments);
            await OpenFirst();
            if (IsDisposed) return;
            core=await DesktopWeb.Attach(web,this);
            if (IsDisposed) return;
            DesktopWeb.Listen(core,this,()=>closing,HandleMessage);
            core.ProcessFailed+=(s,f)=>{
                if (f.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    f.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    BeginInvoke(new Action(()=>Fail("文档界面意外退出。请重新打开文件。")));
            };
            core.NavigationCompleted+=(s,n)=>{
                if (!n.IsSuccess && !ready && !IsDisposed)
                    BeginInvoke(new Action(()=>Fail("文档界面加载失败。")));
            };
            DesktopWeb.Show(core,"document.html");
            try {await incoming;}
            catch (Exception) {
                // 接收其他进程的请求失败时，仍允许当前文档编辑、保存和正常关闭。
                if (!closing) core.PostWebMessageAsJson("{\"cmd\":\"openError\",\"error\":\"无法接收其他窗口传入的文件，请保存后重启文档窗口。\"}");
            }
        } catch (WebView2RuntimeNotFoundException) {
            DesktopWeb.OfferRuntime();
            if (!IsDisposed) Close();
        } catch (Exception ex) {Fail(ex.GetBaseException().Message);}
    }

    void Fail(string message)
    {
        if (closing || IsDisposed) return;
        closing=true;
        MessageBox.Show(this,message,Program.Name,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!closing && e.CloseReason==CloseReason.UserClosing) {
            if (jobs>0) {e.Cancel=true;closePending=true;}
            else if (ready) {
                e.Cancel=true;
                core.PostWebMessageAsJson("{\"cmd\":\"requestClose\"}");
            }
        }
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) {closing=true;theme.Dispose();}
        base.Dispose(disposing);
    }


    // 文档窗口的键位只跟随当前 Windows 用户，独立于备忘录的数据文件。
    const string SettingsKey=@"Software\"+Program.StorageId;
    const string DocumentKeys="DocumentKeys";

    static string NormalizeKeys(string raw)
    {
        const string invalid="文档快捷键格式无效。";
        if (String.IsNullOrWhiteSpace(raw)||raw.Length>8192) throw new InvalidDataException(invalid);
        var serializer=new JavaScriptSerializer {MaxJsonLength=8192,RecursionLimit=4};
        Dictionary<string,object> keys;
        try {keys=serializer.DeserializeObject(raw) as Dictionary<string,object>;}
        catch (ArgumentException) {throw new InvalidDataException(invalid);}
        catch (InvalidOperationException) {throw new InvalidDataException(invalid);}
        if (keys==null) throw new InvalidDataException(invalid);
        foreach (var entry in keys) {
            string chord=entry.Value as string;
            if (String.IsNullOrWhiteSpace(entry.Key)||entry.Key.Length>64||chord==null||chord.Length>64)
                throw new InvalidDataException(invalid);
        }
        return keys.Count==0?null:serializer.Serialize(keys);
    }

    static string ReadDocumentKeys()
    {
        using (var key=Registry.CurrentUser.OpenSubKey(SettingsKey)) {
            if (key==null) return null;
            string raw=key.GetValue(DocumentKeys,null,RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
            return raw==null?null:NormalizeKeys(raw);
        }
    }

    static void SaveDocumentKeys(string raw)
    {
        string value=NormalizeKeys(raw);
        if (value==null) {
            using (var key=Registry.CurrentUser.OpenSubKey(SettingsKey,true))
                if (key!=null) key.DeleteValue(DocumentKeys,false);
            return;
        }
        using (var key=Registry.CurrentUser.CreateSubKey(SettingsKey))
            key.SetValue(DocumentKeys,value,RegistryValueKind.String);
    }

    object Snapshot(string id,bool includeText)
    {
        var file=tabs.Get(id);
        if (file.Text!=null) tabs.Replace(id,file.ForTracking());
        return new {tab=id,path=file.FilePath,encoding=file.EncodingName,newline=file.NewlineName,monitor=true,
            readOnly=file.ReadOnly,text=includeText?file.Text:null};
    }

    // 串行处理读写及关闭，避免另存为与新开的标签同时占用同一路径。
    async Task<object> ChangeFile(DesktopWeb.Message m)
    {
        jobs++;
        await transfer.WaitAsync();
        try {
            if (m.cmd=="read") {
                if (!ready && String.IsNullOrEmpty(m.data)) {
                    theme.Listen(SyncTheme);
                    SyncTheme();
                    return Snapshot(active,true);
                }
                tabs.Accept(m.data);
                string previous=tabs.Find(m.data);
                if (previous!=null) return Snapshot(previous,false);
                var opened=await Task.Run(()=>MarkdownFile.Open(m.data));
                return Snapshot(tabs.Add(opened),true);
            }
            var source=tabs.Get(m.tab);
            if (m.cmd=="checkDisk") return await Task.Run(()=>source.MatchesDisk());
            if (m.cmd=="previewDisk") return await Task.Run(()=>MarkdownFile.Open(source.FilePath).Text);
            if (m.cmd=="release") {
                tabs.Release(m.tab);
                return null;
            }
            string path=source.FilePath;
            if (m.cmd=="saveAs") {
                path=MarkdownLauncher.SaveAs(this,path);
                if (path==null) return null;
                tabs.CheckTarget(m.tab,path);
            }
            bool reload=m.cmd=="reload";
            var file=await Task.Run(()=>reload?MarkdownFile.Open(path):
                m.cmd=="saveAs"?source.SaveAs(path,m.data):source.Save(m.data));
            tabs.Replace(m.tab,file);
            if (active==m.tab&&!closing) UpdateTitle();
            return Snapshot(m.tab,reload);
        } finally {
            jobs--;
            transfer.Release();
        }
    }

    // 只接受本窗口提供的文件和标签 ID，不允许从网页传入任意文档读写路径。
    async void HandleMessage(DesktopWeb.Message m)
    {
        if (closing) return;
        object value=null;
        string error=null,code=null;
        try {
            switch (m.cmd) {
                case "themeFrame":
                    if (m.data!=null && System.Text.RegularExpressions.Regex.IsMatch(m.data,@"\A#[a-fA-F0-9]{6}\z"))
                        SetFrame(ColorTranslator.FromHtml(m.data));
                    return;
                case "ready":
                    if (!ready) {
                        ready=true;
                        loading.Dispose();
                        if (ContainsFocus||ActiveForm==this) web.Focus();
                        if (startupError!=null) core.PostWebMessageAsJson(json.Serialize(
                            new {cmd="openError",error=startupError}));
                        Offer(startup.ToArray());
                        startup.Clear();
                    }
                    return;
                case "failed": Fail(m.data??"文档加载失败。");return;
                case "dirty":
                    tabs.Get(m.tab);
                    active=m.tab;
                    dirty=m.data=="1";
                    UpdateTitle();
                    return;
                case "close":
                    if (jobs>0) {closePending=true;return;}
                    closing=true;Close();return;
                case "open":
                    Offer(MarkdownLauncher.PickFiles(this,tabs.Get(m.tab).FilePath));
                    break;
                case "reopen":
                    string recent=tabs.RecentlyClosed();
                    if (recent!=null) Offer(new[]{recent});
                    value=recent!=null;
                    break;
                case "openLocalLink":
                    string documentPath=tabs.Get(m.tab).FilePath,selected=null;
                    await Task.Run(()=>DocumentLink.Open(documentPath,m.data,path=>selected=path));
                    if (selected!=null) Offer(new[]{selected},m.tab,DocumentLink.Fragment(m.data));
                    break;
                case "read": case "release": case "save": case "saveAs": case "reload": case "checkDisk": case "previewDisk":
                    value=await ChangeFile(m);
                    break;
                case "readDocumentKeys": value=ReadDocumentKeys();break;
                case "saveDocumentKeys": SaveDocumentKeys(m.data);break;
                case "imageStamp": value=await Task.Run(()=>LocalImages.Stamp(m.data));break;
                case "imageFolder": await Task.Run(()=>LocalImages.ShowFolder(m.data));break;
                case "copyImages": await DesktopWeb.CopyImages(this,json,m.data);break;
                case "writeText": DesktopWeb.WriteText(m.data);break;
                case "pickImage":
                    using (var dlg=new OpenFileDialog {Title="插入图片",Filter=LocalImages.Filter,
                        InitialDirectory=Path.GetDirectoryName(tabs.Get(m.tab).FilePath),RestoreDirectory=true}) {
                        if (dlg.ShowDialog(this)==DialogResult.OK)
                            value=await Task.Run(()=>LocalImages.CheckSelection(dlg.FileName));
                    }
                    break;
                default: throw new InvalidOperationException("文档不支持此操作。");
            }
        } catch (Exception ex) {
            error=ex.Message;
            if (ex is MarkdownConflictException) code="conflict";
        }
        if (closing || IsDisposed) return;
        if (m.id>0) core.PostWebMessageAsJson(json.Serialize(new {id=m.id,value=value,error=error,code=code}));
        if (closePending && jobs==0) {closePending=false;Close();}
    }
}
