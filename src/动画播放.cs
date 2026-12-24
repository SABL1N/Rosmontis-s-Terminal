using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;

// 鼠标仍在窗口内时，互动可以已经结束。结束后需真正离开窗口才能再次触发。
internal sealed class PeekHover {
    public bool Inside {get;private set;}
    public bool Active {get;private set;}
    const int TransitionMs=445;
    public const int FloorHoverMs=TransitionMs+600;
    long changed,until;
    float start;
    public void Reset(){
        Inside=Active=false;changed=until=0;start=0;
    }
    public float Amount(long now,bool animate){
        float end=Active?1:0;
        if(!animate)return end;
        double t=Math.Min(1,Math.Max(0,(now-changed)/(double)TransitionMs));
        return (float)(start+(end-start)*t*t*(3-2*t));
    }
    void Set(bool next,long now,bool animate){
        if(Active==next)return;
        start=Amount(now,animate);changed=now;Active=next;
    }
    public bool Move(bool inside,long now,bool animate,int durationMs){
        if(inside==Inside)return false;
        Inside=inside;
        until=inside&&animate&&durationMs>0?now+durationMs:0;
        Set(inside,now,animate);
        return true;
    }
    public void Tick(long now,bool inBounds,bool clicking){
        if(!Inside)return;
        if(!inBounds){Move(false,now,true,0);return;}
        if(!clicking&&until>0&&now>=until){
            until=0;Set(false,now,true);
        }
    }
    public static bool Settled(int clip,float amount){
        // 进入悬停的第一帧仍是待机姿势，退出时相反。两者均不可写入目标动作缓存。
        return (clip==0&&amount==0)||(clip==1&&amount==1);
    }
}

// 网格只在模型当前所属的 UI 线程插值。后台线程只返回新的、尚未显示的姿势。
internal sealed partial class SpinePeek {
    static float Smooth(float t){return t*t*(3-2*t);}
    static int Lerp(int a,int b,float t){return a+(int)Math.Round((b-a)*t);}
    // 插槽或贴图切换时保留附件本来的离散切换，不连接两个无关网格。
    static bool SamePart(Part a,Part b){
        if(a.slot!=0&&b.slot!=0&&a.slot!=b.slot)return false;
        if(a.vertices.Length!=b.vertices.Length||a.triangles.Length!=b.triangles.Length||
           (a.flags&1)!=(b.flags&1))return false;
        if((a.flags&1)!=0)return true;
        Vertex v=a.vertices[0],w=b.vertices[0];
        if(v.u!=w.u||v.v!=w.v)return false;
        if(a.vertices[1].u!=b.vertices[1].u||a.vertices[1].v!=b.vertices[1].v)return false;
        return true;
    }
    static Part[] BlendPose(Part[] a,Part[] b,float t){
        if(t<=.0001f||a==b)return a;
        if(t>=.9999f)return b;
        if(t>=.5f){var tmp=a;a=b;b=tmp;t=1-t;}
        var result=new Part[a.Length];
        for(int i=0;i<a.Length;i++){
            Part x=a[i],y=i<b.Length?b[i]:null;
            if(y==null||!SamePart(x,y)){
                y=null;
                for(int j=0;j<b.Length;j++)if(SamePart(x,b[j])){y=b[j];break;}
                if(y==null){result[i]=x;continue;}
            }
            var verts=new Vertex[x.vertices.Length];
            for(int j=0;j<verts.Length;j++){
                var p=x.vertices[j];var q=y.vertices[j];
                p.x+=(q.x-p.x)*t;p.y+=(q.y-p.y)*t;verts[j]=p;
            }
            result[i]=new Part{slot=x.slot,flags=x.flags,opacity=Lerp(x.opacity,y.opacity,t),
                red=Lerp(x.red,y.red,t),green=Lerp(x.green,y.green,t),blue=Lerp(x.blue,y.blue,t),
                triangles=x.triangles,mask=x.mask,vertices=verts};
        }
        return result;
    }
    static Part[] Between(Part[][] frames,double position,bool loop){
        int n=frames.Length;
        if(n<2)return frames[0];
        double p=loop?position%n:Math.Max(0,Math.Min(n-1,position));
        int left=(int)p;
        return BlendPose(frames[left],frames[(left+1)%n],(float)(p-left));
    }
    Part[] SampleBase(int index,double elapsed){
        var a=custom[index];
        bool loop=Loops(index);
        double p=durations[index]<=0?0:elapsed*Profile.speed/100/durations[index];
        if(!loop)p=Math.Min(1,p);
        // 旧模型若按循环烘焙，磁盘中的最后一个采样点位于动作终点之前。
        return Between(a,p*(modern&&!Profile.loop[index]?a.Length-1:a.Length),loop);
    }
    // 对于快速切换，保留上一帧已经混合的姿势，避免重新从静止位起步。
    Part[] lastDisplayed,transition;
    public void ResetMix(){lastDisplayed=transition=null;}
    public void StartMix(){transition=lastDisplayed;transitionSway=currentSway;}
    float transitionSway,currentSway;
    public int BlendTime {get{return Local?(Profile.blendMs??260):0;}}
    public int HoverMs {get{
        if(!Local)return 0;
        return durations[1]<=0?650:Math.Max(1,(int)Math.Round(durations[1]*100000.0/Profile.speed));
    }}
    bool Loops(int clip){return !Local||(clip==0&&Profile.loop[0]);}
    public int CountSteps(int clip,int hz){
        // 内置角色抬手前仍在混合四秒的待机帧，移入时要延续同一个时间位置。
        if(!Local)return hz*4;
        if(durations[clip]<=0)return Profile.sway==false?1:hz*2;
        return Math.Max(1,(int)Math.Round((double)durations[clip]*100*hz/Profile.speed))+
            (Loops(clip)?0:1);
    }
    public int Step(int clip,int hz,double elapsed){
        int count=CountSteps(clip,hz);
        long tick=(long)Math.Floor(elapsed*hz+.5);
        if(Loops(clip))return (int)(tick%count);
        return (int)Math.Min(count-1,tick);
    }
    sealed class Chunk {
        public int key,size;
        public Part[][] frames;
    }
    const int Block=12;
    // 动态分段缓存上限按每段网格的内存估算，和动画总长度无关。
    const int CurveBudget=24*1024*1024;
    readonly Dictionary<int,Chunk> solved=new Dictionary<int,Chunk>();
    readonly Queue<int> curveOrder=new Queue<int>();
    int curveBytes;
    public int CurveBytes {get{return curveBytes;}}
    public void ClearLive(){
        solved.Clear();curveOrder.Clear();curveBytes=0;ResetMix();
    }
    static int Key(int clip,int frame){return clip*1000000+frame;}
    Part[] FindLive(int clip,int step){
        Chunk c;
        int start=step/Block*Block;
        if(solved.TryGetValue(Key(clip,start),out c)&&step-start<c.frames.Length)return c.frames[step-start];
        return null;
    }
    public bool NextBlock(int clip,int step,int hz,out int offset,out int amount){
        int total=CountSteps(clip,hz);
        // 当前、下两段优先。循环结束前预取首段。
        for(int j=0;j<3;j++){
            int groups=(total+Block-1)/Block,index=step/Block+j;
            if(index>=groups&&!Loops(clip))break;
            int start=index%groups*Block;
            Chunk existing;
            int n=solved.TryGetValue(Key(clip,start),out existing)?existing.frames.Length:0;
            int wanted=Math.Min(Block,total-start);
            if(n<wanted){offset=start+n;amount=wanted-n;return true;}
        }
        offset=amount=0;return false;
    }
    public static object DecodeSegment(string payload){
        if(payload.Length>2400000)throw Broken();
        var bytes=Convert.FromBase64String(payload);
        using(var r=new BinaryReader(new MemoryStream(bytes))){
            int n=r.ReadUInt16(),budget=1700000;
            if(n<1||n>Block)throw Broken();
            var frames=new Part[n][];
            int size=0;
            for(int i=0;i<n;i++){
                frames[i]=ReadLocalFrame(r,true,ref budget);
                size+=frames[i].Length*144;
            }
            if(r.BaseStream.Position!=r.BaseStream.Length)throw Broken();
            return new Chunk{size=size+bytes.Length*2,frames=frames};
        }
    }
    public void StoreSegment(int clip,int offset,object data){
        var c=(Chunk)data;
        int start=offset/Block*Block,key=Key(clip,start);
        Chunk prev;
        if(solved.TryGetValue(key,out prev)){
            if(prev.frames.Length!=offset-start)return;
            int count=prev.frames.Length+c.frames.Length;
            if(count>Block)return;
            var a=new Part[count][];
            prev.frames.CopyTo(a,0);c.frames.CopyTo(a,prev.frames.Length);
            c.frames=a;c.size+=prev.size;curveBytes-=prev.size;
        }else{
            if(start!=offset)return;
            curveOrder.Enqueue(key);
        }
        c.key=key;solved[key]=c;curveBytes+=c.size;
        while(curveBytes>CurveBudget&&curveOrder.Count>1){
            int old=curveOrder.Dequeue();curveBytes-=solved[old].size;solved.Remove(old);
        }
    }
    public bool HasCurve(int index,int step){return FindLive(index,step)!=null;}
    public void SetCachedPose(int clip,int step,int hz){
        if(Local){
            lastDisplayed=FindLive(clip,step)??SampleBase(clip,(double)step/hz);
            currentSway=SwayAt(clip,hz,step);
        }
    }
    float SwayAt(int clip,int hz,int step){
        int count=CountSteps(clip,hz);
        // 每轮包含完整的呼吸周期，循环边界处保持连续。
        double period=2*Math.Max(1,(int)Math.Round(count/(hz*2.0)));
        return (float)Math.Sin(Math.PI*period*step/count);
    }
    public void RenderStep(Graphics g,Rectangle box,int edge,int clip,int hz,int step,
                            float over,float entry,float mix,bool animate){
        float seconds=animate?step/(float)hz:0;
        if(!Local){
            // 统计独占底部一行，不遮住脚尖。底边用已包含全套衣饰的正面姿势。
            if(ReserveMeter)box.Height=Math.Max(1,box.Height-27);
            if(edge==4)Portrait(g,box,animate?seconds:.35f,over);
            else PaintBuilt(g,box,edge==1,edge==0,animate?seconds:.35f,over,entry,true);
            return;
        }
        Part[] frame=FindLive(clip,step)??SampleBase(clip,seconds);
        if(transition!=null&&mix<1)frame=BlendPose(transition,frame,Smooth(mix));
        else transition=null;
        lastDisplayed=frame;
        float sway=animate?SwayAt(clip,hz,step):0;
        currentSway=transition!=null?transitionSway+(sway-transitionSway)*Smooth(mix):sway;
        DrawLocal(g,box,edge,frame,over,entry,currentSway,true);
    }
}
