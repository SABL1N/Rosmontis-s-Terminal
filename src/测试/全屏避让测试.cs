// 仅测试打包程序的原生窗体。不调用应用入口、WebView2、存储或全局热键。
using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class FullscreenQA
{
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetActiveWindow();
    [DllImport("user32.dll")] static extern IntPtr GetFocus();
    [DllImport("user32.dll")] static extern IntPtr SetActiveWindow(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr window);

    const BindingFlags flags=BindingFlags.Instance|BindingFlags.Public|BindingFlags.NonPublic;
    static Type dockType;
    static Form dock, host, probe;
    static Button input;
    static int checks, activated, expanded, shows, lost;
    static bool guard;
    static Rectangle area;
    static object Field(object target,string name) {
        FieldInfo field=target.GetType().GetField(name,flags);
        if(field==null)throw new MissingFieldException(target.GetType().FullName,name);
        return field.GetValue(target);
    }
    static object Get(string name){return Field(dock,name);}
    static void Set(string name,object value){
        var field=dockType.GetField(name,flags);
        if(field.FieldType.IsEnum)value=Enum.Parse(field.FieldType,(string)value);
        field.SetValue(dock,value);
    }
    static object Call(string name,params object[] args){
        var method=dockType.GetMethod(name,flags);
        if(method==null)throw new MissingMethodException(dockType.FullName,name);
        return method.Invoke(dock,args);
    }
    static string Phase {get{return Get("phase").ToString();}}
    static Timer Animation {get{return (Timer)Get("timer");}}
    static void Assert(bool ok,string why){
        checks++;
        if(!ok)throw new Exception(why+" [phase "+Phase+", host "+host.Visible+", dock "+dock.Visible+"]");
    }
    static void Pump(){Application.DoEvents();}
    static void Visibility(Form form,bool expected,string name){
        Assert(form.Visible==expected && (form.IsHandleCreated&&IsWindowVisible(form.Handle))==expected,
            name+" mismatch between expected, WinForms and actual window visibility");
    }
    static void Rim(bool expected){
        var rim=Get("rim");
        var parts=(NativeWindow[])Field(rim,"strips");
        Assert((bool)Field(rim,"shown")==expected&&parts.Length==4,"rim state");
        foreach(var part in parts){
            bool present=part!=null && part.Handle!=IntPtr.Zero && IsWindowVisible(part.Handle);
            Assert(present==expected,"rim strip visibility");
        }
    }
    // Probe focus belongs to this QA thread, not to any application on the user's desktop.
    static void Probe(){
        guard=false;
        SetActiveWindow(probe.Handle);
        SetFocus(input.Handle);
        Pump();
        Assert(GetActiveWindow()==probe.Handle&&GetFocus()==input.Handle,"could not establish isolated focus probe");
        guard=true;
    }
    static void Quiet(){
        Assert(activated==0&&lost==0&&GetActiveWindow()==probe.Handle&&GetFocus()==input.Handle,
            "suppression or restore stole focus, activations="+activated+", lost="+lost);
        Assert(expanded==0,"a deferred expansion callback reached the editor");
    }
    static void Hidden(){
        Assert((bool)Get("suppressed")&&!Animation.Enabled,"dock timer active or suppression not latched");
        Visibility(host,false,"host");Visibility(dock,false,"token");Rim(false);Quiet();
    }
    static void Visible(bool open){
        Assert(!(bool)Get("suppressed")&&Animation.Enabled,"suppression was not released");
        Assert(Phase==(open?"Open":"Folded"),"restored wrong state");
        Visibility(host,open,"host");Visibility(dock,!open,"token");Rim(open);Quiet();
    }
    static void EndTransition(){
        if(Phase=="Opening"||Phase=="Closing"||Phase=="Growing"){
            Set("started",-5000L);
            Call("UpdateDock");
        }
        Pump();
    }
    static void Suppress(string name){
        int count=shows;
        Call("SetSuppressed",true);
        Pump();
        Hidden();
        Call("SetSuppressed",true);
        bool collapsed=(bool)Call("ToggleByHotkey",new Action(()=>expanded++));
        Assert(!collapsed,"hotkey acted during "+name);
        Call("Expand");Call("Fold");
        Call("ApplyTheme",Color.FromArgb(145,145,155),Color.AliceBlue,Color.DarkGray,Color.DarkBlue);
        Pump();
        Hidden();
        Assert((Action)Get("afterExpand")==null,"pending editor focus survived "+name);
        Assert(shows==count,"transient window became visible while suppressed: "+name);
    }
    static void Resume(bool open){
        Call("SetSuppressed",false);
        EndTransition();
        Visible(open);
        int count=shows;
        Call("SetSuppressed",false); Pump(); Visible(open);
        Assert(shows==count,"repeated restore caused a visibility change");
        guard=false;
    }
    static void Roundtrip(bool open,string name){
        Probe();
        Rectangle before=open?host.Bounds:dock.Bounds;
        string side=Get("edge").ToString();
        int center=(int)Get("center");
        bool docked=(bool)Get("docked");
        var anchor=(Point)Get("gripAnchor");
        Suppress(name);
        Resume(open);
        Assert(before==(open?host.Bounds:dock.Bounds),"position changed: "+name);
        Assert(side==Get("edge").ToString()&&center==(int)Get("center")&&docked==(bool)Get("docked")&&anchor==(Point)Get("gripAnchor"),"anchor changed: "+name);
    }
    static void Startup(){
        Probe();
        Assert(Phase=="Starting","unexpected initial phase");
        Rectangle before=host.Bounds;
        Suppress("startup");
        Resume(true);
        Assert(before==host.Bounds,"first presentation changed location");
        Console.WriteLine("PASS startup while fullscreen, no transient show or activation");
    }
    static void Placements(){
        foreach(string side in new[]{"Top","Left","Right","Floor"}){
            Set("docked",true);Set("edge",side);
            bool horizontal=side=="Top"||side=="Floor";
            Set("center",horizontal?area.Left+area.Width/3:area.Top+area.Height/4);
            Call("AlignPanel");
            Roundtrip(true,side+" open");
            Call("Fold");
            EndTransition();
            Assert(Phase=="Folded","fold failed on "+side);
            Roundtrip(false,side+" folded");
            if(side=="Top")Assert(dock.Top==area.Top,"top token lost attachment");
            if(side=="Floor")Assert(dock.Bottom==area.Bottom,"floor token lost attachment");
            Call("Expand");
            EndTransition();
            Assert(Phase=="Open"&&host.Visible,"could not open after restore");
        }
        Set("docked",false);
        Set("gripAnchor",new Point(area.Left+area.Width/3,area.Top+area.Height/3));
        Call("AlignPanel");
        Roundtrip(true,"floating");
        Console.WriteLine("PASS four folded and expanded placements, floating panel, exact bounds and all 4 rim strips");
    }
    static void Transitions(){
        Probe();
        Call("Fold");
        Assert(Phase=="Closing","missing closing animation");
        Suppress("closing");
        Resume(false);
        Call("ToggleByHotkey",new Action(()=>expanded++));
        Probe();
        Assert(Phase=="Opening","missing opening animation");
        Suppress("opening");
        Resume(true);
        // Enter the grow animation from a synthetic release without taking mouse capture.
        Set("docked",false);
        Set("gripAnchor",new Point(area.Left+area.Width/2,area.Top+area.Height/2));
        Call("StartGrow");
        Probe();
        Assert(Phase=="Growing","missing grow animation");
        Suppress("growing");
        Resume(true);
        Assert(!(bool)Get("docked"),"grow restored as docked");
        Console.WriteLine("PASS transitions, blocked shortcuts, single-instance expansion guard and cancelled focus callbacks");
    }
    static void NormalHotkey(){
        guard=false;
        int called=0;
        Assert((bool)Call("ToggleByHotkey",new Action(()=>called++)),"normal hotkey did not fold");
        EndTransition();
        Assert(Phase=="Folded"&&called==0,"normal fold outcome");
        Call("ToggleByHotkey",new Action(()=>called++));
        EndTransition();
        Assert(Phase=="Open"&&called==1,"normal expansion callback missing or duplicated");
        Console.WriteLine("PASS normal hotkey works after fullscreen");
    }
    static void InterruptedDrag(bool fromTab){
        if(fromTab){Call("Fold"); EndTransition();}
        var original=fromTab?dock.Bounds:host.Bounds;
        var p=new Point(area.Left+area.Width/2,area.Top+area.Height/2);
        Set("down",p);
        Call("BeginDrag",p,fromTab);
        Assert(Phase=="Dragging","drag did not start");
        // Do not pump before suppressing. A real drag gets mouse messages but
        // synthetic tests intentionally never inject system input.
        SetActiveWindow(probe.Handle);SetFocus(input.Handle);guard=true;
        Suppress("drag");
        Assert(!(bool)Get("pressed")&&!dock.Capture,"pointer still captured");
        Resume(!fromTab);
        Assert((fromTab?dock.Bounds:host.Bounds)==original,"drag did not restore original location");
        if(fromTab){Call("Expand");EndTransition();}
        Console.WriteLine("PASS interrupt "+(fromTab?"token":"panel")+" drag");
    }
    public static void Run(Assembly app,Form background){
        dockType=app.GetType("DesktopDock",true);
        Type panel=app.GetType("MemoPanel",true);
        probe=background;
        input=new Button();
        using(host=(Form)Activator.CreateInstance(panel,true)){
            probe.AutoScaleMode=AutoScaleMode.None;
            probe.Controls.Add(input);
            probe.Deactivate+=(s,e)=>{if(guard)lost++;};
            host.FormBorderStyle=FormBorderStyle.None;
            host.ShowInTaskbar=false;
            host.AutoScaleMode=AutoScaleMode.None;
            host.TopMost=true;
            using(dock=(Form)Activator.CreateInstance(dockType,new object[]{host})){
                var hostHandle=host.Handle;
                host.Activated+=(s,e)=>{if(guard){activated++;Console.Error.WriteLine("host "+Environment.StackTrace);}};
                dock.Activated+=(s,e)=>{if(guard){activated++;Console.Error.WriteLine("dock "+Environment.StackTrace);}};
                host.VisibleChanged+=(s,e)=>{if(host.Visible)shows++;};
                dock.VisibleChanged+=(s,e)=>{if(dock.Visible)shows++;};
                area=(Rectangle)Get("work");
                Startup();
                Placements();
                Transitions();
                InterruptedDrag(false);
                InterruptedDrag(true);
                NormalHotkey();
                Console.WriteLine("PASS "+checks+" checks in an isolated Windows desktop");
            }
        }
        Console.WriteLine("PASS both application forms disposed");
    }
}
