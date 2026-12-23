using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using Edge = DesktopDock.Edge;

// 所有形状与运动均用 96 DPI 的逻辑像素。窗口定位和点击范围由 DesktopDock 单独处理。
internal sealed class DangoMotion
{
    static float Clamp(float n,float min,float max) { return Math.Max(min,Math.Min(n,max)); }
    static float Smooth(float t) { t=Clamp(t,0,1);return t*t*(3-2*t); }
    static float Mix(float a,float b,float t) { return a+(b-a)*t; }
    static int SideOf(Edge? e) { return e==Edge.Left?1:e==Edge.Right?-1:0; }
    const int Flight=630;
    const float FloorFocus=90, FloorFade=105, FloorRange=FloorFocus+FloorFade;
    int direction=-1,steps;
    long nextHop,hop=-Flight,blink=-2000,split=-1000,last,settleUntil;
    float takeoff,stride,side,top,floor,gazeX,gazeY,reach,angle,velocity,drop,speed;
    bool near, floorCursorFar;
    PointF pointer,grip;
    Edge? pose;
    GraphicsPath shape;
    float shapeSide,shapeTop,shapeFloor;

    // 视线、呼吸和移动只改变变换矩阵。轮廓不变时直接沿用上一帧的贝塞尔路径。
    GraphicsPath Shape(float flat)
    {
        if (shape!=null && shapeSide==side && shapeTop==top && shapeFloor==flat) return shape;
        ReleaseShape();
        shape=DangoArt.Body(side,top,flat);
        shapeSide=side;
        shapeTop=top;
        shapeFloor=flat;
        return shape;
    }
    public void ReleaseShape()
    {
        if (shape!=null) {shape.Dispose();shape=null;}
    }

    public void Reset(long now,Edge? edge,PointF mouse,bool fromGrip,PointF offset)
    {
        last=now;
        split=fromGrip?now:-1000;
        grip=offset;
        pointer=mouse;
        pose=edge;
        side=SideOf(edge);
        top=edge==Edge.Top?1:0;
        floor=edge==Edge.Floor?1:0;
        angle=velocity=drop=speed=gazeX=gazeY=reach=0;
        if (!edge.HasValue) speed=-245;
        near=floorCursorFar=false;
        blink=-2000;
        hop=-Flight;
        stride=0;
        nextHop=now+850;
        settleUntil=now+450;
    }
    public bool Walking(long now) { return now-hop<Flight; }

    // 跳跃与眨眼优先，追踪视线次之。静止时只检查指针，呼吸的重绘另行限速。
    public int FrameDelay(long now,int frameInterval)
    {
        if (Walking(now) || now-blink<110) return frameInterval;
        return now<=settleUntil?20:48;
    }

    // 从横条远端起拖时，先把小画布放在原横条处，避免两段线在画布外被裁掉。
    public PointF GripShift(long now)
    {
        if (now-split>=105) return PointF.Empty;
        float rest=1-Smooth((now-split)/105f);
        return new PointF(grip.X*rest,grip.Y*rest);
    }

    // 走动只修改底边上的位置。移近时立即停止水平运动，已起跳的身体自然落地。
    public int Walk(long now,int center,int left,int right,float unit,Point p,int bottom,bool pressed)
    {
        double dx=(p.X-center)/unit,dy=(p.Y-bottom)/unit+20;
        if (pressed || dx*dx+dy*dy<89*89) {
            nextHop=now+800;
            stride=0;
        } else if (now>=nextHop && right-left>165*unit) {
            if (center<left+86*unit) direction=1;
            else if (center>right-86*unit) direction=-1;
            else if (steps%5==4) direction=-direction;
            takeoff=center;
            stride=direction*(steps%2==0?42:33)*unit;
            steps++;
            hop=now;
            nextHop=now+(steps%3==1?880:2450);
            settleUntil=now+Flight+300;
        }
        if (stride==0) return center;
        float progress=Smooth(((now-hop)/(float)Flight-.16f)/.62f);
        if (progress==1) {
            int end=(int)Math.Round(takeoff+stride);
            stride=0;
            return end;
        }
        return (int)Math.Round(takeoff+stride*progress);
    }

    // 指针的屏幕坐标决定拖动速度。视线则通过相对身体的偏移量决定。
    public bool Step(long now,Edge? edge,bool held,PointF mouse,PointF relative,float aspect)
    {
        long elapsed=now-last;
        // 贴边拖动只需要移动窗口。落地后远处的指针也不会改变视线。
        // 仍然更新指针基准，避免刚脱离边缘时误判为一次大幅甩动。
        bool distant=!held && edge==Edge.Floor &&
            relative.X*relative.X+relative.Y*relative.Y>=FloorRange*FloorRange;
        if (distant || (held && edge.HasValue)) pointer=mouse;
        if (pose!=edge || distant!=floorCursorFar || mouse!=pointer) settleUntil=now+430;
        floorCursorFar=distant;
        if (now>settleUntil && (held || elapsed<210) && !Walking(now)) return false;
        if (elapsed<12 && edge==pose) return false;
        float dt=Clamp(elapsed/1000f,.001f,.05f);
        last=now;
        if (held && !edge.HasValue) {
            velocity=Clamp(velocity+(mouse.X-pointer.X)*.25f,-19,19);
            speed=pose.HasValue?-245:Clamp(speed-(mouse.Y-pointer.Y)*3.4f,-245,126);
        }
        pose=edge;
        pointer=mouse;
        float dx=relative.X,dy=relative.Y;
        float distance=(float)Math.Sqrt(dx*dx+dy*dy);
        bool ground=edge==Edge.Floor;
        if (!held && distance<61 && !near) {
            near=true;
            if (now-blink>1800) { blink=now;settleUntil=now+250; }
        } else if (distance>98) near=false;
        float attention=ground?1-Smooth((distance-FloorFocus)/FloorFade):1;
        if (!ground) dy*=Mix(1,Clamp(aspect,1,2.2f),Smooth((distance-70)/230));
        float norm=attention/Math.Max(25,(float)Math.Sqrt(dx*dx+dy*dy));
        float lookX=held?0:stride!=0?direction*2.7f:dx*norm*4.6f;
        float lookY=held?(edge.HasValue?0:-1):stride!=0?-.5f:dy*norm*3.5f;
        float ease=1-(float)Math.Exp(-23*dt);
        gazeX=Mix(gazeX,lookX,ease);
        gazeY=Mix(gazeY,lookY,ease);
        reach=Mix(reach,held?0:1-Smooth((distance-21)/111),ease);
        side=Mix(side,SideOf(edge),ease);
        top=Mix(top,edge==Edge.Top?1:0,ease);
        floor=Mix(floor,ground?1:0,ease);
        float goal=held && !edge.HasValue?-7.5f:0;
        while (dt>0) {
            float h=Math.Min(dt,1f/180);
            velocity+=(-441*angle-22*velocity)*h;
            angle+=velocity*h;
            speed+=(576*(goal-drop)-27*speed)*h;
            drop+=speed*h;
            dt-=h;
        }
        return true;
    }

    public void Paint(Graphics g,long now,bool held,Color body,Color line,Color eyes)
    {
        float t=(now-hop)/(float)Flight;
        float flight=Clamp((t-.16f)/.62f,0,1);
        float lift=4*flight*(1-flight)*(steps%2==1?9:6);
        float flat=floor*(1-Smooth(lift/5));
        float squash=t<1 ? .075f*(float)Math.Sin(Math.PI*Clamp(t<.16f?t/.16f:(t-.78f)/.22f,0,1)) : 0;
        float breath=held ? 0 : .016f*(1-(float)Math.Cos(now*Math.PI/2300));
        float tilt=(float)Math.Sin(Clamp(angle,-.48f,.48f));
        float tucked=Math.Abs(side)+top;
        float inset=6-3.2f*reach;
        float sx=1+reach*.042f+breath*Math.Abs(side)+squash*.55f;
        float sy=1+reach*.05f+breath*(1-Math.Abs(side))-squash;
        float x=-side*inset-tilt*(14-12*tucked)+gazeX*.34f*(1-Math.Abs(side));
        float y=Mix(-top*inset-reach*(1-top)*(3.2f-1.6f*Math.Abs(side))+Clamp(drop,-13,2),19.5f*(1-sy)-lift,floor);
        float ms=now-split;
        float follow=Smooth(ms/105);
        float draw=Smooth((ms-9)/101);
        float size=.56f+.44f*draw;
        if (draw>0) {
            GraphicsState before=g.Save();
            g.TranslateTransform(x,y);
            g.ScaleTransform(sx*size,sy*size);
            int alpha=(int)(draw*255);
            var path=Shape(flat);
            using (var fill=new SolidBrush(Color.FromArgb(alpha,body)))
            using (var rim=new Pen(Color.FromArgb(alpha,line),1)) {
                g.FillPath(fill,path);
                g.DrawPath(rim,path);
            }
            g.Restore(before);
        }
        float cx=(x+gazeX*(.9f-.32f*Math.Abs(side))+tilt*5)*follow;
        float cy=(y+gazeY-1.5f+1.5f*top+2.25f*flat)*follow;
        // 顶部横条先从中央分开，然后同步缩短、转正。
        float turn=Smooth((ms-42)/115);
        float gap=Mix(13.25f,6.2f-1.5f*tucked,Smooth((ms-20)/108));
        float half=Mix(13.25f,4.4f,Smooth(ms/75));
        if (now-blink<110) half*=1-.97f*(float)Math.Pow(Math.Sin(Math.PI*(now-blink)/110),2);
        float vx=half*(float)Math.Cos(turn*Math.PI/2),vy=half*(float)Math.Sin(turn*Math.PI/2);
        Color ink=Color.FromArgb((int)Mix(line.R,eyes.R,turn),(int)Mix(line.G,eyes.G,turn),(int)Mix(line.B,eyes.B,turn));
        using (var pen=new Pen(ink,Mix(4,2.25f,Smooth(ms/160)))) {
            pen.StartCap=pen.EndCap=LineCap.Round;
            g.DrawLine(pen,cx-gap-vx,cy-vy,cx-gap+vx,cy+vy);
            g.DrawLine(pen,cx+gap-vx,cy-vy,cx+gap+vx,cy+vy);
        }
    }
}
