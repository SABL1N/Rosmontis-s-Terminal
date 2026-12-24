// Windows 桌面入口。界面和 SDK 都以资源形式存入 EXE，用户数据单独保存。
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Message=DesktopWeb.Message;

[assembly: AssemblyTitle(Program.Name)]
[assembly: AssemblyProduct(Program.Name)]
[assembly: AssemblyDescription("Developed by AncientPot & GPT")]
[assembly: AssemblyVersion(Program.Version)]
[assembly: AssemblyFileVersion(Program.Version)]
[assembly: AssemblyInformationalVersion(Program.Version)]

internal static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    public const string Name="记忆终端";
    public const string Version="0.1.5";
    // 存储标识保持稳定，改名后仍沿用自选的数据文件和 WebView2 运行目录。
    public const string StorageId="需求备忘录";
    public static readonly string RuntimeDir=Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),StorageId,"Runtime");
    // 固定绑定到 .NET Framework 4.8 的 Char[] 重载，保留字段位置以及空字段。
    static readonly char[] Comma = new char[] { ',' };
    internal static string[] SplitFields(string text)
    {
        return text.Split(Comma, StringSplitOptions.None);
    }
    public static Stream Resource(string name)
    {
        Stream s=typeof(Program).Assembly.GetManifestResourceStream(name);
        if (s==null) throw new FileNotFoundException("程序资源缺失，请重新复制完整的 EXE。",name);
        return s;
    }
    static Assembly Resolve(object sender,ResolveEventArgs args)
    {
        var name=new AssemblyName(args.Name).Name;
        if (name!="Microsoft.Web.WebView2.Core" && name!="Microsoft.Web.WebView2.WinForms") return null;
        // 嵌入资源长度已知，直接读入装载程序集所需的数组。
        using (var reader=new BinaryReader(Resource(name+".dll")))
            return Assembly.Load(reader.ReadBytes(checked((int)reader.BaseStream.Length)));
    }
    static bool LoaderMatches(string path,Stream resource)
    {
        if (!File.Exists(path)) return false;
        using (var file=File.OpenRead(path)) {
            if (file.Length!=resource.Length) return false;
            var disk=new byte[4096];
            var embedded=new byte[disk.Length];
            int count;
            while ((count=file.Read(disk,0,disk.Length))>0) {
                if (resource.Read(embedded,0,count)!=count) return false;
                for (int i=0;i<count;i++) if (disk[i]!=embedded[i]) return false;
            }
            return resource.Position==resource.Length;
        }
    }
    // WebView2 的原生加载器需要实际路径。只在首次运行或 SDK 更新时解包。
    public static string PrepareLoader()
    {
        string arch=!Environment.Is64BitProcess?"x86":
            Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE")=="ARM64"?"arm64":"x64";
        string dir=Path.Combine(RuntimeDir,typeof(CoreWebView2).Assembly.GetName().Version.ToString(),arch);
        Directory.CreateDirectory(dir);
        string file=Path.Combine(dir,"WebView2Loader.dll");
        using (var content=Resource("loader."+arch)) {
            if (LoaderMatches(file,content)) return dir;
            content.Position=0;
            string tmp=Path.Combine(dir,Guid.NewGuid().ToString("N")+".tmp");
            try {
                using (var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write)) content.CopyTo(output);
                try {
                    if (File.Exists(file)) File.Replace(tmp,file,null);
                    else File.Move(tmp,file);
                } catch (IOException) {
                    // 同时打开多份文档时，另一进程可能已完成首次解包。
                    content.Position=0;
                    if (!LoaderMatches(file,content)) throw;
                }
            } finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }
        return dir;
    }
    [STAThread] static void Main(string[] args)
    {
        try {
            AppDomain.CurrentDomain.AssemblyResolve+=Resolve;
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            // 文件模式不创建备忘录、全局快捷键或数据存储，也不向正在运行的主程序发送展开请求。
            if (args.Length>0) {MarkdownLauncher.Run(args);return;}
            bool first;
            using (var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\MemoDesktop.Application.v1",out first)) {
                if (!first) { signal.Set(); return; }
                Run(signal);
            }
        } catch (Exception ex) {
            MessageBox.Show(ex.GetBaseException().Message,Name,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run(EventWaitHandle signal)
    {
        using (var app=new DesktopApp(signal)) app.Run();
    }
}

internal sealed class DesktopApp : IDisposable
{
    const string PrivacyKey=@"HKEY_CURRENT_USER\Software\"+Program.StorageId;
    const int ClearCopies=1,LockWhenIdle=2;
    int privacy;
    DateTime lockAt=DateTime.MaxValue;
    readonly PrivateClipboard privateClipboard=new PrivateClipboard();
    readonly MemoStore store=new MemoStore();
    readonly MemoPanel panel=new MemoPanel();
    readonly WebView2 web=new WebView2();
    readonly EventWaitHandle signal;
    readonly System.Windows.Forms.Timer check=new System.Windows.Forms.Timer {Interval=250};
    const int LowMemoryTicks=10; // 连续隐藏 2.5 秒后再降低 WebView 内存目标。
    readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
    readonly DesktopDock dock;
    readonly GlobalHotkey hotkey;
    readonly Stopwatch loading=Stopwatch.StartNew();
    bool shown,exiting,waitingDialog,hiddenLow;
    string reportedEdge;
    int hiddenTicks;
    int reportedHour=-1;
    CoreWebView2 core;
    public DesktopApp(EventWaitHandle request)
    {
        try { privacy=(int)Microsoft.Win32.Registry.GetValue(PrivacyKey,"VaultPrivacy",0)&3; }
        catch (Exception) { privacy=0; }
        signal=request;
        panel.Text=Program.Name;
        panel.FormBorderStyle=FormBorderStyle.None;
        panel.AutoScaleMode=AutoScaleMode.None;
        panel.ShowInTaskbar=false;
        panel.TopMost=true;
        panel.BackColor=Color.FromArgb(239,242,239);
        dock=new DesktopDock(panel);
        dock.Send=message=>{
            if(!exiting&&core!=null)core.PostWebMessageAsJson(json.Serialize(message));
        };
        dock.Report=text=>dock.Send(new{cmd="rigStats",text=text});
        dock.TabOpened+=()=>FocusInput(true);
        hotkey=new GlobalHotkey(ToggleByHotkey);
        web.DefaultBackgroundColor=panel.BackColor;
        web.Dock=DockStyle.Fill;
        // 避免 WinForms 首次显示时按 Tab 顺序选中页面的第一个按钮。显示后由 web.Focus() 接收快捷键。
        web.TabStop=false;
        panel.Controls.Add(web);
        panel.VisibleChanged+=PanelVisibilityChanged;
        panel.FormClosing+=Closing;
        panel.FormClosed+=(s,e)=>Application.ExitThread();
        check.Tick+=CheckWindow;
    }
    void ToggleByHotkey()
    {
        if (!shown || waitingDialog || exiting) return;
        if (dock.ToggleByHotkey(()=>FocusInput(false)))
            core.PostWebMessageAsJson("{\"cmd\":\"hotkeyFold\"}");
    }
    void FocusInput(bool fromTab)
    {
        if (waitingDialog || exiting || !panel.Visible) return;
        web.Focus();
        core.PostWebMessageAsJson(json.Serialize(new {cmd="focusInput",fromTab=fromTab}));
    }
    // 首次显示和拖动松手后，面板在展开动画开始时重新可见。
    void PanelVisibilityChanged(object sender,EventArgs e)
    {
        if (!shown || exiting || !panel.Visible) return;
        // 展开首帧就恢复正常内存目标，不等下一轮 250ms 的窗口检查。
        hiddenTicks=0;
        SetLowMemory(false);
        string edge=dock.FoldEdge;
        if (edge==reportedEdge) return;
        core.PostWebMessageAsJson(json.Serialize(new {cmd="dockEdge",edge=edge}));
        reportedEdge=edge;
    }
    void CheckWindow(object sender,EventArgs e)
    {
        if (exiting) return;
        if (!shown) {
            if (loading.Elapsed.TotalSeconds>35) Fail("界面加载超时，请检查 WebView2 运行时后重新启动。");
            return;
        }
        // 避让期间消费重复启动请求，离开全屏后不补一次展开。
        privateClipboard.Expire(false);
        ExpireVault();
        bool requested=signal.WaitOne(0);
        if (!waitingDialog && !dock.CheckFullscreen() && requested) dock.Expand();
        // 折叠后 WebView 的定时器可能降频。复用桌面检查，跨整点或系统调时才通知页面。
        int hour=DateTime.Now.Hour;
        if (hour!=reportedHour) {
            core.PostWebMessageAsJson(json.Serialize(new {cmd="localHour",hour=hour}));
            reportedHour=hour;
        }
        // 自由拖动时也暂时隐藏面板，此时保持当前内存目标，避免松手后马上回填。
        if (dock.UsesLiveCurves) {hiddenTicks=0;SetLowMemory(false);}
        else if (panel.Visible || !dock.CanTrim) hiddenTicks=0;
        else if (!hiddenLow && ++hiddenTicks>=LowMemoryTicks) SetLowMemory(true);
    }
    void TouchVault()
    {
        lockAt=(privacy&LockWhenIdle)!=0 ? DateTime.UtcNow.AddMinutes(5) : DateTime.MaxValue;
    }
    void ExpireVault()
    {
        if (DateTime.UtcNow<lockAt) return;
        lockAt=DateTime.MaxValue;
        if (CredentialVault.ClearSession()) core.PostWebMessageAsJson("{\"cmd\":\"vaultExpired\"}");
    }
    void SetLowMemory(bool low)
    {
        if (hiddenLow==low) return;
        hiddenLow=low;
        try { core.MemoryUsageTargetLevel=low?CoreWebView2MemoryUsageTargetLevel.Low:CoreWebView2MemoryUsageTargetLevel.Normal; }
        catch (NotImplementedException) {} catch (COMException) {}
    }
    public void Run()
    {
        IntPtr handle=panel.Handle;
        panel.BeginInvoke(new Action(Initialize));
        check.Start();
        Application.Run();
    }
    async void Initialize()
    {
        try {
            core=await DesktopWeb.Attach(web,panel);
            if (exiting) return;
            DesktopWeb.Listen(core,panel,()=>exiting,HandleMessage,dock.ReceiveCurve);
            core.ProcessFailed+=(s,e)=>{
                if (e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Fail("界面进程已退出。请重新打开程序，从数据文件恢复。");
            };
            DesktopWeb.Show(core,"memo.html");
        } catch (WebView2RuntimeNotFoundException) {
            exiting=true;
            DesktopWeb.OfferRuntime();
            Application.ExitThread();
        } catch (Exception ex) { Fail(ex.GetBaseException().Message); }
    }
    void Fail(string reason)
    {
        if (exiting) return;
        exiting=true;
        MessageBox.Show(panel,reason,Program.Name,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        Application.ExitThread();
    }
    void Closing(object sender,FormClosingEventArgs e)
    {
        if (exiting || !shown || e.CloseReason==CloseReason.WindowsShutDown) return;
        e.Cancel=true;
        if (!waitingDialog) core.PostWebMessageAsJson("{\"cmd\":\"quit\"}");
    }
    // 沿用原配色协议，悬浮提示的底色和文字跟随主题。
    void ApplyTheme(string data,string theme)
    {
        if (data==null || !Regex.IsMatch(data,@"\A#[0-9a-fA-F]{6}(?:,#[0-9a-fA-F]{6}){6}\z")) return;
        var parts=data.Split(',');
        var colors=Array.ConvertAll(parts,ColorTranslator.FromHtml);
        if (panel.BackColor!=colors[0]) panel.BackColor=web.DefaultBackgroundColor=colors[0];
        dock.ApplyTheme(colors[1],colors[2],colors[3],colors[4]);
        DocumentTheme.Publish(theme,parts[5],parts[6]);
    }
    readonly ModelShelf models=new ModelShelf();
    int modelRequest;
    async void HandleMessage(Message m)
    {
        if (exiting) return;
        string value=null,error=null,file;
        int hoverMs=0;
        try {
            switch(m.cmd) {
                case "theme": ApplyTheme(m.data,m.theme);return;
                case "modelStart":case "modelList":case "modelRead":case "modelPart":
                case "modelDone":case "modelCancel":case "modelDelete":
                    value=await Task.Run(()=>models.Run(m.cmd,m.data));break;
                case "peekPreview":
                    if(ModelShelf.Valid(m.data)){
                        value=await Task.Run(()=>{
                            using(var model=models.Load(m.data,m.alignment)){
                                hoverMs=model.HoverMs;return model.Preview();
                            }
                        });
                        break;
                    }
                    if(!SpinePeek.ValidStyle(m.data))break;
                    // 预览使用独立实例，不与正在桌面播放的模型共享绘图表面。
                    value=await Task.Run(()=>{
                        using(var model=new SpinePeek(m.data))return model.Preview();
                    });
                    break;
                case "dragonSettings":
                    if(m.data!=null&&Regex.IsMatch(m.data,@"\A(54|72|92),(30|60|90|120),[01]\z")){
                        var dragonOptions=Program.SplitFields(m.data);
                        dock.DragonSettings(Int32.Parse(dragonOptions[0]),Int32.Parse(dragonOptions[1]),dragonOptions[2]=="1");
                    }
                    return;
                case "dragonDemo":
                    if(m.data=="nap"||m.data=="spice"||m.data=="walk"){
                        using(var src=new BinaryReader(Program.Resource("dragon."+m.data+".webp")))
                            value="data:image/webp;base64,"+Convert.ToBase64String(src.ReadBytes((int)src.BaseStream.Length));
                    }
                    break;
                case "playback":
                    if(m.data!=null&&Regex.IsMatch(m.data,@"\A(30|60|90|120),[01]\z")){
                        var rate=Program.SplitFields(m.data);
                        dock.Playback(Int32.Parse(rate[0]),rate[1]=="1");
                    }
                    return;
                case "companion":
                    if(m.data!=null && Regex.IsMatch(m.data,@"\A(0|54|72|92),[01],(collab|school|casual|m[0-9a-f]{32})\z")){
                        string[] args=Program.SplitFields(m.data);
                        int request=++modelRequest, size=Int32.Parse(args[0]);
                        SpinePeek local=null;
                        if(size>0&&ModelShelf.Valid(args[2])){
                            try{local=await Task.Run(()=>models.Load(args[2],m.alignment));}
                            catch(Exception){
                                if(request!=modelRequest||exiting)return;
                                args[2]="collab";
                                core.PostWebMessageAsJson("{\"cmd\":\"modelMissing\"}");
                            }
                        }
                        if(exiting||request!=modelRequest){if(local!=null)local.Dispose();return;}
                        dock.SetFigure(size,args[1]=="1",args[2],local);
                    }
                    return;
                case "hideOnFullscreen":
                    dock.HideOnFullscreen=m.data!="0";
                    if (shown && !waitingDialog) dock.CheckFullscreen();
                    return;
                case "setHotkey": value=hotkey.TrySet(m.data);break;
                case "show":
                    if (!shown) {
                        shown=true;
                        if (!dock.CheckFullscreen()) {panel.Show();panel.Activate();web.Focus();}
                    }
                    return;
                case "drag": if (!waitingDialog) dock.BeginPanelDrag();return;
                case "fold": if (!waitingDialog) dock.Fold();return;
                case "exit": exiting=true;panel.Close();return;
                case "read": value=await Task.Run(()=>store.Read());break;
                case "write": await Task.Run(()=>store.Write(m.data));break;
                case "pickImage":
                    file=SelectFile("插入图片",image:true);
                    if (file!=null) value=await Task.Run(()=>LocalImages.CheckSelection(file));
                    break;
                case "imageStamp": value=await Task.Run(()=>LocalImages.Stamp(m.data));break;
                case "imageFolder": await Task.Run(()=>LocalImages.ShowFolder(m.data));break;
                case "copyImages": await DesktopWeb.CopyImages(panel,json,m.data);break;
                case "writeText": DesktopWeb.WriteText(m.data);break;
                case "writePrivate":
                    if ((privacy&ClearCopies)!=0) privateClipboard.Write(panel.Handle,m.data);
                    else DesktopWeb.WriteText(m.data);
                    break;
                case "vaultPrivacy":
                    int flags;
                    if (!Int32.TryParse(m.data,out flags) || flags<0 || flags>3) throw new InvalidOperationException("设置无效");
                    Microsoft.Win32.Registry.SetValue(PrivacyKey,"VaultPrivacy",flags,Microsoft.Win32.RegistryValueKind.DWord);
                    privacy=flags;
                    if ((privacy&ClearCopies)==0) privateClipboard.Cancel();
                    TouchVault();
                    break;
                case "vaultTouch": ExpireVault();TouchVault();return;
                case "openMarkdown":
                    if (waitingDialog) break;
                    waitingDialog=true;
                    string[] documents;
                    try { documents=MarkdownLauncher.PickFiles(panel); }
                    finally { waitingDialog=false; }
                    if (documents!=null) {MarkdownLauncher.Launch(documents);value="ok";}
                    break;
                case "associateMarkdown": MarkdownAssociation.ShowSettings();break;
                case "sealGroupName": value=await Task.Run(()=>CredentialVault.SealGroupName(m.data));break;
                case "describeVault": value=await Task.Run(()=>CredentialVault.DescribeBatch(m.data));break;
                case "vaultCommand":
                    ExpireVault();
                    TouchVault();
                    value=await Task.Run(()=>CredentialVault.Command(m.data));
                    break;
                case "vaultClear": CredentialVault.ClearSession();break;
                case "sealCredential": value=await Task.Run(()=>CredentialVault.Seal(m.data,m.lockBox));break;
                case "revealAccount": value=await Task.Run(()=>CredentialVault.Reveal(m.data,true,m.lockBox));break;
                case "revealCredential": value=await Task.Run(()=>CredentialVault.Reveal(m.data,false,m.lockBox));break;
                case "chooseBackup":
                    file=SelectBackupFolder();
                    if (file!=null) await Task.Run(()=>store.SetBackup(file));
                    break;
                case "disableBackup": await Task.Run(()=>store.SetBackup(""));break;
                case "backupHistory": value=json.Serialize(await Task.Run(()=>store.BackupHistory()));break;
                case "restoreBackup":
                    file=SelectFile("恢复到新文件并切换",Program.Name+"_恢复_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".json",newOnly:true);
                    if (file!=null) value=await Task.Run(()=>store.RestoreCopy(m.data,file));
                    break;
                case "folder": case "backupFolder":
                    string dir=m.cmd=="backupFolder"?store.Backup.DirectoryPath:Path.GetDirectoryName(store.PathName);
                    if (!Directory.Exists(dir)) throw new DirectoryNotFoundException("找不到数据所在的文件夹。");
                    DesktopWeb.OpenWithShell("explorer.exe","\""+dir+"\"");break;
                case "move":
                    file=SelectFile("另存并切换",Path.GetFileName(store.PathName));
                    if (file!=null) {await Task.Run(()=>store.MoveTo(file,m.data));value="ok";}
                    break;
                case "recoverFile":
                    file=SelectFile("另存到新文件并切换",Program.Name+"_副本_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".json",newOnly:true);
                    if (file!=null) {await Task.Run(()=>store.RecoverTo(file,m.data));value="ok";}
                    break;
                case "export":
                    file=SelectFile("导出备份",Program.Name+"_备份_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".json");
                    if (file!=null) {await Task.Run(()=>store.Export(file,m.data));value="ok";}
                    break;
                case "open": case "import":
                    bool switching=m.cmd=="open";
                    file=SelectFile(switching?"切换数据文件":"合并导入");
                    if (file!=null) value=await Task.Run(()=>store.ReadCandidate(file,switching));
                    break;
                case "finishOpen":
                    bool accept=m.data=="accept";
                    store.FinishOpen(accept);
                    if (accept) CredentialVault.ClearSession();
                    break;
                default: return;
            }
        } catch (Exception ex) {error=ex.Message;}
        if (!exiting && m.id>0) {
            // 仅首次读取和真正切换文件时同步路径，避免每个图片、账密请求都重复传输。
            string path=m.cmd=="read" || m.cmd=="move" || m.cmd=="recoverFile" || m.cmd=="finishOpen" ? store.PathName : null;
            var backup=path!=null || m.cmd=="write" || m.cmd=="chooseBackup" || m.cmd=="disableBackup"
                ? new {folder=store.Backup.DirectoryPath,warning=store.Backup.Warning,
                    history=!String.IsNullOrEmpty(store.Backup.HistoryDirectory)} : null;
            int? options=m.cmd=="read"||m.cmd=="vaultPrivacy" ? (int?)privacy : null;
            core.PostWebMessageAsJson(json.Serialize(new {id=m.id,path=path,value=value,error=error,hoverMs=hoverMs,backup=backup,privacy=options}));
        }
    }
    string SelectBackupFolder()
    {
        if (waitingDialog) return null;
        using (var dialog=new FolderBrowserDialog()) {
            dialog.Description="选择自动备份目录";
            dialog.SelectedPath=String.IsNullOrEmpty(store.Backup.DirectoryPath)
                ? Path.GetDirectoryName(store.PathName) : store.Backup.DirectoryPath;
            waitingDialog=true;
            try {return dialog.ShowDialog(panel)==DialogResult.OK?dialog.SelectedPath:null;}
            finally {waitingDialog=false;}
        }
    }
    string SelectFile(string title,string saveName=null,bool image=false,bool newOnly=false)
    {
        if (waitingDialog) return null;
        using (FileDialog dialog=saveName==null?(FileDialog)new OpenFileDialog{CheckFileExists=true}
            :new SaveFileDialog{OverwritePrompt=!newOnly,FileName=saveName}) {
            dialog.Title=title;
            dialog.Filter=image?LocalImages.Filter:"JSON 文件 (*.json)|*.json";
            dialog.AddExtension=!image;
            dialog.RestoreDirectory=true;
            if (!image) {
                dialog.DefaultExt="json";
                string dir=Path.GetDirectoryName(store.PathName);
                if (Directory.Exists(dir)) dialog.InitialDirectory=dir;
            }
            waitingDialog=true;
            try {return dialog.ShowDialog(panel)==DialogResult.OK?dialog.FileName:null;}
            finally {waitingDialog=false;}
        }
    }
    public void Dispose()
    {
        exiting=true;
        privateClipboard.Expire(true);
        CredentialVault.ClearSession();
        check.Dispose();
        hotkey.Dispose();
        dock.Dispose();
        models.Dispose();
        web.Dispose();
        panel.Dispose();
    }
}

// 写入和过期检查都持有剪贴板锁。只记录本次写入的序号，绝不读取其他应用的剪贴板内容。
internal sealed class PrivateClipboard
{
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern bool EmptyClipboard();
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr memory);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr memory);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr memory);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr memory);
    uint sequence;
    DateTime deadline;

    public void Write(IntPtr owner,string text)
    {
        const uint MovableZeroed=0x42,UnicodeText=13;
        char[] value=Regex.Replace(text,@"\r\n?|\n",Environment.NewLine).ToCharArray();
        IntPtr memory=IntPtr.Zero;
        try {
            memory=GlobalAlloc(MovableZeroed,checked((UIntPtr)((value.Length+1)*2)));
            IntPtr data=GlobalLock(memory);
            if (data==IntPtr.Zero) throw new InvalidOperationException("无法复制");
            try {Marshal.Copy(value,0,data,value.Length);}
            finally {GlobalUnlock(memory);}
            if (!OpenClipboard(owner)) throw new InvalidOperationException("剪贴板正被占用");
            try {
                if (!EmptyClipboard() || SetClipboardData(UnicodeText,memory)==IntPtr.Zero)
                    throw new InvalidOperationException("无法写入剪贴板");
                memory=IntPtr.Zero;
                sequence=GetClipboardSequenceNumber();
                deadline=DateTime.UtcNow.AddSeconds(60);
            } finally {CloseClipboard();}
        } finally {
            Array.Clear(value,0,value.Length);
            if (memory!=IntPtr.Zero) GlobalFree(memory);
        }
    }
    public void Cancel() { sequence=0; }
    public void Expire(bool exiting)
    {
        if (sequence==0 || (!exiting && DateTime.UtcNow<deadline)) return;
        if (!OpenClipboard(IntPtr.Zero)) return;
        try {
            if (sequence!=GetClipboardSequenceNumber() || EmptyClipboard()) Cancel();
        } finally {CloseClipboard();}
    }
}
