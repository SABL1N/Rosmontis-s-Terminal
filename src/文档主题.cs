using System;
using System.Drawing;
using System.IO;
using System.Security;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

// Markdown 可以单独启动。这里只缓存配色名称和加载画面的两种颜色，不读取备忘录 JSON。
// 同桌面的两个进程通过事件通知变更，固定主题不需要轮询。
internal sealed class DocumentTheme : IDisposable
{
    const string Key=@"HKEY_CURRENT_USER\Software\"+Program.StorageId;
    const string Setting="DocumentTheme";
    const string Fallback="forest,#f8faf8,#293630";
    static readonly Regex Format=new Regex(@"\A[a-z]{1,24},#[a-fA-F0-9]{6},#[a-fA-F0-9]{6}\z");
    static string SignalName { get {return DocumentInstance.Key()+".Theme";} }
    EventWaitHandle signal;
    RegisteredWaitHandle listener;

    public static void Publish(string name,string surface,string ink)
    {
        string value=name+","+surface+","+ink;
        if (!Format.IsMatch(value)) return;
        try {
            if (Registry.GetValue(Key,Setting,null) as string==value) return;
            Registry.SetValue(Key,Setting,value,RegistryValueKind.String);
            EventWaitHandle target;
            if (EventWaitHandle.TryOpenExisting(SignalName,out target)) {
                using (target) target.Set();
            }
        } catch (UnauthorizedAccessException) {}
          catch (SecurityException) {}
          catch (IOException) {}
    }

    public static string Read()
    {
        try {
            var raw=Registry.GetValue(Key,Setting,null) as string;
            if (raw!=null && Format.IsMatch(raw)) return raw;
        } catch (UnauthorizedAccessException) {}
          catch (SecurityException) {}
          catch (IOException) {}
        return Fallback;
    }

    public void Listen(Action refresh)
    {
        var ui=SynchronizationContext.Current;
        if (ui==null) return;
        try {
            signal=new EventWaitHandle(false,EventResetMode.AutoReset,SignalName);
            listener=ThreadPool.RegisterWaitForSingleObject(signal,(state,timeout)=>{
                ui.Post(_=>refresh(),null);
            },null,Timeout.Infinite,false);
        } catch (UnauthorizedAccessException) {}
          catch (WaitHandleCannotBeOpenedException) {}
          catch (IOException) {}
    }

    public void Dispose()
    {
        if (listener!=null) {listener.Unregister(null);listener=null;}
        if (signal!=null) {signal.Dispose();signal=null;}
    }
}
