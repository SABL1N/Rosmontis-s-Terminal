using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

// 避让结束时只恢复可见性，主动展开仍由 DesktopDock 激活。
internal sealed class MemoPanel : Form
{
    protected override bool ShowWithoutActivation { get { return true; } }
}

internal static class FullscreenWindow
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left,Top,Right,Bottom; }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
    [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window,out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window,ref Point pt);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int length);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowLong(IntPtr window,int index);
    const int Style=-16,Caption=0x00C00000,ThickFrame=0x00040000;
    static readonly uint ownProcess=GetCurrentProcessId();

    public static bool IsForegroundFullscreen(Rectangle dockArea,bool hidden)
    {
        IntPtr window=GetForegroundWindow();
        // Alt+Tab 切换时前台句柄可能短暂为空。此时不把已隐藏的悬浮角色闪回屏幕。
        if (window==IntPtr.Zero) return hidden;
        uint process;
        if (GetWindowThreadProcessId(window,out process)==0) return hidden;
        if (process==ownProcess || window==GetShellWindow() || window==GetDesktopWindow()) return false;
        return CoversMonitor(window,Screen.FromRectangle(dockArea).Bounds);
    }

    internal static bool CoversMonitor(IntPtr window,Rectangle screen)
    {
        if (!IsWindowVisible(window) || IsIconic(window)) return false;
        // 用客户区的物理屏幕坐标比较，避免将最大化窗口的隐藏边框算成游戏画面。
        Rect rect;
        if (!GetClientRect(window,out rect)) return false;
        Point start=new Point(rect.Left,rect.Top),end=new Point(rect.Right,rect.Bottom);
        if (!ClientToScreen(window,ref start) || !ClientToScreen(window,ref end)) return false;
        Rectangle client=Rectangle.FromLTRB(Math.Min(start.X,end.X),Math.Min(start.Y,end.Y),
            Math.Max(start.X,end.X),Math.Max(start.Y,end.Y));
        if (!Matches(client,screen)) return false;
        if (IsZoomed(window) && (GetWindowLong(window,Style)&(Caption|ThickFrame))==(Caption|ThickFrame))
            return false;
        var name=new StringBuilder(128);
        GetClassName(window,name,name.Capacity);
        switch (name.ToString()) {
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd":
            case "MultitaskingViewFrame": return false;
            default: return true;
        }
    }

    internal static bool Matches(Rectangle client,Rectangle screen)
    {
        // 允许缩放换算的一像素误差，普通铺满工作区的窗口仍保留任务栏空间。
        return Math.Abs(client.Left-screen.Left)<=1 && Math.Abs(client.Top-screen.Top)<=1 &&
            Math.Abs(client.Right-screen.Right)<=1 && Math.Abs(client.Bottom-screen.Bottom)<=1;
    }
}
