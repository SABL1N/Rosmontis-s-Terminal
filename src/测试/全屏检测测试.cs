// 只在未切换到的独立桌面创建测试窗口，不改变用户桌面的前台窗口、分辨率或任务栏。
using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class FullscreenChecks
{
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateDesktop(string name,IntPtr device,IntPtr mode,uint flags,uint access,IntPtr security);
    [DllImport("user32.dll", SetLastError=true)] static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    static int checks;
    static void Check(bool pass,string message)
    {
        if (!pass) throw new Exception(message);
        checks++;
    }

    [MTAThread]
    static int Main(string[] args)
    {
        SetProcessDPIAware();
        IntPtr desk=CreateDesktop("MemoFull"+Guid.NewGuid().ToString("N"),IntPtr.Zero,IntPtr.Zero,0,0x87,IntPtr.Zero);
        try {
            if (desk==IntPtr.Zero || !SetThreadDesktop(desk))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            Run(Assembly.LoadFrom(args[0]));
            Console.WriteLine("PASS fullscreen geometry and real isolated windows: "+checks);
            return 0;
        } catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        finally { if (desk!=IntPtr.Zero) CloseDesktop(desk); }
    }

    static void Run(Assembly app)
    {
        var type=app.GetType("FullscreenWindow",true);
        const BindingFlags flags=BindingFlags.Static|BindingFlags.NonPublic;
        var matches=(Func<Rectangle,Rectangle,bool>)Delegate.CreateDelegate(
            typeof(Func<Rectangle,Rectangle,bool>),type.GetMethod("Matches",flags));
        var covers=(Func<IntPtr,Rectangle,bool>)Delegate.CreateDelegate(
            typeof(Func<IntPtr,Rectangle,bool>),type.GetMethod("CoversMonitor",flags));
        foreach (Rectangle screen in new[] {
            new Rectangle(0,0,1920,1080),new Rectangle(-2560,-300,2560,1440),
            new Rectangle(0,-2160,3840,2160),new Rectangle(1920,0,1080,1920)
        }) {
            Check(matches(screen,screen),"fullscreen");
            var shifted=screen;shifted.Offset(1,-1);
            Check(matches(shifted,screen),"rounding");
            shifted=screen;shifted.Offset(screen.Width,0);
            Check(!matches(shifted,screen),"other display");
            shifted=screen;shifted.Height-=40;
            Check(!matches(shifted,screen),"work area");
            shifted=screen;shifted.Width-=50;shifted.X+=50;
            Check(!matches(shifted,screen),"left taskbar");
            shifted=screen;shifted.Inflate(8,8);
            Check(!matches(shifted,screen),"oversized frame");
        }
        var monitor=Screen.PrimaryScreen.Bounds;
        // 独立桌面没有资源管理器，用常驻窗口承接测试窗体关闭后的焦点，随测试进程退出。
        var background=new Form {ShowInTaskbar=false};
        background.Show();
        using (var form=new Form {ShowInTaskbar=false,FormBorderStyle=FormBorderStyle.None,
            StartPosition=FormStartPosition.Manual,Bounds=monitor}) {
            Check(!covers(form.Handle,monitor),"hidden form");
            form.Show();
            Check(covers(form.Handle,monitor),"borderless fullscreen "+form.Bounds+" on "+monitor);
            Check(!covers(form.Handle,new Rectangle(monitor.Width,0,monitor.Width,monitor.Height)),"second monitor");
            form.Bounds=new Rectangle(monitor.Left,monitor.Top,monitor.Width,monitor.Height-48);
            Check(!covers(form.Handle,monitor),"windowed mode");
            form.Bounds=monitor;
            Check(covers(form.Handle,monitor),"same window returns to fullscreen");
            form.WindowState=FormWindowState.Minimized;
            Check(!covers(form.Handle,monitor),"minimized game");
        }
        using (var form=new Form {ShowInTaskbar=false,WindowState=FormWindowState.Maximized}) {
            form.Show();
            Check(!covers(form.Handle,monitor),"ordinary maximized window");
        }
        FullscreenQA.Run(app,background);
    }
}
