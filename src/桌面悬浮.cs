// 独立版使用自己的无框主窗体。DesktopDock 负责悬浮角色、拖动和窗口收放。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal sealed partial class DesktopDock : Form
{
    const int EdgeDistance=15, FrameInterval=15, ScreenInterval=750;
    static readonly IntPtr TopmostWindow=new IntPtr(-1);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point pt,uint flags);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int type,out uint x,out uint y);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int left,int top,int right,int bottom,int w,int h);
    [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr result,IntPtr left,IntPtr right,int mode);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int left,int top,int right,int bottom);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr h,IntPtr region,bool redraw);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [StructLayout(LayoutKind.Sequential, Pack=1)]
    struct Blend { public byte Op, Flags, Opacity, Format; }
    [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr window,IntPtr destDC,
        ref Point dest,ref Size size,IntPtr srcDC,ref Point origin,uint key,ref Blend blend,uint flags);
    const int Layered=0x80000, Transparent=0x20, NoActivateStyle=0x08000000;
    const uint NoSize=1, NoMove=2, NoZOrder=4, NoActivate=0x10, ShowPanel=0x40;
    const int ToolWindow=0x80, AppWindow=0x40000;

    internal enum Edge { Right, Left, Top, Floor }
    enum Phase { Starting, Open, Closing, Folded, Dragging, Opening, Growing }
    readonly Form host;
    readonly Timer timer=new Timer();
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly ToolTip hint = new ToolTip();
    readonly PanelRim rim=new PanelRim();
    Color rimColor=Color.FromArgb(196,211,202);
    Color bodyColor=Color.FromArgb(185,220,172),lineColor=Color.FromArgb(100,131,106),eyeColor=Color.FromArgb(38,59,49);

    Icon appIcon;

    Phase phase;
    Edge edge=Edge.Right;
    bool docked=true, mouseDown, released, suppressed;
    public bool HideOnFullscreen=true;
    Action afterExpand;
    public event Action TabOpened;
    Rectangle bounds, work, mask;
    Size restoreSize;
    int center, scale;
    Point gripAnchor;
    long checkScreenAt;

    // 拖动时单独保留指针所在屏幕和候选边，松手后才更新面板位置。
    bool pressed, draggingTab;
    Point down, lastPointer;
    Rectangle dragScreen, dragWork;
    Edge? dragEdge, tabEdge, detached;
    int dragDpi, nearestDistance, turnDistance;
    readonly DragonActor dragon=new DragonActor();
    readonly System.Threading.Tasks.Task<SpinePeek> dragonLoad=System.Threading.Tasks.Task.Run(()=>SpinePeek.OpenDragon());
    int dragonSize=72,dragonRate=60;
    bool dragonMotion=true;
    bool ParkedFigure {get{return FigureMode;}}
    bool PulseActive {get{return !ParkedFigure||animateFigure;}}
    long dragonMeterAt;
    int dragonFrames;
    double dragonCost;
    DragonPose prevPose;
    int lastDragonTick=-1;
    string dragonMeter="";

    Size tokenSize;
    LayeredSurface tokenImage;
    bool resetMotion;


    Rectangle slideRect;
    int startPos, currentPos, duration;
    long started;

    public DesktopDock(Form panel)
    {
        if (panel==null) throw new ArgumentNullException("panel");
        host=panel;
        FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.Manual;
        AutoScaleMode=AutoScaleMode.None;
        ShowInTaskbar=false;
        TopMost=true;
        Text=Program.Name+" · 悬浮窗";
        AccessibleName="展开"+Program.Name;
        Cursor=Cursors.Hand;
        pulse=new FramePulse(this,UpdateDock);
        appIcon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        host.Icon=Icon=appIcon;
        ConfigureHint();

        // 首次显示之前定位并裁剪，避免先从屏幕中央或左上角跳到边缘。
        Point initialPoint=Cursor.Position;
        SetDisplay(Screen.FromPoint(initialPoint).WorkingArea,DpiAt(initialPoint));
        center=work.Top+Math.Max(0,work.Height-restoreSize.Height)/2+GripOffset;
        bounds=PanelTarget();
        host.StartPosition=FormStartPosition.Manual;
        host.Bounds=bounds;
        host.HandleCreated+=HostHandleCreated;
        host.HandleDestroyed+=HostHandleDestroyed;
        host.Shown+=HostShown;
        timer.Tick+=(s,e)=>{if(phase!=Phase.Folded||!PulseActive)UpdateDock();};
        if (host.IsHandleCreated) HostHandleCreated(host,EventArgs.Empty);
        else host.CreateControl();
        if (host.Visible) HostShown(host,EventArgs.Empty);
    }

    // 短暂经过时不挡住悬浮角色的视线。
    void ConfigureHint()
    {
        hint.InitialDelay=850;
        hint.ReshowDelay=55;
        hint.SetToolTip(this,DragonHint);
        if (SystemInformation.HighContrast) return;
        hint.OwnerDraw=true;
        hint.Popup+=(s,e)=>{
            using (var font=new Font("Microsoft YaHei UI",Px(13),FontStyle.Regular,GraphicsUnit.Pixel)) {
                Size size=TextRenderer.MeasureText(hint.GetToolTip(this),font);
                e.ToolTipSize=new Size(size.Width+Px(14),Math.Max(size.Height+Px(8),Px(29)));
            }
        };
        hint.Draw+=(s,e)=>{
            e.Graphics.Clear(bodyColor);
            using (var font=new Font("Microsoft YaHei UI",Px(13),FontStyle.Regular,GraphicsUnit.Pixel))
                TextRenderer.DrawText(e.Graphics,e.ToolTipText,font,e.Bounds,eyeColor,
                    TextFormatFlags.SingleLine|TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
        };
    }

    void HostHandleCreated(object sender,EventArgs e)
    {
        int disable=1;
        DwmSetWindowAttribute(host.Handle,3,ref disable,sizeof(int)); // DWMWA_TRANSITIONS_FORCEDISABLED
        mask=Rectangle.Empty;
        ApplyMask(host.Bounds,false);
    }
    public void ApplyTheme(Color border,Color body,Color outline,Color eyes)
    {
        if (rimColor!=border) {
            rimColor=border;
            if (phase==Phase.Open && host.Visible) SyncRim();
        }
        if (appIcon!=null && bodyColor==body && lineColor==outline && eyeColor==eyes) return;
        bodyColor=body;
        lineColor=outline;
        eyeColor=eyes;
        if (Visible && (phase==Phase.Folded || phase==Phase.Dragging)) DrawToken();
    }
    void SyncRim()
    {
        rim.Sync(host.Handle,bounds,CornerRadius,rimColor);
    }
    void HostHandleDestroyed(object sender,EventArgs e)
    {
        rim.Dispose();
        mask=Rectangle.Empty;
    }
    void HostShown(object sender,EventArgs e)
    {
        if (phase!=Phase.Starting || released) return;
        FinishOpen();
        if (!suppressed) timer.Start();
    }
    static int DpiAt(Point p)
    {
        try {
            uint x,y;
            if (GetDpiForMonitor(MonitorFromPoint(p,2),0,out x,out y)==0 && x>0) return (int)x;
        } catch (DllNotFoundException) {} catch (EntryPointNotFoundException) {}
        return 96;
    }
    bool SetDisplay(Rectangle area,int dpi)
    {
        if (work==area && scale==dpi) return false;
        work=area;
        scale=dpi;
        restoreSize=new Size(Px(416),Px(753));
        mask=Rectangle.Empty;
        return true;
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams
    {
        get {
            var cp=base.CreateParams;
            cp.ExStyle=(cp.ExStyle & ~AppWindow) | ToolWindow | Layered;
            return cp;
        }
    }
    static int Limit(int n,int min,int max) { return Math.Max(min,Math.Min(n,max)); }
    int Px(int dip) { return (int)Math.Round(dip*scale/96.0); }

    // 分层窗口使用预乘透明像素。GDI+ 直接绘到同一块自顶向下的 DIB，
    // 只在尺寸变化时重建，拖动和淡出时不再逐帧复制 HBITMAP 或创建内存 DC。
    sealed class LayeredSurface : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct BitmapHeader
        {
            public uint size;
            public int width,height;
            public ushort planes,bits;
            public uint compression,bytes;
            public int xppm,yppm;
            public uint colors,important;
        }
        [DllImport("gdi32.dll",SetLastError=true)]
        static extern IntPtr CreateDIBSection(IntPtr dc,ref BitmapHeader header,uint usage,
            out IntPtr pixels,IntPtr section,uint offset);
        readonly Bitmap image;
        readonly IntPtr old;
        IntPtr dc,handle;
        public readonly Graphics Canvas;
        public Size Size {get {return image.Size;}}

        public LayeredSurface(int width,int height)
        {
            try {
                var header=new BitmapHeader {size=(uint)Marshal.SizeOf(typeof(BitmapHeader)),
                    width=width,height=-height,planes=1,bits=32};
                IntPtr pixels;
                dc=CreateCompatibleDC(IntPtr.Zero);
                handle=CreateDIBSection(dc,ref header,0,out pixels,IntPtr.Zero,0);
                if (handle==IntPtr.Zero || pixels==IntPtr.Zero || dc==IntPtr.Zero)
                    throw new System.ComponentModel.Win32Exception();
                old=SelectObject(dc,handle);
                if (old==IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
                image=new Bitmap(width,height,width*4,PixelFormat.Format32bppPArgb,pixels);
                Canvas=Graphics.FromImage(image);
            } catch {
                Dispose();
                throw;
            }
        }
        public bool Present(IntPtr window,Point dest,byte alpha)
        {
            Canvas.Flush();
            Point origin=Point.Empty;
            Size size=Size;
            var blend=new Blend{Opacity=alpha,Format=1};
            return UpdateLayeredWindow(window,IntPtr.Zero,ref dest,ref size,dc,ref origin,0,ref blend,2);
        }
        public void Dispose()
        {
            if (Canvas!=null) Canvas.Dispose();
            if (image!=null) image.Dispose();
            if (old!=IntPtr.Zero && dc!=IntPtr.Zero) SelectObject(dc,old);
            if (handle!=IntPtr.Zero) {DeleteObject(handle);handle=IntPtr.Zero;}
            if (dc!=IntPtr.Zero) {DeleteDC(dc);dc=IntPtr.Zero;}
        }
    }
    static void AddRoundedRect(GraphicsPath path,float left,float top,float right,float bottom,float diameter)
    {
        path.StartFigure();
        path.AddArc(left,top,diameter,diameter,180,90);
        path.AddArc(right-diameter,top,diameter,diameter,270,90);
        path.AddArc(right-diameter,bottom-diameter,diameter,diameter,0,90);
        path.AddArc(left,bottom-diameter,diameter,diameter,90,90);
        path.CloseFigure();
    }

    // 原生区域裁剪没有半透明像素。用只覆盖边缘的分层窗口补齐圆弧，
    // 所有输入仍送到主面板。描边跟随面板，不参与激活、切换或任务栏。
    sealed class PanelRim : IDisposable
    {
        // 只分配上下两条圆角和左右两条直边，避免每次缩放都复制窗口中央的透明像素。
        readonly NativeWindow[] strips={new NativeWindow(),new NativeWindow(),new NativeWindow(),new NativeWindow()};
        Rectangle last;
        Color lastColor;
        int radius;
        bool shown;
        static bool DrawStrip(IntPtr handle,Point pos,Rectangle part,int w,int h,int r,float stroke,Color color)
        {
            using (var image=new LayeredSurface(part.Width,part.Height)) {
                Graphics g=image.Canvas;
                g.Clear(Color.Transparent);
                using (var path=new GraphicsPath(FillMode.Alternate))
                using (var brush=new SolidBrush(color)) {
                    g.SmoothingMode=SmoothingMode.AntiAlias;
                    g.PixelOffsetMode=PixelOffsetMode.Half;
                    g.TranslateTransform(-part.X,-part.Y);
                    AddRoundedRect(path,0,0,w,h,2*r);
                    AddRoundedRect(path,stroke,stroke,w-stroke,h-stroke,2*(r-stroke));
                    g.FillPath(brush,path);
                }
                return image.Present(handle,pos,255);
            }
        }
        public void Sync(IntPtr owner,Rectangle rect,int r,Color color)
        {
            if (rect.Width<=2*r || rect.Height<=2*r) { Hide(); return; }
            bool reposition=!shown || last!=rect || radius!=r;
            if (!reposition && lastColor==color) return;
            float stroke=Math.Max(2f,r/9f);
            int t=(int)Math.Ceiling(stroke);
            int w=rect.Width,h=rect.Height;
            Rectangle[] pieces={
                new Rectangle(0,0,w,r),new Rectangle(0,h-r,w,r),
                new Rectangle(0,r,t,h-2*r),new Rectangle(w-t,r,t,h-2*r)
            };
            for (int i=0;i<strips.Length;i++) {
                NativeWindow strip=strips[i];
                Rectangle part=pieces[i];
                bool fresh=strip.Handle==IntPtr.Zero;
                if (fresh) strip.CreateHandle(new CreateParams {
                    Parent=owner, Style=unchecked((int)0x80000000),
                    ExStyle=ToolWindow|Layered|Transparent|NoActivateStyle
                });
                Point pos=new Point(rect.X+part.X,rect.Y+part.Y);
                // 调宽只刷新横边，调高只刷新竖边，位置变化无需重新绘制。
                bool resized=i<2?last.Width!=w:last.Height!=h;
                if ((fresh || resized || radius!=r || lastColor!=color) && !DrawStrip(strip.Handle,pos,part,w,h,r,stroke,color)) {
                    Dispose(); return;
                }
                if (reposition && !SetWindowPos(strip.Handle,TopmostWindow,pos.X,pos.Y,0,0,NoActivate|ShowPanel|NoSize)) {
                    Dispose(); return;
                }
            }
            shown=true;
            last=rect;
            lastColor=color;
            radius=r;
        }
        public void Hide()
        {
            if (!shown) return;
            foreach (var strip in strips) if (strip.Handle!=IntPtr.Zero) ShowWindow(strip.Handle,0);
            shown=false;
        }
        public void Dispose()
        {
            foreach (var strip in strips) if (strip.Handle!=IntPtr.Zero) strip.DestroyHandle();
            shown=false;
        }
    }

    // 自由悬浮时 Fold 仍沿上一次吸附的边收起。
    public string FoldEdge { get { return edge.ToString().ToLowerInvariant(); } }
    public bool CanTrim { get { return suppressed || phase==Phase.Folded; } }
    bool VerticalSlide { get { return edge==Edge.Top || edge==Edge.Floor; } }
    int Along(Point p) { return VerticalSlide?p.X:p.Y; }
    int GripOffset { get { return Px(11); } }
    Point GripOf(Rectangle visible)
    {
        return new Point(visible.Left+visible.Width/2,visible.Top+GripOffset);
    }
    int CornerRadius { get { return Px(16); } }
    int Axis(Rectangle r) { return VerticalSlide?r.Top:r.Left; }
    int Inward { get { return edge==Edge.Right || edge==Edge.Floor?-1:1; } }
    int HiddenPos { get { return edge==Edge.Floor?work.Bottom:edge==Edge.Top?work.Top-slideRect.Height:edge==Edge.Left?work.Left-slideRect.Width:work.Right; } }

    bool HasPanel()
    {
        return !released && !host.IsDisposed && !host.Disposing && host.IsHandleCreated;
    }
    void PresentPanel(Rectangle rect)
    {
        if (host.Bounds!=rect) host.Bounds=rect;
        if (!host.Visible) host.Show();
        bounds=host.Bounds;
    }
    void AlignPanel()
    {
        Rectangle target=PanelTarget();
        ApplyMask(target,false);
        PresentPanel(target);
        SyncRim();
    }
    void ActivatePanel()
    {
        host.Activate();
        SetForegroundWindow(host.Handle);
    }
    void FinishOpen()
    {
        if (suppressed || CheckFullscreen()) return;
        ShowOpenPanel();
        if (IsWindowEnabled(host.Handle)) ActivatePanel();
        if (afterExpand!=null) {
            var focus=afterExpand;
            afterExpand=null;
            focus();
        }
    }
    void ShowOpenPanel()
    {
        phase=Phase.Open;
        if(figureFrame!=null&&FigureMode&&figure.Local)EndWorker();
        ReleaseToken();
        // 仅贴边展开时需要及时捕捉面板外的短按。自由悬浮的拖动由鼠标消息发起。
        timer.Interval=docked?20:100;
        mouseDown=docked && ButtonsDown();
        AlignPanel();
    }

    // work 指向停靠的显示器。滑入、滑出时面板自身的坐标可能已经越过屏幕边界。
    public bool CheckFullscreen()
    {
        if (!HasPanel()) return false;
        SetSuppressed(HideOnFullscreen && FullscreenWindow.IsForegroundFullscreen(work,suppressed));
        return suppressed;
    }

    void SetSuppressed(bool hide)
    {
        if (suppressed==hide || !HasPanel()) return;
        suppressed=hide;
        if (hide) {
            timer.Stop();
            pulse.Dispose();clickedAt=-1;pointer.Reset();
            if(FigureMode&&figure.Local)EndWorker();
            ReleaseToken();
            hint.Active=false;
            afterExpand=null;
            // 在动画中切到全屏时保留目标状态，拖动中断则回到拖动前的位置。
            bool folded=phase==Phase.Folded || phase==Phase.Closing ||
                (phase==Phase.Dragging && draggingTab) || host.WindowState==FormWindowState.Minimized;
            phase=folded?Phase.Folded:Phase.Open;
            pressed=false;
            if (Capture) Capture=false;
            rim.Hide();
            Hide();
            host.Hide();
            return;
        }
        // 游戏可能临时改变了分辨率。按原停靠点重新计算，恢复过程中不激活窗口。
        Screen screen=Screen.FromRectangle(work);
        SetDisplay(screen.WorkingArea,DpiAt(new Point(screen.Bounds.Left+1,screen.Bounds.Top+1)));
        hint.Active=!FigureMode;
        // WinForms 在首次 Show 后还会尝试聚焦活动控件。仅在恢复显示的同步调用内阻止聚焦。
        Form target=phase==Phase.Folded ? this : host;
        bool enabled=target.Enabled;
        target.Enabled=false;
        try {
            if (phase==Phase.Folded) ParkPanel();
            else ShowOpenPanel();
        } finally { target.Enabled=enabled; }
        timer.Start();
    }
    static bool PrimaryDown()
    {
        return GetAsyncKeyState(SystemInformation.MouseButtonsSwapped?2:1)<0;
    }
    static bool ButtonsDown()
    {
        return GetAsyncKeyState(1)<0 || GetAsyncKeyState(2)<0 || GetAsyncKeyState(4)<0;
    }

    bool OutsidePanel(Point point)
    {
        if (bounds.Contains(point) || !IsWindowEnabled(host.Handle)) return false;
        IntPtr hit=WindowFromPoint(point);
        // 文件选择器与模态对话框属于宿主，不作为面板外部点击。
        return hit!=host.Handle && GetAncestor(hit,3)!=host.Handle;
    }
    void CheckScreen(Rectangle rect)
    {
        Screen screen=Screen.FromRectangle(rect);
        int dpi=DpiAt(new Point(screen.Bounds.Left+1,screen.Bounds.Top+1));
        if (!SetDisplay(screen.WorkingArea,dpi)) return;
        if (phase==Phase.Folded) resetMotion=true;
        else AlignPanel();
    }
    void UpdateDock()
    {
        if (suppressed || !HasPanel()) return;
        if (phase==Phase.Dragging) {
            if (GetAsyncKeyState(27)<0) CancelDrag();
            else if (!PrimaryDown()) Drop(Cursor.Position);
            else TrackDrag(Cursor.Position);
            return;
        }
        if (phase==Phase.Opening || phase==Phase.Closing) { AnimatePanel(); return; }
        if (phase==Phase.Growing) { GrowPanel(); return; }
        if (phase==Phase.Folded) {
            long now=clock.ElapsedMilliseconds;
            if (!pressed && now>=checkScreenAt) {
                checkScreenAt=now+ScreenInterval;
                CheckScreen(Bounds);
            }
            if(ParkedFigure){
                if(clicking&&now-clickedAt>=figure.ClickLength*1000&&!pressed){
                    clickedAt=-1;afterExpand=TabOpened;Expand();return;
                }
                if(resetMotion||(edge==Edge.Floor&&animateFigure))PositionTab();
                else if(!pressed&&animateFigure)DrawFigure(null);
                return;
            }
            if (!resetMotion)
                center=dragon.Advance(now,center,work,Bounds,scale/96f,Cursor.Position,pressed,dragonMotion);
            PositionTab();
            return;
        }
        if (phase!=Phase.Open) return;
        if (host.WindowState==FormWindowState.Minimized) { ParkPanel(); return; }
        // 即使宿主因模态对话框暂不可用，也持续跟踪按键状态，避免关闭对话框时误折叠。
        bool downNow=docked && ButtonsDown();
        bool click=downNow && !mouseDown;
        mouseDown=downNow;
        if (!host.Visible || !IsWindowEnabled(host.Handle)) return;
        if (bounds!=host.Bounds) {
            bounds=host.Bounds;
            ApplyMask(bounds,false);
            SyncRim();
        }
        if (!downNow && clock.ElapsedMilliseconds>=checkScreenAt) {
            checkScreenAt=clock.ElapsedMilliseconds+ScreenInterval;
            CheckScreen(bounds);
        }
        if (click && OutsidePanel(Cursor.Position) && !CheckFullscreen()) Fold();
    }
    public void BeginPanelDrag()
    {
        if (!HasPanel() || phase!=Phase.Open || !host.Visible ||
            !IsWindowEnabled(host.Handle) || !PrimaryDown()) return;
        BeginDrag(Cursor.Position,false);
    }
    void BeginDrag(Point pt,bool fromTab)
    {
        if (!HasPanel()) return;
        rim.Hide();
        draggingTab=fromTab;
        dragEdge=fromTab?(Edge?)edge:null;
        dragScreen=Rectangle.Empty;
        detached=null;
        nearestDistance=fromTab?DistanceTo(edge,down,work):0;

        if(FigureMode)BeginFigureDrag(fromTab);
        phase=Phase.Dragging;
        pulse.Dispose();pointer.Reset();clickedAt=-1;
        if (!fromTab) host.Hide();
        timer.Interval=FrameInterval;
        hint.Active=false;
        resetMotion=true;
        TrackDrag(pt);
        if (!Visible) Show();
        // 两种拖动共用鼠标消息，定时器仅补足失去捕获、形变和松手。
        pressed=true;
        Capture=true;
    }
    static int DistanceTo(Edge side,Point p,Rectangle area)
    {
        switch (side) {
            case Edge.Left:return Math.Max(0,p.X-area.Left);
            case Edge.Right:return Math.Max(0,area.Right-p.X);
            case Edge.Top:return Math.Max(0,p.Y-area.Top);
            default:return Math.Max(0,area.Bottom-p.Y);
        }
    }
    Edge? EdgeAt(Point pt)
    {
        float unit=dragDpi/96f;
        // 任务栏上方优先落地，拖到下角也不自动打开面板。
        float landing=25*unit;
        if(FigureMode){
            int size=StandingExtent(Math.Max(1,(int)Math.Round(figureWidth*unit)));
            landing=Math.Max(landing,figure.DragMargin(size).Height);
        }
        if (dragWork.Bottom-pt.Y<=landing) return Edge.Floor;
        if (dragEdge.HasValue && dragEdge!=Edge.Floor) {
            int d=DistanceTo(dragEdge.Value,pt,dragWork);
            nearestDistance=Math.Min(nearestDistance,d);
            if (d<nearestDistance+6*unit) return dragEdge;
            detached=dragEdge;
            turnDistance=d;
        }
        if (detached.HasValue) {
            int d=DistanceTo(detached.Value,pt,dragWork);
            turnDistance=Math.Max(turnDistance,d);
            if (d>EdgeDistance*unit || turnDistance-d>=4*unit) detached=null;
        }
        int left=DistanceTo(Edge.Left,pt,dragWork),right=DistanceTo(Edge.Right,pt,dragWork);
        int top=DistanceTo(Edge.Top,pt,dragWork);
        Edge best=left<right?Edge.Left:Edge.Right;
        int distance=Math.Min(left,right);
        if (top<distance) { distance=top;best=Edge.Top; }
        if (distance>EdgeDistance*unit || detached==best) return null;
        nearestDistance=distance;
        return best;
    }
    void TrackDrag(Point pt)
    {
        if (!dragScreen.Contains(pt)) {
            if (!dragScreen.IsEmpty) { dragEdge=null;detached=null; }
            Screen screen=Screen.FromPoint(pt);
            dragScreen=screen.Bounds;
            dragWork=screen.WorkingArea;
            dragDpi=DpiAt(pt);
        }
        if (resetMotion || pt!=lastPointer) dragEdge=EdgeAt(pt);
        lastPointer=pt;
        PositionToken(dragEdge,pt,dragWork);
    }
    void ReleaseDrag()
    {
        pressed=false;
        Capture=false;
        hint.Active=!FigureMode;
    }
    void Drop(Point pt)
    {
        TrackDrag(pt);
        ReleaseDrag();
        SetDisplay(dragWork,DpiAt(pt));
        docked=dragEdge.HasValue;
        if (docked) {
            edge=dragEdge.Value;
            center=Along(pt);
            if (edge==Edge.Floor) ParkPanel();
            else StartReveal();
        } else {
            gripAnchor=pt;
            StartGrow();
        }
    }
    void CancelDrag()
    {
        ReleaseDrag();
        if (draggingTab) ParkPanel();
        else {
            Hide();
            FinishOpen();
        }
    }
    Rectangle PanelTarget()
    {
        int vw=Math.Min(restoreSize.Width,work.Width);
        int vh=Math.Min(restoreSize.Height,work.Height);
        int x,y;
        if (docked && VerticalSlide) {
            x=Limit(center-vw/2,work.Left,work.Right-vw);
            y=edge==Edge.Top?work.Top:work.Bottom-vh;
        } else {
            // 落点是横条中心。先向下展开，底部空间不足时缩短，再不足才上移。
            int mx=Math.Min(Px(10),(work.Width-vw)/2);
            int minH=Math.Min(vh,Px(290)), my=Math.Min(Px(10),(work.Height-minH)/2);
            x=docked?(edge==Edge.Left?work.Left:work.Right-vw):
                Limit(gripAnchor.X-vw/2,work.Left+mx,work.Right-vw-mx);
            y=Limit((docked?center:gripAnchor.Y)-GripOffset,work.Top+my,work.Bottom-my-minH);
            vh=Math.Min(vh,work.Bottom-y-my);
        }
        return new Rectangle(x,y,vw,vh);
    }
    // 只移动垂直于吸附边的坐标。多屏下裁去越界部分，避免滑到相邻显示器。
    void SetSlidePosition(int pos)
    {
        currentPos=pos;
        int x=VerticalSlide?slideRect.X:pos, y=VerticalSlide?pos:slideRect.Y;
        Rectangle next=new Rectangle(x,y,slideRect.Width,slideRect.Height);
        Rectangle screen=SystemInformation.VirtualScreen;
        bool clip=edge==Edge.Floor || (edge==Edge.Top?work.Top>screen.Top:edge==Edge.Left?work.Left>screen.Left:work.Right<screen.Right);
        ApplyMask(next,clip);
        PresentPanel(next);
    }
    static void Combine(IntPtr region,IntPtr part,int method)
    {
        if (part==IntPtr.Zero) return;
        CombineRgn(region,region,part,method);
        DeleteObject(part);
    }
    void ApplyMask(Rectangle outer,bool slide,Rectangle? reveal=null)
    {
        if (outer.Width<=0 || outer.Height<=0) return;
        Rectangle cut=Rectangle.FromLTRB(0,0,outer.Width,outer.Height);
        if (slide) {
            Rectangle area=work;
            area.Offset(-outer.X,-outer.Y);
            cut.Intersect(area);
        }
        if (!reveal.HasValue && mask==cut) return;
        int w=outer.Width,h=outer.Height,r=CornerRadius;
        // 圆弧在抗锯齿描边下内收一像素，直边仍贯穿整个面板。
        IntPtr region=CreateRoundRectRgn(1,1,w,h,2*r-2,2*r-2);
        if (region==IntPtr.Zero) return;
        Combine(region,CreateRectRgn(0,r,w,h-r),2);
        Combine(region,CreateRectRgn(r,0,w-r,h),2);
        if (slide) Combine(region,CreateRectRgn(cut.Left,cut.Top,cut.Right,cut.Bottom),1);
        if (reveal.HasValue) {
            Rectangle a=reveal.Value;
            int d=Math.Min(Math.Min(a.Width,a.Height),Px(46));
            Combine(region,CreateRoundRectRgn(a.Left,a.Top,a.Right+1,a.Bottom+1,d,d),1);
        }
        if (SetWindowRgn(host.Handle,region,true)==0) DeleteObject(region);
        else mask=reveal.HasValue?Rectangle.Empty:cut;
    }
    void StartGrow()
    {
        phase=Phase.Growing;
        timer.Interval=FrameInterval;
        slideRect=PanelTarget();
        started=clock.ElapsedMilliseconds;
        duration=300;
        GrowPanel();
        SetWindowPos(Handle,TopmostWindow,0,0,0,0,NoActivate|NoMove|NoSize);
    }
    void GrowPanel()
    {
        double t=Math.Min(1,(clock.ElapsedMilliseconds-started)/(double)duration);
        double rest=Math.Pow(1-t,3);
        Rectangle next=slideRect;
        Point grip=GripOf(slideRect);
        // 正常展开时横条不动。靠近角落时从落点平滑移动到可见范围内。
        next.Offset((int)Math.Round((gripAnchor.X-grip.X)*rest),(int)Math.Round((gripAnchor.Y-grip.Y)*rest));
        int mid=grip.X-slideRect.Left;
        int half=Px(29);
        Rectangle reveal=Rectangle.FromLTRB((int)((mid-half)*rest),0,
            next.Width-(int)((next.Width-mid-half)*rest),
            next.Height-(int)((next.Height-2*GripOffset)*rest));
        if (t<1) ApplyMask(next,next.Location!=slideRect.Location,reveal);
        else ApplyMask(next,false);
        if (bounds!=next || !host.Visible) PresentPanel(next);
        if (Visible) {
            if (t<.47 && tokenImage!=null) tokenImage.Present(Handle,Location,(byte)(255*(1-t/.47)));
            else Hide();
        }
        if (t>=1) FinishOpen();
    }

    void ParkPanel()
    {
        rim.Hide();
        docked=true;
        // 收起后追踪视线，工作区与 DPI 单独低频检查。
        timer.Interval=ParkInterval;
        phase=Phase.Folded;
        if(ParkedFigure)ResetFigure();
        resetMotion=true;
        Rectangle home=PanelTarget();
        host.Hide();
        host.WindowState=FormWindowState.Normal;
        host.Bounds=home;
        ApplyMask(home,false);
        PositionTab();
        Show();
        UpdatePulse();
    }
    void Slide(bool opening)
    {
        rim.Hide();
        phase=opening?Phase.Opening:Phase.Closing;
        startPos=currentPos;
        started=clock.ElapsedMilliseconds;
        int distance=Math.Abs((opening?Axis(slideRect):HiddenPos)-startPos);
        duration=Limit((opening?240:195)*distance/Math.Max(1,VerticalSlide?slideRect.Height:slideRect.Width),90,260);
        timer.Interval=FrameInterval;
        AnimatePanel();
    }
    void AnimatePanel()
    {
        bool opening=phase==Phase.Opening;
        double t=Math.Min(1,(clock.ElapsedMilliseconds-started)/(double)duration);
        double k=opening?1-Math.Pow(1-t,3):t*t*(3-2*t);
        int end=opening?Axis(slideRect):HiddenPos;
        if (!opening && t>=1) { ParkPanel(); return; }
        SetSlidePosition(startPos+(int)Math.Round((end-startPos)*k));
        if (t<1) return;
        FinishOpen();
    }

    public void Fold()
    {
        if (!HasPanel() || phase!=Phase.Open || !host.Visible || !IsWindowEnabled(host.Handle)) return;
        slideRect=host.Bounds;
        if (slideRect.IsEmpty) return;
        if (!docked || edge!=Edge.Floor) center=Along(GripOf(slideRect));
        currentPos=Axis(slideRect);
        Slide(false);
    }
    // 返回 true 表示本次开始收起。动画中再次按键时，从当前位置反向滑动。
    public bool ToggleByHotkey(Action onExpanded)
    {
        if (suppressed || !HasPanel() || pressed || !IsWindowEnabled(host.Handle) || CheckFullscreen()) return false;
        switch (phase) {
            case Phase.Folded:
            case Phase.Closing:
                afterExpand=onExpanded;
                Expand();
                return false;
            case Phase.Opening:
                afterExpand=null;
                Slide(false);
                return true;
            case Phase.Open:
                if (host.WindowState==FormWindowState.Minimized || !host.Visible) {
                    Expand();
                    onExpanded();
                    return false;
                }
                Fold();
                return phase==Phase.Closing;
            default:
                return false;
        }
    }
    public void Expand()
    {
        if (suppressed || !HasPanel() || !IsWindowEnabled(host.Handle)) return;
        switch (phase) {
            case Phase.Open:
                if (host.WindowState==FormWindowState.Minimized) host.WindowState=FormWindowState.Normal;
                if (!host.Visible) host.Show();
                ActivatePanel();
                break;
            case Phase.Folded:
                StartReveal();
                break;
            case Phase.Closing:
                Slide(true);
                break;
        }
    }
    void StartReveal()
    {
        pulse.Dispose();clickedAt=-1;
        docked=true;
        slideRect=PanelTarget();
        currentPos=HiddenPos+Inward;
        Hide();
        Slide(true);
    }
    const string DragonHint="左键展开，拖动可改变位置，右键切换抱椒打盹和喷火";
    public void DragonSettings(int size,int rate,bool animate){
        if(dragonSize==size&&dragonRate==rate&&dragonMotion==animate)return;
        dragonSize=size;dragonRate=rate;dragonMotion=animate;
        if(phase==Phase.Folded&&!suppressed&&!ParkedFigure){
            resetMotion=true;PositionTab();UpdatePulse();
        }
    }
    void PositionTab(){
        if(edge==Edge.Floor&&!FigureMode){
            int half=(DragonPose.Bounds(4,dragonSize,scale).Width+1)/2;
            center=Limit(center,work.Left+half,work.Right-half);
        }
        PositionToken(edge,new Point(center,center),work);
    }
    static int Pixels(float value,float unit) { return (int)Math.Round(value*unit); }
    void PositionToken(Edge? side,Point pt,Rectangle area){
        bool held=phase==Phase.Dragging;
        int dpi=held&&dragDpi>0?dragDpi:scale;
        if(FigureMode){
            if(held)side=null;
            if(held||side==Edge.Floor)PositionStanding(pt,area,dpi,held);
            else PositionFigure(side.Value,pt,area,dpi);
            return;
        }
        if(figureFrame!=null){ReleaseToken();resetMotion=true;}
        int index=!side.HasValue?3:FigureEdge(side);
        Size size=DragonPose.Bounds(index,dragonSize,dpi);
        size.Width=Math.Max(1,Math.Min(area.Width,size.Width));
        size.Height=Math.Max(1,Math.Min(area.Height,size.Height));
        bool reset=resetMotion||tabEdge!=side||tokenSize!=size;
        long now=clock.ElapsedMilliseconds;
        if(reset){
            hint.SetToolTip(this,DragonHint);
            dragon.Reset(now,index);resetMotion=false;
            dragonFrames=0;dragonCost=0;dragonMeterAt=now;dragonMeter="";
            lastDragonTick=-1;
        }
        int x=Limit(pt.X-size.Width/2,area.Left,area.Right-size.Width);
        int y=Limit(pt.Y-size.Height/2,area.Top,area.Bottom-size.Height);
        if(side==Edge.Left)x=area.Left;
        if(side==Edge.Right)x=area.Right-size.Width;
        if(side==Edge.Top)y=area.Top;
        if(side==Edge.Floor)y=area.Bottom-size.Height;
        if(held&&!side.HasValue){
            float tilt=reset?0:Math.Max(-16,Math.Min(16,(x-Left)*.65f));
            dragon.Pose.Tilt+=(tilt-dragon.Pose.Tilt)*.24f;
        }
        tabEdge=side;tokenSize=size;
        var pose=dragon.Pose;
        int tick=pose.Tick;
        bool paint=reset||tick!=lastDragonTick||pose.Action!=prevPose.Action||pose.Flip!=prevPose.Flip||
            Math.Abs(pose.GazeX-prevPose.GazeX)>.002f || Math.Abs(pose.GazeY-prevPose.GazeY)>.002f||
            Math.Abs(pose.Reach-prevPose.Reach)>.002f||Math.Abs(pose.Tilt-prevPose.Tilt)>.15f;
        if(paint||monitor)DrawToken(new Point(x,y));
        else if(Left!=x||Top!=y)SetWindowPos(Handle,IntPtr.Zero,x,y,0,0,NoActivate|NoSize|NoZOrder);
    }
    void ReleaseToken(){
        ReleaseFigureOutput();
        if(tokenImage!=null){tokenImage.Dispose();tokenImage=null;}
        tokenSize=Size.Empty;lastDragonTick=-1;
    }
    void DrawToken(Point? dest=null){
        if(tokenSize.IsEmpty)return;
        if(ShowFigure){DrawFigure(dest);return;}
        if(tokenImage==null||tokenImage.Size!=tokenSize){
            if(tokenImage!=null)tokenImage.Dispose();
            tokenImage=new LayeredSurface(tokenSize.Width,tokenSize.Height);
        }
        var canvas=tokenImage.Canvas;
        long start=clock.ElapsedTicks;
        canvas.Clear(Color.Transparent);
        var pose=dragon.Pose;
        dragonLoad.GetAwaiter().GetResult().PaintDragon(canvas,new Rectangle(Point.Empty,tokenSize),pose);
        if(monitor&&phase==Phase.Folded){
            dragonCost+=(clock.ElapsedTicks-start)*1000.0/Stopwatch.Frequency;
            long ms=clock.ElapsedMilliseconds-dragonMeterAt;
            ++dragonFrames;
            if(ms>=1000){
                dragonMeter=Math.Round(dragonFrames*1000.0/ms)+" FPS";
                if(Report!=null)Report("龙泡泡 · "+dragonMeter+" · "+(dragonCost/dragonFrames).ToString("0.00")+" ms/帧");
                dragonFrames=0;dragonCost=0;dragonMeterAt=clock.ElapsedMilliseconds;
            }
            if(dragonMeter.Length>0){
                using(var font=new Font("Segoe UI",Math.Max(9,Math.Min(15,tokenSize.Width/8)),FontStyle.Bold,GraphicsUnit.Pixel))
                using(var brush=new SolidBrush(Color.FromArgb(200,22,42,52))){
                    SizeF m=canvas.MeasureString(dragonMeter,font);
                    float x=tabEdge==Edge.Right?tokenSize.Width-m.Width-3:0,y=tabEdge==Edge.Top?tokenSize.Height-m.Height-2:0;
                    canvas.FillRectangle(brush,x,y,m.Width+3,m.Height+2);
                    canvas.DrawString(dragonMeter,font,Brushes.White,x+1,y+1);
                }
            }
        }
        if(tokenImage.Present(Handle,dest??Location,255)){
            if(dest.HasValue)UpdateBounds();
            lastDragonTick=pose.Tick;prevPose=pose;
        }
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing && !released) {
            released=true;
            timer.Dispose();
            pulse.Dispose();
            host.Shown-=HostShown;
            host.HandleCreated-=HostHandleCreated;
            host.HandleDestroyed-=HostHandleDestroyed;
            hint.Dispose();
            if (appIcon!=null) appIcon.Dispose();
            dragonLoad.ContinueWith(t=>{if(t.Status==System.Threading.Tasks.TaskStatus.RanToCompletion)t.Result.Dispose();});
            ReleaseToken();
            if(figure!=null){figure.Dispose();figure=null;}
            rim.Dispose();
        }
        base.Dispose(disposing);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Alt+F4 关闭悬浮条时交给宿主处理，以便保存数据和确认未提交的编辑。
        if (HasPanel() && e.CloseReason==CloseReason.UserClosing) {
            e.Cancel=true;
            Expand();
            host.BeginInvoke(new Action(host.Close));
            return;
        }
        base.OnFormClosing(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if(e.Button==MouseButtons.Right&&phase==Phase.Folded&&!ShowFigure&&!suppressed&&!pressed){
            dragon.Next(clock.ElapsedMilliseconds);DrawToken();return;
        }
        if (e.Button!=MouseButtons.Left || phase!=Phase.Folded) return;
        down=PointToScreen(e.Location);
        pressed=Capture=true;
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if(!pressed)return;
        Point pt=Cursor.Position;
        if (phase==Phase.Dragging) TrackDrag(pt);
        else if (Math.Max(Math.Abs(pt.X-down.X),Math.Abs(pt.Y-down.Y))>=Px(5))
            BeginDrag(pt,true);
    }
    protected override void OnMouseUp(MouseEventArgs e)
    {
        if (e.Button!=MouseButtons.Left || !pressed) return;
        Point pt=Cursor.Position;
        if (phase==Phase.Dragging) Drop(pt);
        else {
            ReleaseDrag();
            if(!clicking&&ShowFigure&&animateFigure&&figure.ClickLength>0){
                clickedAt=clock.ElapsedMilliseconds;lastPose=-1;DrawFigure(null);return;
            }
            clickedAt=-1;
            afterExpand=TabOpened;
            Expand();
        }
    }
    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        if (pressed && !Capture && phase!=Phase.Dragging) pressed=false;
    }
    protected override void OnPaintBackground(PaintEventArgs e) {}
}
