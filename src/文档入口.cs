using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class MarkdownLauncher
{
    const string Filter="Markdown 文档 (*.md)|*.md";

    internal static void Run(string[] args)
    {
        var paths=args.Select(MarkdownFile.ValidatePath).ToArray();
        using (var instance=DocumentInstance.Acquire(paths)) {
            if (instance==null) return;
            using (var window=new DocumentWindow(paths,instance)) Application.Run(window);
        }
    }

    public static void Launch(string[] paths)
    {
        string args=String.Join(" ",paths.Select(path=>"\""+MarkdownFile.ValidatePath(path)+"\""));
        using (Process.Start(new ProcessStartInfo(Application.ExecutablePath,args) {UseShellExecute=false})) {}
    }

    public static string[] PickFiles(Form owner,string current=null)
    {
        using (var dialog=new OpenFileDialog {Title="打开 Markdown 文件",Multiselect=true,CheckFileExists=true,
            DefaultExt="md",Filter=Filter,RestoreDirectory=true}) {
            if (!String.IsNullOrEmpty(current)) dialog.InitialDirectory=Path.GetDirectoryName(current);
            return dialog.ShowDialog(owner)==DialogResult.OK?dialog.FileNames.Select(MarkdownFile.ValidatePath).ToArray():null;
        }
    }

    public static string SaveAs(Form owner,string current)
    {
        using (var dialog=new SaveFileDialog {Title="另存为",OverwritePrompt=true,FileName=Path.GetFileName(current),
            DefaultExt="md",Filter=Filter,RestoreDirectory=true,InitialDirectory=Path.GetDirectoryName(current)}) {
            return dialog.ShowDialog(owner)==DialogResult.OK?MarkdownFile.ValidatePath(dialog.FileName):null;
        }
    }
}

// 同一用户、登录会话、桌面共用一个文档窗口。管道只接收完整 .md 路径，不传文档内容。
internal sealed class DocumentInstance : IDisposable
{
    const int MaxBytes=128*1024;
    static readonly Encoding Utf8=new UTF8Encoding(false,true);
    readonly Mutex owner;
    readonly string key;
    readonly PipeSecurity permissions=new PipeSecurity();
    NamedPipeServerStream server;
    bool disposed;

    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(
        IntPtr obj,int info,StringBuilder result,int length,out int needed);
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(
        Microsoft.Win32.SafeHandles.SafePipeHandle pipe,out int process);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);

    internal static string Key()
    {
        var desktop=new StringBuilder(256);
        int needed;
        if (!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()),2,desktop,desktop.Capacity*2,out needed))
            throw new IOException("无法识别当前桌面。");
        using (var process=Process.GetCurrentProcess())
        using (var user=WindowsIdentity.GetCurrent())
            return "DangoMemo.Markdown.Tabs."+user.User.Value+"."+process.SessionId+"."+desktop;
    }

    DocumentInstance(string key,Mutex owner)
    {
        this.key=key;
        this.owner=owner;
        permissions.SetAccessRuleProtection(true,false);
        permissions.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
            PipeAccessRights.FullControl,AccessControlType.Deny));
        using (var user=WindowsIdentity.GetCurrent())
            permissions.AddAccessRule(new PipeAccessRule(user.User,PipeAccessRights.FullControl,AccessControlType.Allow));
    }

    public static DocumentInstance Acquire(string[] paths)
    {
        string key=Key();
        var clock=Stopwatch.StartNew();
        do {
            bool first;
            var gate=new Mutex(false,@"Local\"+key,out first);
            if (first) return new DocumentInstance(key,gate);
            // 不持有其他实例的互斥句柄，保证旧窗口退出时可以重新取得所有权。
            gate.Dispose();
            if (Forward(key,paths)) return null;
            Thread.Sleep(30);
        } while (clock.ElapsedMilliseconds<6000);
        throw new IOException("文档窗口暂时没有响应，请稍后重试。");
    }

    static bool Forward(string key,string[] paths)
    {
        byte[] data=Utf8.GetBytes(String.Join("\n",paths));
        if (data.Length>MaxBytes) throw new IOException("文件路径过多，请分批打开。");
        try {
            using (var pipe=new NamedPipeClientStream(".",key,PipeDirection.InOut,PipeOptions.Asynchronous,
                TokenImpersonationLevel.Identification)) {
                pipe.Connect(250);
                int process;
                if (GetNamedPipeServerProcessId(pipe.SafePipeHandle,out process)) AllowSetForegroundWindow(process);
                if (!pipe.WriteAsync(data,0,data.Length).Wait(2000)) return false;
                var answer=new byte[1];
                var read=pipe.ReadAsync(answer,0,1);
                return read.Wait(2000)&&read.Result==1&&answer[0]==1;
            }
        } catch (TimeoutException) {return false;}
        catch (IOException) {return false;}
        catch (AggregateException ex) {if (ex.GetBaseException() is IOException) return false;throw;}
    }

    internal static string[] Decode(byte[] data,int count)
    {
        if (count<=0||count>MaxBytes) throw new InvalidDataException();
        var paths=Utf8.GetString(data,0,count).Split('\n');
        foreach (string path in paths)
            if (!String.Equals(MarkdownFile.ValidatePath(path),path,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException();
        return paths;
    }

    // 在 UI 线程恢复后才确认接收，避免发送进程在窗口尚未接收请求时退出。
    public async Task Listen(Func<string[],bool> accept)
    {
        var buffer=new byte[MaxBytes];
        while (!disposed) {
            using (server=new NamedPipeServerStream(key,PipeDirection.InOut,1,PipeTransmissionMode.Message,
                PipeOptions.Asynchronous,MaxBytes,8,permissions)) {
                try {
                    await server.WaitForConnectionAsync();
                    var read=server.ReadAsync(buffer,0,buffer.Length);
                    if (await Task.WhenAny(read,Task.Delay(2000))!=read) continue;
                    int length=await read;
                    if (length==0||!server.IsMessageComplete) continue;
                    var paths=Decode(buffer,length);
                    if (!disposed&&accept(paths)) server.WriteByte(1);
                } catch (IOException) { /* 调用方已断开，继续接收 */ }
                catch (InvalidDataException) { /* 仅允许绝对路径 */ }
                catch (ArgumentException) { /* 畸形消息 */ }
                catch (ObjectDisposedException) {if (!disposed) throw;}
            }
        }
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed=true;
        if (server!=null) server.Dispose();
        owner.Dispose();
    }
}
// 只在用户点「设置默认打开方式」时为当前用户登记候选项，实际默认值由 Windows 选择。
internal static class MarkdownAssociation
{
    const string ProgId="DangoMemo.Markdown.1";
    const string Capabilities=@"Software\DangoMemo\Capabilities";
    const string Classes=@"Software\Classes\";
    [DllImport("shell32.dll")] static extern void SHChangeNotify(int change,uint flags,IntPtr a,IntPtr b);

    internal static void Register(string executable,Action<string,string,string> write)
    {
        string app=Classes+@"Applications\"+Path.GetFileName(executable);
        string type=Classes+ProgId;
        string command="\""+executable+"\" \"%1\"";
        string icon="\""+executable+"\",0";
        write(type,"","Markdown 文档");
        write(type+@"\DefaultIcon","",icon);
        write(type+@"\shell\open\command","",command);
        write(app,"FriendlyAppName",Program.Name);
        write(app+@"\SupportedTypes",".md","");
        write(app+@"\shell\open\command","",command);
        write(Classes+@".md\OpenWithProgids",ProgId,"");
        write(Capabilities,"ApplicationName",Program.Name);
        write(Capabilities,"ApplicationDescription","轻量查看和编辑 Markdown 文档");
        write(Capabilities,"ApplicationIcon",icon);
        write(Capabilities+@"\FileAssociations",".md",ProgId);
        write(@"Software\RegisteredApplications",Program.Name,Capabilities);
    }

    public static void ShowSettings()
    {
        Register(Application.ExecutablePath,(key,name,value)=>{
            using (var k=Registry.CurrentUser.CreateSubKey(key)) k.SetValue(name,value,RegistryValueKind.String);
        });
        SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
        DesktopWeb.OpenWithShell("ms-settings:defaultapps?registeredAppUser="+Uri.EscapeDataString(Program.Name));
    }
}
