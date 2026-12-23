using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;

// 方向 0 左、1 顶、2 右、3 自由拖动、4 底。原图朝右，所有附属物和视线用同一局部坐标。
internal struct DragonPose {
    public int Side,Action;
    public double Time;
    public bool Flip;
    public float GazeX,GazeY,Reach,Tilt;
    public const int Move=0,Relax=1,Look=2,Nap=3,Spice=4;
    public static int Duration(int clip){return clip==Move?2400:clip==Look?2500:clip==Nap?4400:clip==Spice?2450:6000;}
    public static Size Bounds(int side,int size,int dpi){
        double k=size*dpi/(158.0*96);
        int w=side==0||side==2?190:side==1?326:292;
        int h=side==0||side==2?310:side==1?193:210;
        return new Size((int)Math.Ceiling(w*k),(int)Math.Ceiling(h*k));
    }
    public static float Scale(int side,int w,int h){
        if(side==0||side==2)return Math.Min(w/190f,h/310f);
        if(side==1)return Math.Min(w/326f,h/193f);
        return Math.Min(w/292f,h/210f);
    }
    public static float Smooth(float f){
        float t=Math.Max(0,Math.Min(1,f));return t*t*(3-2*t);
    }
    public static float Pulse(float t,float a,float b,float c,float d){
        return Smooth((t-a)/(b-a))*(1-Smooth((t-c)/(d-c)));
    }
    // 毫秒时钟在 120 Hz 下给出交替的 8 和 9 ms，取最近采样点防止一帧重复后跳帧。
    public int Tick {get{return (int)Math.Floor(Time*120+.5);}}
    public float Angle {
        get{return Side==1?59+GazeX*6:Side==0||Side==2?-12+GazeY*8:Side==3?Tilt:0;}
    }
    public PointF Origin(int w,int h,float k){
        float x=Side==0||Side==2? (14+Reach*12)*k : w*.5f;
        float y=Side==1?(17+Reach*11)*k:Side==4?h-71*k:Side==3?h*.5f:h*.5f+6*k;
        if(Flip)x=w-x;
        return new PointF(x,y);
    }
}

// 位置按时间解算。高刷下仍保持原来每 0.6 秒一步的节奏，不依赖消息次数。
internal sealed class DragonActor {
    long started,restUntil,idleSince,last;
    int direction=-1,steps,from,to,manual;
    bool inside;
    public DragonPose Pose;
    public void Reset(long now,int side){
        Pose=new DragonPose{Side=side,Flip=side==2||(side==4&&direction<0)};
        Switch(DragonPose.Relax,now);restUntil=now+850;last=idleSince=now;inside=false;
    }
    void Switch(int action,long now){Pose.Action=action;Pose.Time=0;started=now;}
    public void Play(long now,int action){
        Switch(action,now);restUntil=now+DragonPose.Duration(action)+750;idleSince=now;
    }
    public void Next(long now){Play(now,manual++%2==0?DragonPose.Nap:DragonPose.Spice);}
    public void Enter(long now,bool animate){
        if(!inside&&animate&&Pose.Action<2)Play(now,DragonPose.Look);
        inside=true;idleSince=now;
    }
    public void Leave(){inside=false;}
    public int Advance(long now,int center,Rectangle area,Rectangle window,float unit,Point cursor,bool pressed,bool animate){
        int side=Pose.Side;
        float k=DragonPose.Scale(side,window.Width,window.Height);
        PointF pivot=Pose.Origin(window.Width,window.Height,k);
        double angle=Pose.Angle*Math.PI/180;
        float ca=(float)Math.Cos(angle),sa=(float)Math.Sin(angle);
        float dx=(cursor.X-window.X-pivot.X)/k*(Pose.Flip?-1:1),dy=(cursor.Y-window.Y-pivot.Y)/k;
        // 消除停靠旋转后再跟踪，顶部、右侧的视线仍落在屏幕中的实际指针上。
        float x=dx*ca+dy*sa-46,y=dy*ca-dx*sa-6;
        float distance=(float)Math.Sqrt(x*x+y*y),len=Math.Max(45,distance);
        float ease=1-(float)Math.Exp(-23*Math.Min(.1,Math.Max(0,now-last)*.001));
        last=now;
        bool near=pressed||distance<204||Math.Abs(dx)<126&&Math.Abs(dy)<105;
        // 视线始终指向鼠标。距离只控制探出的幅度和底边的走停。
        Pose.GazeX+=(x/len-Pose.GazeX)*ease;
        Pose.GazeY+=(y/len-Pose.GazeY)*ease;
        Pose.Reach+=(1-DragonPose.Smooth((distance-45)/205)-Pose.Reach)*ease;
        if(!window.Contains(cursor))inside=false;
        if(Pose.Action!=DragonPose.Relax && now-started>=DragonPose.Duration(Pose.Action)){
            if(Pose.Action==DragonPose.Move)center=to;
            else idleSince=now;
            Switch(DragonPose.Relax,now);restUntil=now+1550;
        }
        if(near||!animate){
            if(Pose.Action==DragonPose.Move)Switch(DragonPose.Relax,now);
            restUntil=now+850;idleSince=now;
        }
        if(animate&&Pose.Action==DragonPose.Relax&&now-idleSince>=14500)Play(now,DragonPose.Nap);
        if(side==4 && animate && !near && Pose.Action==DragonPose.Relax && now>=restUntil){
            int l=area.Left+(window.Width+1)/2,r=area.Right-(window.Width+1)/2;
            if(r-l>90*unit){
                if(steps%5==4)direction=-direction;
                int distancePx=(int)Math.Round(128*unit);
                if(direction<0 && center-l<Math.Min(distancePx,(r-l)/2))direction=1;
                else if(direction>0 && r-center<Math.Min(distancePx,(r-l)/2))direction=-1;
                from=center;to=Math.Min(r,Math.Max(l,center+direction*distancePx));
                steps++;
                if(Pose.Flip!=(direction<0))Pose.GazeX=-Pose.GazeX;
                Pose.Flip=direction<0;Switch(DragonPose.Move,now);
            }
        }
        long elapsed=now-started;
        Pose.Time=!animate&&Pose.Action==DragonPose.Relax?0:elapsed*.001;
        if(Pose.Action!=DragonPose.Move)return center;
        int step=(int)(elapsed/600);
        return from+(int)Math.Round((to-from)*(step+DragonPose.Smooth(elapsed%600/600f))*.25);
    }
}

internal sealed partial class SpinePeek {
    public static SpinePeek OpenDragon(){
        using(var resource=Program.Resource("dragon.motion"))
        using(var stream=new GZipStream(resource,CompressionMode.Decompress))
        using(var reader=new BinaryReader(stream))return new SpinePeek(reader);
    }
    SpinePeek(BinaryReader reader){
        Style="dragon";
        if(reader.ReadUInt16()!=0x4443)throw Broken();
        texW=reader.ReadUInt16();texH=reader.ReadUInt16();
        if(texW!=960||texH!=768)throw Broken();
        texture=reader.ReadBytes(texW*texH*4);
        int budget=12*1024*1024;
        int[] counts={288,720,300};
        for(int i=0;i<3;i++){
            int count=reader.ReadUInt16();
            if(count!=counts[i])throw Broken();
            custom[i]=new Part[count][];
            for(int j=0;j<count;j++)custom[i][j]=ReadLocalFrame(reader,true,ref budget);
        }
        if(!(reader.ReadSingle()>0 && reader.ReadSingle()<0 && reader.ReadSingle()>0))throw Broken();
    }
    static float Wave(float seconds,float period){return (float)Math.Sin(2*Math.PI*seconds/period);}
    static float Window(float t,float a,float b,float c,float d){return DragonPose.Pulse(t,a,b,c,d);}
    // 每帧只移动工作顶点，缓存原始网格不随视线累积偏移。角度围绕身体中心计算。
    public void PaintDragon(Graphics output,Rectangle box,DragonPose pose){
        int side=pose.Side,clip=pose.Action;
        float t=(float)pose.Time;
        int source=clip<3?clip:1;
        Part[][] bank=custom[source];
        int n=source==1?pose.Tick%bank.Length:Math.Min(bank.Length-1,pose.Tick);
        var frame=bank[n];
        float nap=clip==3?Window(t,0,.72f,3.65f,4.4f):0;
        float inhale=clip==4?Window(t,.12f,.7f,.88f,1.06f):0;
        float puff=clip==4?Window(t,.86f,1.08f,1.29f,1.82f):0;
        float lift=clip==4?Window(t,.65f,.99f,1.06f,1.48f)*18:0;
        float doze=nap*Wave(t,1.46f);
        float angle=pose.Angle,lean=11*nap+doze*1.6f-14*inhale+8*puff;
        float ca=(float)Math.Cos(angle*Math.PI/180),sa=(float)Math.Sin(angle*Math.PI/180);
        float co=(float)Math.Cos((angle+lean)*Math.PI/180),si=(float)Math.Sin((angle+lean)*Math.PI/180);
        int samples=DragonPose.Scale(side,box.Width,box.Height)>1.08f?1:2;
        Resize(box.Width*samples,box.Height*samples);
        float k=DragonPose.Scale(side,width,height),sign=pose.Flip?-1:1;
        PointF origin=pose.Origin(width,height,k);
        float run=side==3||side==4?-19*nap-31*puff:-6*nap-8*puff;
        float bounce=-lift-7*inhale-7*puff-2*nap;
        float ox=origin.X+(ca*run-sa*bounce)*sign*k,oy=origin.Y+(sa*run+ca*bounce)*k;
        // 原 Interact 会直立抬手。贴边时让两只眼睛始终留在可视区，保持缩放不变。
        if(clip==2 && side<=2)foreach(var p in frame)if(p.slot==12){
            float min=float.MaxValue;
            foreach(var point in p.vertices){
                float x=point.x,y=362-point.y;
                min=Math.Min(min,side==1?x*si+y*co:x*co-y*si);
            }
            if(side==1)oy=Math.Max(oy,k*(9-min));
            else if(side==0)ox=Math.Max(ox,k*(9-min));
            else ox=Math.Min(ox,width-k*(9-min));
        }
        float sx=1+.042f*nap+.043f*puff-.035f*inhale;
        float sy=1-.105f*nap+.025f*doze-.075f*puff+.03f*inhale;
        float shut=Math.Max(nap,Math.Max(inhale*.85f,puff));
        float blink=clip==1?Window(t%4.37f,2.55f,2.62f,2.66f,2.75f):0;
        float eyeX=pose.GazeX*4.35f*(1-shut),eyeY=pose.GazeY*5.2f*(1-shut);
        Array.Clear(pixels,0,pixels.Length);
        foreach(Part part in frame){
            int id=part.slot;
            bool eye=id==11||id==12,brow=id==17||id==18,mouth=id==9||id==10;
            if(eye&&shut>.74f||mouth&&puff>.26f)continue;
            float cy=0;
            if(eye) {
                for(int j=0;j<part.vertices.Length;j++)cy+=362-part.vertices[j].y;
                cy/=part.vertices.Length;
            }
            for(int j=0;j<part.vertices.Length;j++){
                var v=part.vertices[j];
                float x=v.x,y=362-v.y;
                if(eye){x+=eyeX;y=cy+(y-cy)*(1-.93f*Math.Max(shut,blink))+eyeY;}
                if(brow){x+=eyeX*.58f;y+=eyeY*.42f+3*shut;}
                if(mouth){x+=eyeX*.22f;y+=eyeY*.33f;}
                if(id==7){float f=Math.Max(0,(-x-42)/50);y+=f*(6*doze+13*inhale-16*puff);}
                if(id==13||id==3){x+=nap*25+inhale*7;y-=nap*21+puff*18;}
                if(id==5||id==16)x+=(-inhale*4+puff*7)*Math.Max(0,(-y-26)/40);
                x*=sx;y*=sy;
                v.x=ox+sign*k*(x*co-y*si);v.y=oy+k*(x*si+y*co);
                tmp[j]=v;
            }
            ushort[] tri=part.triangles;
            for(int j=0;j<tri.Length;j+=3)Triangle(tmp[tri[j]],tmp[tri[j+1]],tmp[tri[j+2]],null,part);
        }
        var bits=surface.LockBits(new Rectangle(0,0,width,height),ImageLockMode.WriteOnly,PixelFormat.Format32bppPArgb);
        try{Marshal.Copy(pixels,0,bits.Scan0,pixels.Length);}finally{surface.UnlockBits(bits);}
        if(clip==3||clip==4)using(var g=Graphics.FromImage(surface)){
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.TranslateTransform(ox,oy);g.ScaleTransform(sign*k,k);g.RotateTransform(angle);
            if(clip==3)Pillow(g,t,nap,doze);
            var saved=g.Save();g.RotateTransform(lean);g.ScaleTransform(sx,sy);
            Face(g,shut,puff,nap,inhale);
            if(clip==4)Flame(g,t,puff);
            g.Restore(saved);
            if(clip==3) {
                // 睡眠符号朝屏幕正向，右侧不反写，顶部改为沿脸颊向外飘。
                g.ResetTransform();g.TranslateTransform(ox,oy);g.ScaleTransform(k,k);
                Dream(g,t,nap,side==1,sign);
            }
        }
        if(samples==1)output.DrawImageUnscaled(surface,box.Location);
        else{
            output.PixelOffsetMode=PixelOffsetMode.Half;
            output.InterpolationMode=InterpolationMode.Bilinear;
            output.DrawImage(surface,box);
        }
    }
}
