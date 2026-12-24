using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Threading;

// 一次只排队一帧。按绝对时间推进，错过的刷新点直接略过，不让绘制事件堆积。
internal sealed class FramePulse : IDisposable {
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);
    readonly Control owner;
    readonly Action callback;
    readonly object gate=new object();
    int hz,generation;
    public FramePulse(Control control,Action paint){owner=control;callback=paint;}
    public void Run(int rate){
        if(rate==hz)return;
        Dispose();
        hz=rate;
        int token=++generation;
        var clock=Stopwatch.StartNew();
        var thread=new Thread(()=>Tick(token,rate,clock));
        thread.IsBackground=true;
        thread.Name="Memo.Animation";
        thread.Start();
    }
    void Tick(int token,int rate,Stopwatch clock){
        bool fine=timeBeginPeriod(1)==0;
        try{
            double period=1000.0/rate,deadline=period;
            int queued=0;
            while(token==Volatile.Read(ref generation)){
                lock(gate){
                    while(token==generation){
                        int due=(int)Math.Round(deadline-clock.Elapsed.TotalMilliseconds);
                        if(due<=0)break;
                        Monitor.Wait(gate,due);
                    }
                    if(token!=generation)return;
                }
                // 定时线程只发通知。窗口销毁或帧率切换后，旧回调直接失效。
                if(Interlocked.Exchange(ref queued,1)==0){
                    try{
                        owner.BeginInvoke(new Action(()=>{
                            if(token!=generation)return;
                            Interlocked.Exchange(ref queued,0);
                            callback();
                        }));
                    }catch(InvalidOperationException){return;}
                }
                double now=clock.Elapsed.TotalMilliseconds;
                deadline=Math.Max(deadline+period,(Math.Floor((now+.5)/period)+1)*period);
            }
        }finally{if(fine)timeEndPeriod(1);}
    }
    public void Dispose(){
        if(hz==0)return;
        hz=0;
        lock(gate){++generation;Monitor.PulseAll(gate);}
    }
}


internal sealed partial class DesktopDock {
    FramePulse pulse;
    public bool UsesLiveCurves {get{return !suppressed&&(phase==Phase.Folded||phase==Phase.Dragging)&&ParkedFigure&&animateFigure&&figure.Local;}}
    int target=60;
    bool monitor;
    int serial,version,waiting,pendingClip,pendingOffset;
    long pendingSince,cooldown;
    public Action<object> Send;
    public Action<string> Report;
    int draws,hits,live;
    double millis;
    long measuredFrom;
    string rateText="…";
    float avgTime;
    bool lastReady;
    const int BitmapBudget=40*1024*1024;
    readonly Dictionary<int,Bitmap> cache=new Dictionary<int,Bitmap>();
    Bitmap overlay;
    void ResetMetrics(){
        measuredFrom=clock.ElapsedMilliseconds;
        draws=hits=live=0;millis=0;
    }
    void UpdatePulse(){
        if(!suppressed&&phase==Phase.Folded&&PulseActive&&!released)pulse.Run(ParkedFigure?target:dragonRate);
        else pulse.Dispose();
    }
    public void Playback(int fps,bool stats){
        if(fps!=30&&fps!=60&&fps!=90&&fps!=120)return;
        bool resize=monitor!=stats;
        if(resize||target!=fps)ClearPoses();
        target=fps;monitor=stats;
        if(resize&&phase==Phase.Folded&&!suppressed){resetMotion=true;PositionTab();}
        UpdatePulse();
    }
    void EndWorker(){
        ++version;waiting=0;cooldown=0;
        if(Send!=null)Send(new {cmd="rigReset",version=version});
    }
    void ClearPoses(){
        foreach(var frame in cache.Values)frame.Dispose();
        cache.Clear();
        if(overlay!=null){overlay.Dispose();overlay=null;}
        if(figure!=null)figure.ClearLive();
        waiting=0;
        cachedSize=Size.Empty;lastPose=-1;lastClip=-1;
        ResetMetrics();
    }
    void AskCurve(int clip,int step,long now){
        if(!figure.Local||!animateFigure||Send==null||now<cooldown)return;
        if(waiting!=0&&now-pendingSince<12000)return;
        int first,n;
        if(!figure.NextBlock(clip,step,target,out first,out n))return;
        waiting=++serial;
        pendingSince=now;pendingClip=clip;pendingOffset=first;
        Send(new {cmd="rigSolve",version=version,id=figure.Style,index=clip,number=waiting,offset=first,
            total=figure.CountSteps(clip,target),amount=n});
    }
    public async void ReceiveCurve(int number,string data){
        if(number==0||number!=waiting||released)return;
        try{
            int ms=0,total=0;
            bool standing=pendingClip==3||pendingClip==4;
            if(standing){
                var fields=data.Split('|');
                if(fields.Length!=3||!Int32.TryParse(fields[0],out ms)||!Int32.TryParse(fields[1],out total))throw new FormatException();
                data=fields[2];
            }
            object decoded=standing&&ms==0?null:await Task.Run(()=>SpinePeek.DecodeSegment(data));
            if(number!=waiting||released||figure==null)return;
            if(standing)figure.StoreStanding(pendingClip,pendingOffset,ms,total,decoded);
            else figure.StoreSegment(pendingClip,pendingOffset,decoded);
        }catch(Exception ex){
            Debug.WriteLine(ex);if(number==waiting)cooldown=clock.ElapsedMilliseconds+5000;
        }finally{if(number==waiting)waiting=0;}
    }
    void Stats(long now,bool hit,bool ready,double render){
        draws++;if(hit)hits++;if(ready)live++;millis+=render;
        long ms=now-measuredFrom;
        if(ms<1000)return;
        rateText=Math.Round(draws*1000.0/ms).ToString("0");
        avgTime=(float)(millis/draws);
        if(Report!=null&&monitor)Report(String.Format("{0} FPS · {1:0.0} ms/帧 · 画面缓存 {2}% · {3:0.0} MB",
            rateText,avgTime,hits*100/draws,(cache.Count*tokenSize.Width*tokenSize.Height*4L+figure.CurveBytes)/1048576.0)
            +(figure.Local?" · 原曲线 "+(live*100/draws)+"%":""));
        ResetMetrics();
    }
    Bitmap AddMeter(Bitmap original){
        if(overlay==null)overlay=new Bitmap(original.Width,original.Height,PixelFormat.Format32bppPArgb);
        using(var g=Graphics.FromImage(overlay)){
            g.Clear(Color.Transparent);g.DrawImageUnscaled(original,0,0);
            int w=original.Width,h=original.Height;
            float p=Math.Max(8,Math.Min(15,w*.145f));
            using(var font=new Font("Segoe UI",p,FontStyle.Bold,GraphicsUnit.Pixel))
            using(var fill=new SolidBrush(Color.FromArgb(217,18,37,43)))
            using(var fmt=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center}){
                var rect=new RectangleF(0,tabEdge==Edge.Floor?0:h-1.65f*p,w,1.65f*p);
                g.FillRectangle(fill,rect);
                g.DrawString(rateText+" FPS",font,Brushes.White,rect,fmt);
            }
        }
        return overlay;
    }
    void DrawFigure(Point? dest){
        int w=tokenSize.Width,h=tokenSize.Height;
        if(figureFrame==null||figureFrame.Size!=tokenSize){
            if(figureFrame!=null)figureFrame.Dispose();
            figureFrame=new Bitmap(w,h,PixelFormat.Format32bppPArgb);
        }
        if(cachedSide!=tabEdge||cachedSize!=tokenSize){
            ClearPoses();cachedSide=tabEdge;cachedSize=tokenSize;
        }
        long now=clock.ElapsedMilliseconds;
        bool parked=phase==Phase.Folded,active=animateFigure&&parked;
        bool held=!tabEdge.HasValue;
        bool standing=held||tabEdge==Edge.Floor;
        int edgeIndex=FigureEdge(tabEdge);
        if(active&&!standing&&pointer.Inside)
            pointer.Tick(now,Bounds.Contains(Cursor.Position),clicking);
        int clip=!parked?0:clicking?2:pointer.Active?1:0;
        if(clip!=lastClip){
            // 保留待机的播放位置，互动后接着播放。过渡计时仍从切换这一刻开始。
            if(active&&figure.Local&&lastClip==0&&clip==1)idleElapsed+=now-poseAt;
            figure.StartMix();poseAt=now;lastClip=clip;lastPose=-1;
        }
        double elapsed=active?(figure.Local?now-poseAt+(clip==0?idleElapsed:0):now-arrivalAt)/1000.0:0;
        double entry=active?Math.Min(1,(now-arrivalAt)/390.0):1;
        float arrival=entry>=1?0:(float)(Math.Pow(1-entry,3)-.075*Math.Sin(Math.PI*entry));
        float over=parked?pointer.Amount(now,animateFigure):0;
        float mix=active&&figure.BlendTime>0?(float)Math.Min(1,(now-poseAt)/(double)figure.BlendTime):1;
        int step=figure.Step(clip,target,elapsed);
        int key=clip*1000000+step;
        bool steady=!standing&&active&&entry>=1&&mix>=1&&PeekHover.Settled(clip,over);
        if(steady&&lastPose==key&&!dest.HasValue&&(lastReady||!figure.Local))return;
        var watch=Stopwatch.StartNew();
        Bitmap display=null;
        bool hit=steady&&cache.TryGetValue(key,out display);
        bool baseStanding=standing&&clip==0;
        bool ready=!figure.Local||(baseStanding?figure.CanWalk:figure.HasCurve(clip,step));
        if(baseStanding)AskStanding(now,held);
        else if(active&&(!hit||step%12>=10))AskCurve(clip,step,now);
        if(hit){
            figure.SetCachedPose(clip,step,target);
        }else{
            using(var g=Graphics.FromImage(figureFrame)){
                g.Clear(Color.Transparent);
                figure.ReserveMeter=monitor&&active;
                if(standing){
                    lastStandingDraw=now;
                    bool walk=!held&&useMovePose&&!clicking;
                    double seconds=!animateFigure?0:clicking?(now-clickedAt)*.001:
                        walk?walkSeconds:Math.Max(0,(now-relaxStart)*.001);
                    int meter=figure.ReserveMeter?27:0;
                    figure.DrawStanding(g,new Rectangle(0,meter,w,Math.Max(1,h-meter)),seconds,standingAngle,
                        held?dragFlip:facingLeft,held,walk,dragScale,clip,step,target,over,mix);
                }else figure.RenderStep(g,new Rectangle(0,0,w,h),edgeIndex,clip,target,step,over,arrival,mix,active);
            }
            // 长动作超过预算时仅固定缓存每个循环的一段。避免环形逐出导致每轮全部重画。
            int quota=BitmapBudget/Math.Max(1,w*h*4);
            if(steady&&ready&&clip!=2&&cache.Count<quota&&step<(clip==0?quota*2/3:quota/3))
                cache[key]=(Bitmap)figureFrame.Clone();
            display=figureFrame;
        }
        if(monitor&&active)display=AddMeter(display);
        // 龙泡泡与小人共用新版的分层窗口。只在输出尺寸改变时重建 GDI 资源。
        if(tokenImage==null||tokenImage.Size!=tokenSize){
            if(tokenImage!=null)tokenImage.Dispose();
            tokenImage=new LayeredSurface(w,h);
        }
        tokenImage.Canvas.Clear(Color.Transparent);
        tokenImage.Canvas.DrawImageUnscaled(display,0,0);
        if(tokenImage.Present(Handle,dest??Location,255)){
            lastReady=ready||hit;lastPose=steady?key:-1;
            if(dest.HasValue)UpdateBounds();
            if(active)Stats(now,hit,ready||hit,watch.Elapsed.TotalMilliseconds);
        }
    }
}
