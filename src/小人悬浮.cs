using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;

// 同一只小人负责贴边、拖动和任务栏行走。
internal sealed partial class DesktopDock {
    readonly PeekHover pointer=new PeekHover();
    Bitmap figureFrame;
    SpinePeek figure;
    int figureWidth;
    long clickedAt=-1,poseAt;
    int lastClip=-1;
    bool clicking {get{return clickedAt>=0&&figure!=null&&figure.Local;}}
    bool animateFigure=true;
    long arrivalAt,idleElapsed;
    int lastPose=-1;
    Size cachedSize;
    Edge? cachedSide;
    bool FigureMode {get{return figureWidth>0 && figure!=null;}}
    bool ShowFigure {get{return FigureMode;}}
    int ParkInterval {get{return FigureMode && animateFigure?250:ScreenInterval;}}
    public void SetFigure(int width,bool animate,string style,SpinePeek prepared=null) {
        bool same=prepared==null&&figure!=null && figure.Style==style;
        if(width==figureWidth && animate==animateFigure && (width==0 || same))return;
        EndWorker();
        if(width!=0 && !same){
            try {
                var next=prepared??new SpinePeek(style);
                if(figure!=null)figure.Dispose();
                figure=next;
            }catch(Exception ex){
                Debug.WriteLine(ex);
                width=0;
            }
        }
        if(width==0 && figure!=null){figure.Dispose();figure=null;}
        figureWidth=width;animateFigure=animate;clickedAt=-1;lastClip=-1;
        pointer.Reset();idleElapsed=0;
        ClearPoses();
        hint.Active=!FigureMode&&!suppressed&&phase!=Phase.Dragging;
        hint.SetToolTip(this,FigureMode?null:DragonHint);
        if(phase==Phase.Folded&&!suppressed){
            ResetFigure();resetMotion=true;
            timer.Interval=ParkInterval;
            ReleaseToken();PositionTab();UpdatePulse();
        }
    }
    void Hover(bool next) {
        if(suppressed||!ShowFigure||phase!=Phase.Folded)return;
        // 行走时角色也可能主动走到静止的鼠标下，统一由每帧位置更新处理。
        if(edge==Edge.Floor&&animateFigure)return;
        // 分层窗口的透明区域会随动画改变，不能把轮廓移动造成的 Leave 视为鼠标离开。
        if(!next&&animateFigure&&Bounds.Contains(Cursor.Position))return;
        if(!pointer.Move(next,clock.ElapsedMilliseconds,animateFigure,figure.HoverMs))return;
        if(!pressed){
            if(animateFigure)UpdatePulse();
            DrawToken();
        }
    }

    static int FigureEdge(Edge? side){
        return side==Edge.Left?0:side==Edge.Top?1:side==Edge.Floor?4:2;
    }
    void ResetFigure(){
        arrivalAt=clock.ElapsedMilliseconds;floorTime=arrivalAt;walkSeconds=0;useMovePose=false;clickedAt=-1;lastClip=-1;lastPose=-1;
        pointer.Reset();idleElapsed=0;
        checkScreenAt=arrivalAt+ScreenInterval;
        ResetMetrics();
        if(figure!=null)figure.ResetMix();
    }
    void ReleaseFigureOutput(){
        if(figureFrame!=null){figureFrame.Dispose();figureFrame=null;}
        if(cache.Count!=0||overlay!=null||figure!=null)ClearPoses();
    }
    void PositionFigure(Edge side,Point pt,Rectangle area,int dpi){
        bool top=side==Edge.Top;
        bool meter=monitor&&animateFigure&&phase==Phase.Folded;
        Size size;
        if(figure.Local)size=figure.WindowSize(FigureEdge(side),figureWidth,dpi,meter);
        else{
            double unit=figureWidth*dpi/96.0;
            size=new Size((int)Math.Round(unit*(top?296.0/210:1)),
                (int)Math.Round(unit*(top?224.0/210:334.0/210))+(meter?27:0));
        }
        size.Width=Math.Max(1,Math.Min(size.Width,area.Width));
        size.Height=Math.Max(1,Math.Min(size.Height,area.Height));
        int x=top?Limit(pt.X-size.Width/2,area.Left,area.Right-size.Width):
            side==Edge.Left?area.Left:area.Right-size.Width;
        int y=top?area.Top:Limit(pt.Y-size.Height/2,area.Top,area.Bottom-size.Height);
        bool redraw=resetMotion||tabEdge!=side||size!=tokenSize||figureFrame==null;

        tokenSize=size;tabEdge=side;resetMotion=false;
        if(redraw)DrawFigure(new Point(x,y));
        else if(Left!=x||Top!=y)SetWindowPos(Handle,IntPtr.Zero,x,y,0,0,NoActivate|NoSize|NoZOrder);
    }
    protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);
        if(ShowFigure)Hover(true);
        else if(!suppressed&&!pressed&&phase==Phase.Folded)dragon.Enter(clock.ElapsedMilliseconds,dragonMotion);
    }
    protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);
        if(ShowFigure)Hover(false);
        else if(!Bounds.Contains(Cursor.Position))dragon.Leave();
    }
}
