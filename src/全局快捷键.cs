using System;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;

// 独立消息窗口不随主面板隐藏或重建。只接收已注册的组合键。
internal sealed class GlobalHotkey : NativeWindow, IDisposable
{
    const int HotkeyMessage=0x0312, AlreadyRegistered=1409;
    const uint Alt=1, Control=2, Shift=4, NoRepeat=0x4000;
    [DllImport("user32.dll",SetLastError=true)]
    static extern bool RegisterHotKey(IntPtr window,int id,uint modifiers,uint key);
    [DllImport("user32.dll")]
    static extern bool UnregisterHotKey(IntPtr window,int id);

    readonly Action toggle;
    int activeId;
    string current="";

    public GlobalHotkey(Action toggle)
    {
        this.toggle=toggle;
        CreateHandle(new CreateParams {Parent=new IntPtr(-3)}); // HWND_MESSAGE
    }

    // 成功返回实际组合，只有系统已占用时返回 null，调用方可继续尝试备用键。
    public string TrySet(string chord)
    {
        if (chord==current) return current;
        if (chord=="") {
            Clear();
            return current;
        }
        Match parts=Regex.Match(chord??"",@"\A(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F(?:[1-9]|10|11))\z");
        if (!parts.Success || (!parts.Groups[1].Success && !parts.Groups[2].Success) || chord=="Alt+F4")
            throw new ArgumentException("请用 Ctrl 或 Alt 搭配字母、数字或 F1 至 F11");
        uint modifiers=NoRepeat;
        if (parts.Groups[1].Success) modifiers|=Control;
        if (parts.Groups[2].Success) modifiers|=Alt;
        if (parts.Groups[3].Success) modifiers|=Shift;
        string key=parts.Groups[4].Value;
        uint code=key.Length==1 ? key[0] : (uint)Keys.F1+UInt32.Parse(key.Substring(1))-1;

        // 两个 ID 交替使用，新组合注册失败时旧键仍生效。
        int nextId=activeId==1?2:1;
        if (!RegisterHotKey(Handle,nextId,modifiers,code)) {
            if (Marshal.GetLastWin32Error()==AlreadyRegistered) return null;
            throw new InvalidOperationException("无法注册全局快捷键，请换一个组合");
        }
        Clear();
        activeId=nextId;
        current=chord;
        return current;
    }
    void Clear()
    {
        if (activeId!=0) UnregisterHotKey(Handle,activeId);
        activeId=0;
        current="";
    }
    protected override void WndProc(ref Message m)
    {
        if (m.Msg!=HotkeyMessage) {base.WndProc(ref m);return;}
        if (activeId!=0 && m.WParam==new IntPtr(activeId)) toggle();
    }
    public void Dispose()
    {
        if (Handle==IntPtr.Zero) return;
        Clear();
        DestroyHandle();
    }
}
