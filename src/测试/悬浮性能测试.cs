// 独立桌面离屏测试，不运行 WebView、注册快捷键、读取数据或移动系统指针。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class DockPerformanceTest
{
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateDesktop(string name,IntPtr device,IntPtr mode,uint flags,uint access,IntPtr security);
    [DllImport("user32.dll")] static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern int GetGuiResources(IntPtr process,uint flags);
    const BindingFlags F=BindingFlags.Instance|BindingFlags.Public|BindingFlags.NonPublic;
    static void Check(bool ok,string message){ if (!ok) throw new Exception(message); }
    static object Read(object owner,string name) {return owner.GetType().GetField(name,F).GetValue(owner);}
    static void Write(object owner,string name,object value) {owner.GetType().GetField(name,F).SetValue(owner,value);}
    static int Gdi() {using (var process=Process.GetCurrentProcess()) return GetGuiResources(process.Handle,0);}
    static void CheckQueue(Assembly app,Control panel)
    {
        var queueType=app.GetType("PageMessageQueue");
        // 可将同一测试程序用于调整前的 EXE，比较重绘和空闲更新的开销。
        if(queueType==null)return;
        var resolve=app.GetType("Program",true).GetMethod("Resolve",BindingFlags.Static|BindingFlags.NonPublic);
        AppDomain.CurrentDomain.AssemblyResolve+=(s,e)=>(Assembly)resolve.Invoke(null,new object[]{s,e});
        var message=app.GetType("DesktopWeb+Message",true);
        var order=new List<int>();
        int ui=Environment.CurrentManagedThreadId;
        Action<object> handler=value=>{
            Check(Environment.CurrentManagedThreadId==ui,"message was handled outside the UI thread");
            order.Add((int)message.GetProperty("id").GetValue(value,null));
        };
        var queue=Activator.CreateInstance(queueType,new object[]{panel,handler});
        var enqueue=(Action<string>)Delegate.CreateDelegate(typeof(Action<string>),queue,queueType.GetMethod("Enqueue"));
        string payload=new string('测',1024*1024);
        enqueue("{\"id\":1,\"cmd\":\"theme\"}");
        enqueue("{\"id\":2,\"cmd\":\"write\",\"data\":\""+payload+"\"}");
        enqueue("{invalid");
        enqueue("{\"id\":3,\"cmd\":\"write\",\"data\":\""+payload+"\"}");
        enqueue("{\"id\":4,\"cmd\":\"exit\"}");
        Check(order.Count==1,"large messages blocked the caller or were overtaken");
        var watch=Stopwatch.StartNew();
        while(order.Count<4&&watch.ElapsedMilliseconds<5000) {
            Application.DoEvents();
            System.Threading.Thread.Sleep(1);
        }
        Check(String.Join(",",order)=="1,2,3,4","message dispatch order "+String.Join(",",order));
        Console.WriteLine("PASS serialized delivery on UI thread across two large saves and a malformed request");
    }
    static void CheckIdle(Assembly app)
    {
        var type=app.GetType("DangoMotion",true);
        var motion=Activator.CreateInstance(type,true);
        var right=Enum.Parse(app.GetType("DesktopDock+Edge",true),"Right");
        var step=type.GetMethod("Step");
        var interval=type.GetMethod("FrameDelay");
        type.GetMethod("Reset").Invoke(motion,new object[]{0L,right,PointF.Empty,false,PointF.Empty});
        int wakes=0,paints=0;
        for(long ms=0;ms<61000;) {
            bool changed=(bool)step.Invoke(motion,new object[]{ms,right,false,PointF.Empty,new PointF(-150,30),1.6f});
            if(ms>=1000) {wakes++;if(changed)paints++;}
            ms+=interval==null?32:(int)interval.Invoke(motion,new object[]{ms,15});
        }
        Check((bool)step.Invoke(motion,new object[]{61200L,right,false,new PointF(10,5),new PointF(-20,0),1.6f}),"frozen gaze");
        Console.WriteLine("60s simulated stationary pointer: {0} timer ticks, {1} redraws",wakes,paints);
    }
    static void Run(Assembly app)
    {
        CheckIdle(app);
        var type=app.GetType("DesktopDock",true);
        using (var host=(Form)Activator.CreateInstance(app.GetType("MemoPanel"),true))
        using (var dock=(Form)Activator.CreateInstance(type,new object[]{host})) {
            host.ShowInTaskbar=false;
            host.FormBorderStyle=FormBorderStyle.None;
            host.Show();
            Application.DoEvents();
            CheckQueue(app,host);
            var park=(Action)Delegate.CreateDelegate(typeof(Action),dock,type.GetMethod("ParkPanel",F));
            var paint=(Action<Point?>)Delegate.CreateDelegate(typeof(Action<Point?>),dock,type.GetMethod("DrawToken",F));
            var release=(Action)Delegate.CreateDelegate(typeof(Action),dock,type.GetMethod("ReleaseToken",F));
            var edge=type.GetNestedType("Edge",BindingFlags.NonPublic);
            var colors=new[]{"Left","Right","Top","Floor"};
            var size=new Size(76,76);
            park();
            var timer=(Timer)Read(dock,"timer");
            timer.Stop();
            var position=dock.Location;
            var watch=new Stopwatch();
            var domain=AppDomain.CurrentDomain;
            for(int i=0;i<50;i++)paint(position);
            for(int i=0;i<32;i++) {
                Write(dock,"edge",Enum.Parse(edge,colors[i%4]));
                park();
                var surface=Read(dock,"tokenImage");
                var image=surface as Bitmap??(Bitmap)Read(surface,"image");
                Check(image.GetPixel(image.Width/2,image.Height/2).A==255,"missing token body");
                Check(image.GetPixel(0,0).A==(i%4==3?0:1),"changed transparent hit area");
            }
            const int frames=1200;
            for(int dpi=1;dpi<=2;dpi++){
                Write(dock,"tokenScale",(float)dpi);
                Write(dock,"tokenSize",new Size(size.Width*dpi,size.Height*dpi));
                Write(dock,"tokenOrigin",new PointF(38*dpi,38*dpi));
                for(int i=0;i<50;i++)paint(position);
                long bytes=domain.MonitoringTotalAllocatedMemorySize;
                watch.Restart();
                for(int i=0;i<frames;i++)paint(position);
                watch.Stop();
                bytes=domain.MonitoringTotalAllocatedMemorySize-bytes;
                Console.WriteLine("{0}% {1} frames: {2:F1} ms; {3} bytes/frame",dpi*100,frames,watch.Elapsed.TotalMilliseconds,bytes/frames);
            }
            // 首次显示分层窗口会惰性创建系统图形资源。全部预热后比较相同的释放状态。
            release();
            int initial=Gdi();
            for(int i=0;i<160;i++) {
                Write(dock,"edge",Enum.Parse(edge,colors[i%4]));
                park();
                Check(dock.Visible&&!host.Visible,"folded token missing");
                release();
            }
            int final=Gdi();
            Check(final<=initial+2,"GDI handles leaked: "+initial+" -> "+final);
            Console.WriteLine("PASS 160 placements and releases, GDI handles {0} -> {1}",initial,final);
        }
    }
    [MTAThread] static int Main(string[] args) {
        IntPtr desktop=CreateDesktop("DangoPerformance"+Guid.NewGuid().ToString("N"),IntPtr.Zero,IntPtr.Zero,0,0x87,IntPtr.Zero);
        try{
            Check(desktop!=IntPtr.Zero&&SetThreadDesktop(desktop),"Cannot create test desktop");
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            AppDomain.MonitoringIsEnabled=true;
            Run(Assembly.LoadFrom(args[0]));
            return 0;
        } catch(Exception e) {
            do {Console.Error.WriteLine(e.GetType().Name+": "+e.Message);e=e.InnerException;} while(e!=null);
            return 1;
        }
        finally {if(desktop!=IntPtr.Zero)CloseDesktop(desktop);}
    }
}
