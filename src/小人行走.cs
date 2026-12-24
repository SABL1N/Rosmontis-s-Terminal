using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

internal sealed partial class DesktopDock {
    long dragTime,floorTime,lastStandingDraw;
    double floorX,walkSeconds,relaxStart;
    float initialAngle,standingAngle,initialScale,dragScale;
    Point dragOrigin;
    bool facingLeft,dragFlip,useMovePose;
    Point? floorDropPoint;

    void UpdateFloorHover(long now,int half,int height){
        if(!animateFigure||pressed||clicking||!Visible)return;
        Point p=Cursor.Position;
        // 放下角色时允许直接起步。鼠标再次移动或人物走开后即可互动。
        if(floorDropPoint==p&&Bounds.Contains(p))return;
        floorDropPoint=null;
        bool near=Math.Abs(p.X-center)<=half+Px(3)&&p.Y>=Bottom-height-Px(3)&&p.Y<Bottom;
        if(pointer.Inside){
            // 抬手和发丝摆动会让光标下短暂出现透明像素，离开人物范围才结束互动。
            pointer.Tick(now,near,false);
        }else if(near&&WindowFromPoint(p)==Handle){
            // 内置角色抬手后稍作停留。到时只结束动作，离开范围后才允许再次触发。
            pointer.Move(true,now,true,figure.Local?figure.HoverMs:PeekHover.FloorHoverMs);
        }
    }
    static int StandingExtent(int unit){return Math.Min(1536,(int)Math.Ceiling(unit*2.42));}
    void BeginFigureDrag(bool fromTab){
        dragTime=clock.ElapsedMilliseconds;
        lastStandingDraw=-100;
        relaxStart=fromTab ? (figure.Local && lastClip==0 ? poseAt-idleElapsed : arrivalAt) : dragTime;
        initialAngle=initialScale=0;dragFlip=false;dragOrigin=Point.Empty;
        if(!fromTab)return;
        var pivot=figure.LastPivot(out initialAngle,out initialScale,out dragFlip);
        dragOrigin=new Point(Left+pivot.X-down.X,Top+pivot.Y-down.Y);
    }

    // 底边跟随工作区，保留亚像素位置，避免帧率改变步速。
    void PositionStanding(Point pt,Rectangle area,int dpi,bool held){
        long now=clock.ElapsedMilliseconds;
        int unit=Math.Max(1,(int)Math.Round(figureWidth*dpi/96.0));
        int extent=StandingExtent(unit);
        int normalSize=Math.Min(extent,Math.Min(area.Width,area.Height));
        if(held && now-dragTime<240 && initialScale>0)
            extent=Math.Min(1536,Math.Max(extent,figure.RotationSize(initialScale)));
        int meter=!held&&animateFigure&&monitor?27:0;
        Size size=new Size(Math.Min(area.Width,extent),Math.Min(area.Height,extent+meter));
        if(!held)size=figure.FloorSize(normalSize,area.Size,meter);
        Edge? side=held?(Edge?)null:Edge.Floor;
        bool reset=resetMotion||tabEdge!=side||size!=tokenSize||figureFrame==null;
        tokenSize=size;tabEdge=side;resetMotion=false;
        int x,y;
        if(held){
            double t=Math.Min(1,(now-dragTime)/240.0);
            double rest=1-t*t*(3-2*t);
            standingAngle=(float)(initialAngle*rest);
            // 从原窗口中心过渡到鼠标。拖至任务栏时脚底跟随工作区边界。
            float normalScale=figure.StandingScale(normalSize,normalSize);
            dragScale=initialScale>0?normalScale+(initialScale-normalScale)*(float)rest:normalScale;
            var margin=figure.DragMargin(normalSize);
            int ax=Limit(pt.X,area.Left+margin.Width,area.Right-margin.Width);
            int ay=Limit(pt.Y,area.Top+margin.Height,area.Bottom-margin.Height);
            x=ax-size.Width/2+(int)Math.Round((pt.X+dragOrigin.X-ax)*rest);
            y=ay-size.Height/2+(int)Math.Round((pt.Y+dragOrigin.Y-ay)*rest);
            // 鼠标消息可能远高于屏幕刷新率，只需平移已绘制的窗口。
            if(!reset && now-lastStandingDraw<Math.Max(1,1000/target)){
                if(Left!=x||Top!=y)SetWindowPos(Handle,IntPtr.Zero,x,y,0,0,NoActivate|NoSize|NoZOrder);
                return;
            }
        }else{
            standingAngle=0;
            int half=figure.FloorHalfWidth;
            int left=area.Left+half,right=area.Right-half;
            if(reset){
                floorX=center;floorTime=now;relaxStart=now;
                facingLeft=center>area.Left+area.Width/2;
                pointer.Reset();
                floorDropPoint=Cursor.Position;
            }
            double dt=Math.Max(0,Math.Min(80,now-floorTime))*.001;
            floorTime=now;
            if(!reset)UpdateFloorHover(now,half,size.Height-meter);
            useMovePose=animateFigure&&figure.CanWalk&&right>left;
            bool interacting=pointer.Active||(!figure.Local&&pointer.Amount(now,true)>0);
            if(useMovePose&&!pressed&&!clicking&&!interacting){
                walkSeconds+=dt;
                floorX+=(facingLeft?-1:1)*dt*figure.WalkSpeed();
            }
            if(floorX<=left){floorX=left;facingLeft=false;}
            if(floorX>=right){floorX=right;facingLeft=true;}
            center=(int)Math.Round(floorX);
            x=center-size.Width/2;y=area.Bottom-size.Height;
        }
        DrawFigure(new Point(x,y));
    }

    void AskStanding(long now,bool held){
        if(!figure.Local||!animateFigure||Send==null||now<cooldown)return;
        if(waiting!=0&&now-pendingSince<12000)return;
        int index,offset;
        if(!figure.NextStanding(held,out index,out offset))return;
        waiting=++serial;pendingSince=now;pendingClip=index;pendingOffset=offset;
        Send(new {cmd="rigSolve",version=version,id=figure.Style,index=index,number=waiting,
            offset=offset,total=0,amount=12});
    }
}

internal sealed partial class SpinePeek {
    // 附加循环按需从本地骨骼取得，整段就绪后才播放。旧格式的模型库无需重写。
    sealed class LoopTrack {
        public int ms,filled,bytes;
        public Part[][] frames;
        public bool Ready {get{return frames!=null&&frames.Length==filled&&ms>0;}}
        public Part[] Sample(double seconds){
            return Between(frames,seconds*1000/ms*filled,true);
        }
    }
    readonly LoopTrack move=new LoopTrack(),relax=new LoopTrack();
    public bool CanWalk {get{return move.Ready;}}
    bool NeedRelax {get{return !String.Equals(Profile.actions[0],"Relax",StringComparison.OrdinalIgnoreCase)
        || !Profile.loop[0] || (Profile.starts!=null&&Profile.starts[0]!=0)
        || (Profile.ends!=null&&Profile.ends[0]!=0);}}
    public bool NextStanding(bool held,out int index,out int offset){
        bool needRest=NeedRelax&&!relax.Ready&&relax.ms>=0;
        if(needRest&&held){index=4;offset=relax.filled;return true;}
        if(!move.Ready&&move.ms>=0){index=3;offset=move.filled;return true;}
        index=4;offset=relax.filled;return needRest;
    }

    public void StoreStanding(int index,int offset,int ms,int total,object data){
        var track=index==3?move:relax;
        if(offset!=track.filled)return;
        if(ms==0){track.ms=-1;return;}
        var part=(Chunk)data;
        if(total<2||total>120||ms<1||ms>180000||offset+part.frames.Length>total)throw Broken();
        if(offset==0){track.ms=ms;track.frames=new Part[total][];}
        if(track.ms!=ms||track.frames.Length!=total)throw Broken();
        track.bytes+=part.size;
        if(track.bytes>CurveBudget/2){
            track.frames=null;track.ms=-1;return;
        }
        part.frames.CopyTo(track.frames,offset);track.filled+=part.frames.Length;
        if(track.Ready)standingBounds=RectangleF.Empty;
    }

    RectangleF standingBounds;
    float floorScale,actionRadius,actionHeight;
    public int FloorHalfWidth {get;private set;}

    // 人物大小和脚底基准由待机、行走决定。悬停和点击只扩展透明窗口。
    public Size FloorSize(int normal,Size area,int meter){
        StandingBounds();
        int maxW=Math.Min(2048,area.Width),maxH=Math.Max(1,Math.Min(2048,area.Height-meter));
        float pad=Math.Max(3,normal*.025f);
        floorScale=Math.Min(StandingScale(normal,normal),Math.Min(
            Math.Max(1,maxW/2-pad)/actionRadius,Math.Max(1,maxH-2*pad)/actionHeight));
        FloorHalfWidth=Math.Min(maxW/2,(int)Math.Ceiling(actionRadius*floorScale+pad));
        int w=Math.Min(maxW,Math.Max(normal,2*FloorHalfWidth));
        int h=Math.Min(maxH,Math.Max(normal,(int)Math.Ceiling(actionHeight*floorScale+2*pad)));
        return new Size(w,h+meter);
    }
    RectangleF StandingBounds(){
        if(!standingBounds.IsEmpty)return standingBounds;
        var hull=Outline(Local?custom[0]:idle,new List<PointF>());
        if(relax.Ready)hull=Outline(relax.frames,hull);
        if(move.Ready)hull=Outline(move.frames,hull);
        if(hull.Count==0){hull.Add(new PointF(-100,-100));hull.Add(new PointF(100,100));}
        float l=hull[0].X,r=l,t=hull[0].Y,b=t;
        foreach(var p in hull){
            l=Math.Min(l,p.X);r=Math.Max(r,p.X);t=Math.Min(t,p.Y);b=Math.Max(b,p.Y);
        }
        standingBounds=RectangleF.FromLTRB(l,t,Math.Max(l+1,r),Math.Max(t+1,b));
        var all=Local?Outline(custom[2],Outline(custom[1],hull)):Outline(look,hull);
        float mid=standingBounds.Left+standingBounds.Width*.5f;
        actionRadius=standingBounds.Width*.5f;
        foreach(var point in all){
            actionRadius=Math.Max(actionRadius,Math.Abs(point.X-mid));
            t=Math.Min(t,point.Y);b=Math.Max(b,point.Y);
        }
        actionHeight=Math.Max(1,b-t);
        return standingBounds;
    }
    // 记录上次实际绘制的变换，贴边探头和自定义角度均能从原位置转到直立。
    float meshX,meshY,meshK,meshAngle;
    Rectangle meshBox;
    bool meshMirror;
    public Point LastPivot(out float angle,out float scale,out bool mirror){
        angle=meshAngle;mirror=meshMirror;
        scale=meshK*meshBox.Width/Math.Max(1,width);
        var b=StandingBounds();
        float cx=b.Left+b.Width*.5f,cy=b.Top+b.Height*.5f;
        double rad=meshAngle*Math.PI/180;
        double x=meshX+meshK*(cx*Math.Cos(rad)-cy*Math.Sin(rad));
        double y=meshY+meshK*(cx*Math.Sin(rad)+cy*Math.Cos(rad));
        if(mirror)x=width-x;
        return new Point(meshBox.X+(int)Math.Round(x*meshBox.Width/Math.Max(1,width)),
                         meshBox.Y+(int)Math.Round(y*meshBox.Height/Math.Max(1,height)));
    }
    public int RotationSize(float scale){
        var b=StandingBounds();
        return (int)Math.Min(1536,Math.Ceiling(scale*Math.Sqrt(b.Width*b.Width+b.Height*b.Height))+4);
    }
    public Size DragMargin(int size){
        var b=StandingBounds();
        float k=StandingScale(size,size)*.5f;
        return new Size((int)Math.Ceiling(b.Width*k),(int)Math.Ceiling(b.Height*k));
    }
    public float StandingScale(int w,int h){
        var bounds=StandingBounds();
        return Math.Min(w,h)*.695f/Math.Max(bounds.Width,bounds.Height);
    }
    public double WalkSpeed(){
        // 内置 Move 的支撑脚每秒后移约 68 个骨骼单位。
        return floorScale*(Local?StandingBounds().Height*.32*Profile.speed/100:68);
    }
    public void DrawStanding(Graphics g,Rectangle box,double seconds,float angle,bool mirror,
                             bool held,bool walk,float dragScale,int clip,int step,int hz,float over,float mix){
        double time=seconds*(Local?Profile.speed*.01:1);
        Part[] frame;
        if(Local&&clip!=0)frame=FindLive(clip,step)??SampleBase(clip,(double)step/hz);
        else if(walk)frame=move.Sample(time);
        else if(relax.Ready)frame=relax.Sample(time);
        else frame=Local?SampleBase(0,seconds):Pose((float)(seconds%4),0);
        if(!Local&&over>0)frame=Pose(step/(float)hz,over,frame);
        if(Local){
            if(transition!=null&&mix<1)frame=BlendPose(transition,frame,Smooth(mix));
            else transition=null;
            lastDisplayed=frame;
        }
        var b=StandingBounds();
        int samples=Math.Max(box.Width,box.Height)>480?1:2;
        Resize(box.Width*samples,box.Height*samples);
        Array.Clear(pixels,0,pixels.Length);
        float k=held&&dragScale>0?dragScale*samples:
            !held&&floorScale>0?floorScale*samples:StandingScale(width,height);
        float cx=b.Left+b.Width*.5f,cy=b.Top+b.Height*.5f;
        double rad=angle*Math.PI/180;
        float co=(float)Math.Cos(rad)*k,si=(float)Math.Sin(rad)*k;
        float ox=width*.5f-cx*co+cy*si;
        float oy=(held?height*.5f:height-b.Height*.5f*k)-cx*si-cy*co;
        if(!held){
            oy-=samples;
        }
        if(!held&&(clip!=0||over>0||transition!=null)){
            // 动作的下沿偶尔低于站姿，避免长衣摆或道具穿出工作区。
            float bottom=b.Bottom;
            foreach(var part in frame){
                if((part.flags&1)!=0||part.opacity==0)continue;
                foreach(var v in part.vertices)bottom=Math.Max(bottom,300-v.y);
            }
            oy-=(bottom-b.Bottom)*k;
        }
        Mesh(frame,ox,oy,angle,k,mirror,true);
        Blit(g,box);
    }
}
