using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Drawing;

// 本机模型库不依赖当前备忘录路径。包内名称只用于显示，磁盘名只接收随机 ID。
internal sealed class ModelProfile {
    public sealed class EdgeView {
        public int x {get;set;}
        public int y {get;set;}
        public int angle {get;set;}
        public int zoom {get;set;}
        public bool mirror {get;set;}
    }
    public string name {get;set;}
    public string skin {get;set;}
    public string version {get;set;}
    public string[] actions {get;set;}
    public EdgeView[] edges {get;set;}
    public bool trim {get;set;}
    public bool? whole {get;set;}
    public bool fixedScale {get;set;}
    public string edgeMode {get;set;}
    public EdgeView[] wholeEdges {get;set;}
    public int[] starts {get;set;}
    public int[] ends {get;set;}
    public int? blendMs {get;set;}
    public bool? sway {get;set;}
    public int speed {get;set;}
    public bool[] loop {get;set;}
    public string thumb {get;set;}
    public void Validate(){
        if(String.IsNullOrWhiteSpace(name)||name.Length>64||actions==null||actions.Length!=3||
           String.IsNullOrEmpty(actions[0])||String.IsNullOrEmpty(actions[1])||edges==null||edges.Length!=3||
           loop==null||loop.Length!=3||speed<25||speed>250||
           thumb==null||!thumb.StartsWith("data:image/png;base64,")||thumb.Length>135000)
            throw new InvalidDataException("角色配置不完整。");
        if(blendMs<0||blendMs>800||(starts!=null&&starts.Length!=3)||(ends!=null&&ends.Length!=3))
            throw new InvalidDataException("时间设置有误。");
        for(int i=0;i<3;i++){
            int from=starts==null?0:starts[i],to=ends==null?0:ends[i];
            if(from<0||to<0||from>180000||to>180000||(to>0&&to<=from))
                throw new InvalidDataException("动作起止时间有误。");
        }
        // v1.8 / v1.8.1 会自动保存 whole=true。升级先恢复原探头，保留两组微调参数。
        whole=edgeMode=="whole";
        edgeMode=whole==true?"whole":"peek";
        if(wholeEdges==null)wholeEdges=new[]{
            new EdgeView{angle=10,zoom=100},new EdgeView{angle=180,zoom=100},
            new EdgeView{angle=10,zoom=100,mirror=true}};
        if(wholeEdges.Length!=3)throw new InvalidDataException("全身参数不完整。");
        foreach(var e in wholeEdges)
            if(e==null||e.x< -100||e.x>100||e.y< -100||e.y>100||e.angle< -180||e.angle>180||e.zoom<40||e.zoom>100)
                throw new InvalidDataException("全身参数超出范围。");
        foreach(var e in edges)
            if(e==null||e.x< -140||e.x>140||e.y< -160||e.y>160||e.angle< -180||e.angle>180||e.zoom<40||e.zoom>180)
                throw new InvalidDataException("探头参数超出范围。");
    }
}
internal sealed class ModelShelf : IDisposable {
    readonly string Root;
    bool disposed;
    internal ModelShelf(string root){Root=root;}
    public ModelShelf():this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"需求备忘录","Models")){}
    readonly object gate=new object();
    string staging,current;
    const int Chunk=384*1024;
    public static bool Valid(string id){return id!=null&&Regex.IsMatch(id,@"\Am[0-9a-f]{32}\z");}
    string FileName(string id){
        if(!Valid(id))throw new InvalidDataException("角色编号无效。");
        return Path.Combine(Root,id+".memofigure");
    }
    Stream Input(string id){return File.Open(FileName(id),FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete);}
    public SpinePeek Load(string id,double[] alignment){
        using(var f=Input(id))return new SpinePeek(id,f,alignment);
    }
    public void Dispose(){lock(gate){disposed=true;Cancel();}}
    internal static ModelProfile Header(Stream input,out int source){
        var reader=new BinaryReader(input,Encoding.UTF8,true);
        int length=reader.ReadInt32();
        if(length<2||length>160000)throw new InvalidDataException("角色信息无法读取。");
        var p=new JavaScriptSerializer().Deserialize<ModelProfile>(Encoding.UTF8.GetString(reader.ReadBytes(length)));
        if(p==null)throw new InvalidDataException("未找到角色信息。");
        p.Validate();
        source=reader.ReadInt32();
        if(source<=0||source>34*1048576||input.Position+source>=input.Length||input.Length>96*1048576)
            throw new InvalidDataException("模型文件不完整。");
        return p;
    }
    void Cancel(){
        var path=staging;staging=current=null;
        if(path==null)return;
        try{File.Delete(path);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    public string Run(string op,string arg){
        lock(gate){
            if(disposed)throw new ObjectDisposedException("ModelShelf");
            Directory.CreateDirectory(Root);
            switch(op){
              case "modelList":{
                var items=new List<object>();
                foreach(string path in Directory.GetFiles(Root,"*.memofigure")){
                    string id=Path.GetFileNameWithoutExtension(path);
                    if(!Valid(id))continue;
                    try{
                        using(var f=Input(id)){
                            int n;var p=Header(f,out n);
                            items.Add(new{id=id,name=p.name,skin=p.skin,version=p.version,thumb=p.thumb});
                        }
                    }catch(Exception){items.Add(new{id=id,name="无法读取的角色",broken=true});}
                }
                return new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue}.Serialize(items);
              }
              case "modelRead":{
                string[] a=Program.SplitFields(arg);
                using(var f=Input(a[0])){
                    int n;
                    if(a.Length==1){
                        var p=Header(f,out n);
                        return new JavaScriptSerializer().Serialize(new{profile=p,length=n});
                    }
                    var reader=new BinaryReader(f);
                    int header=reader.ReadInt32();
                    if(header<2||header>160000||header+8>=f.Length)throw new InvalidDataException("角色信息无法读取。");
                    f.Position+=header;n=reader.ReadInt32();
                    if(n<=0||n>34*1048576||f.Position+n>=f.Length||f.Length>96*1048576)throw new InvalidDataException("模型文件不完整。");
                    int offset;
                    if(a.Length!=2||!Int32.TryParse(a[1],out offset)||offset<0||offset>=n)throw new InvalidDataException();
                    f.Position+=offset;
                    return Convert.ToBase64String(new BinaryReader(f).ReadBytes(Math.Min(Chunk,n-offset)));
                }
              }
              case "modelStart":{
                Cancel();
                var id=String.IsNullOrEmpty(arg)?"m"+Guid.NewGuid().ToString("N"):arg;
                if(!Valid(id)||(!String.IsNullOrEmpty(arg)&&!File.Exists(FileName(id))))throw new InvalidDataException("原角色已不存在，请另存为新角色。");
                staging=Path.Combine(Root,Guid.NewGuid().ToString("N")+".tmp");
                using(new FileStream(staging,FileMode.CreateNew,FileAccess.Write,FileShare.None)){}
                return current=id;
              }
              case "modelPart":{
                if(current==null||arg==null||arg.Length>Chunk*2||!arg.StartsWith(current+",",StringComparison.Ordinal))throw new InvalidDataException("保存已中止。");
                var b=Convert.FromBase64String(arg.Substring(current.Length+1));
                using(var f=File.Open(staging,FileMode.Append,FileAccess.Write)){
                    if(b.Length>Chunk||f.Length+b.Length>96*1048576)throw new InvalidDataException("模型包超过 96 MB。");
                    f.Write(b,0,b.Length);
                }
                return "ok";
              }
              case "modelDone":{
                if(current==null||current!=arg)throw new InvalidDataException("保存已失效。");
                try{
                    using(var f=File.OpenRead(staging))using(var model=new SpinePeek(current,f)){model.CheckEdges();}
                    var dest=FileName(arg);
                    if(File.Exists(dest))File.Replace(staging,dest,null);else File.Move(staging,dest);
                    return arg;
                }finally{Cancel();}
              }
              case "modelCancel":if(arg==current)Cancel();return "ok";
              case "modelDelete":if(arg==current)Cancel();File.Delete(FileName(arg));return "ok";
              default:throw new InvalidOperationException();
            }
        }
    }
}

internal sealed partial class SpinePeek {
    public ModelProfile Profile {get;private set;}
    public bool Local {get{return Profile!=null;}}
    public float ClickLength {get{return Local&&custom[2].Length>0?Math.Max(.22f,durations[2]*100f/Profile.speed):0;}}
    readonly float[] durations=new float[3];
    readonly Part[][][] custom=new Part[3][][];
    readonly bool modern;
    public SpinePeek(string id,Stream input):this(id,input,null){}
    public SpinePeek(string id,Stream input,double[] alignment){
        Style=id;int source;
        Profile=ModelShelf.Header(input,out source);
        input.Position+=source;
        using(var stream=new GZipStream(input,CompressionMode.Decompress,true))
        using(var r=new BinaryReader(stream)){
            int type=r.ReadUInt16();modern=type==0x4d33;
            if(!modern&&type!=0x4d32)throw Broken();
            int budget=32*1024*1024;
            texW=r.ReadUInt16();texH=r.ReadUInt16();
            if(texW<2||texH<2||texW>4096||texH>8191||texW*texH>12*1024*1024)throw Broken();
            texture=r.ReadBytes(texW*texH*4);
            if(texture.Length!=texW*texH*4)throw Broken();
            for(int i=0;i<3;i++){
                durations[i]=r.ReadUInt32()*.001f;
                int n=r.ReadInt32();
                if(n<0||n>6000||(n==0&&i<2)||durations[i]>181)throw Broken();
                custom[i]=new Part[n][];
                for(int f=0;f<n;f++)custom[i][f]=ReadLocalFrame(r,modern,ref budget);
            }
            if(stream.ReadByte()!=-1)throw Broken();
            if(!Profile.fixedScale&&alignment!=null)AlignLegacy(alignment);
            PrepareViews();
        }
    }
    static InvalidDataException Broken(){return new InvalidDataException("动作缓存不完整，请重新导入模型。");}
    static Part[] ReadLocalFrame(BinaryReader r,bool withIds,ref int budget){
        int count=r.ReadUInt16(),total=0;
        if(count>2048)throw Broken();
        var parts=new Part[count];
        for(int i=0;i<count;i++){
            var part=parts[i]=new Part();
            if(withIds)part.slot=r.ReadUInt16();
            part.flags=r.ReadByte();part.red=r.ReadByte();part.green=r.ReadByte();part.blue=r.ReadByte();part.opacity=r.ReadByte();
            int n=r.ReadUInt16(),m=r.ReadUInt16();
            if(n<3||n>4096||(total+=n)>35000||m%3!=0||m>32000||part.flags>7||
               (budget-=9+12*n+2*m)<0)throw Broken();
            part.vertices=new Vertex[n];
            if((part.flags&1)!=0)part.mask=new Vertex[n];

            for(int j=0;j<n;j++){
                float x=r.ReadSingle(),y=r.ReadSingle();
                if(!(Math.Abs(x)<1000000&&Math.Abs(y)<1000000))throw Broken();
                part.vertices[j]=new Vertex{x=x,y=300-y,u=r.ReadUInt16()/8f,v=r.ReadUInt16()/8f};
            }
            part.triangles=new ushort[m];
            for(int j=0;j<m;j++)if((part.triangles[j]=r.ReadUInt16())>=n)throw Broken();
        }
        return parts;
    }
    public void PaintLocal(Graphics g,Rectangle box,int edge,int index,float seconds,float over,float arrival){
        DrawLocal(g,box,edge,SampleBase(index,seconds),over,arrival,(float)Math.Sin(seconds*Math.PI),false);
    }
    // 只允许角色越过当前屏幕的吸附边。d 是向屏幕内的距离，a 是沿边坐标。
    // 固定取景先看完整动作的轮廓，再逐帧检查混合姿势、短暂出现的道具。
    struct PeekLimits {
        public float low,high,far;
        public static PeekLimits Empty(){return new PeekLimits{low=float.MaxValue,high=float.MinValue};}
        public void Include(float a,float d){
            if(a<low)low=a;if(a>high)high=a;if(d>far)far=d;
        }
        public void Cross(float a,float d,float b,float e){
            if((d<0)!=(e<0))Include(a+(b-a)*d/(d-e),0);
        }
        public void Edge(PointF a,PointF b){
            if(a.Y>=0)Include(a.X,a.Y);
            Cross(a.X,a.Y,b.X,b.Y);
        }
    }
    struct SideProjection {
        readonly float c,s,sign,dir,offset;
        readonly bool top;
        public SideProjection(ModelProfile.EdgeView e,int edge,float angle,float maxDepth){
            double rad=angle*Math.PI/180;
            c=(float)Math.Cos(rad)*e.zoom/100;s=(float)Math.Sin(rad)*e.zoom/100;
            sign=e.mirror?-1:1;dir=edge==2?-sign:sign;top=edge==1;offset=maxDepth;
        }
        public PointF Map(float u,float v){
            float x=c*u-s*v,y=s*u+c*v;
            return top?new PointF(sign*x,offset+y):new PointF(y,offset+dir*x);
        }
    }
    static double Turn(PointF a,PointF b,PointF p){
        return (double)(b.X-a.X)*(p.Y-a.Y)-(double)(b.Y-a.Y)*(p.X-a.X);
    }
    static List<PointF> Boundary(List<PointF> points){
        if(points.Count<3)return points;
        points.Sort((a,b)=>a.X==b.X?a.Y.CompareTo(b.Y):a.X.CompareTo(b.X));
        var h=new List<PointF>();
        for(int pass=0;pass<2;pass++){
            int min=h.Count;
            for(int j=0;j<points.Count;j++){
                PointF p=points[pass==0?j:points.Count-1-j];
                while(h.Count>=min+2&&Turn(h[h.Count-2],h[h.Count-1],p)<=0)h.RemoveAt(h.Count-1);
                h.Add(p);
            }
            h.RemoveAt(h.Count-1);
        }
        return h;
    }
    static float CenterDepth(ModelProfile.EdgeView e,int edge){
        return edge==1?83+e.y:52+(edge==2?-e.x:e.x);
    }
    // 同一方向的所有动作共用一套参数。待机决定比例，全部选段决定透明窗口的外扩范围。
    sealed class View { public float w,h,x,y,z,fit; }
    readonly View[] views=new View[5];
    // 保留旧模型的底部视角以兼容离线渲染。桌面底边固定使用龙泡泡。
    readonly ModelProfile.EdgeView floorView=new ModelProfile.EdgeView{zoom=100};
    float nativeScale;
    public bool Whole {get{return Local&&Profile.whole!=false;}}
    public bool ReserveMeter;

    // 1.8.2 及以前的缓存将不同动作分别归一化。这里只校正读入的网格，保留磁盘上的旧包。
    void AlignLegacy(double[] map){
        if(map.Length!=6)throw Broken();
        for(int i=1;i<=2;i++){
            int j=(i-1)*3;
            double scale=map[j],dx=map[j+1],dy=map[j+2];
            if(!(scale>0&&scale<10000&&Math.Abs(dx)<1000000&&Math.Abs(dy)<1000000))throw Broken();
            if(scale==1&&dx==0&&dy==0)continue;
            foreach(var frame in custom[i])foreach(var part in frame){
                for(int n=0;n<part.vertices.Length;n++){
                    var v=part.vertices[n];
                    v.x=(float)(v.x*scale+dx);
                    v.y=(float)(300-((300-v.y)*scale+dy));
                    if(!(Math.Abs(v.x)<1000000&&Math.Abs(v.y)<1000000))throw Broken();
                    part.vertices[n]=v;
                }
            }
        }
    }

    static List<PointF> Outline(Part[][] clip,List<PointF> initial){
        var outline=new List<PointF>(initial);
        foreach(var frame in clip){
            foreach(var p in frame){
                if((p.flags&1)!=0||p.opacity==0)continue;
                foreach(var v in p.vertices)outline.Add(new PointF(v.x,300-v.y));
            }
            if(outline.Count>=8192)outline=Boundary(outline);
        }
        return Boundary(outline);
    }
    float[] Angles(int edge){
        if(edge==3||Profile.sway==false)return new float[]{0};
        return edge==1?new float[]{0,-2.4f,2.4f}:new float[]{0,-3.5f,1.5f};
    }
    PeekLimits PeekRange(List<PointF> outline,int edge){
        var e=Profile.edges[edge];
        bool top=edge==1;
        float max=CenterDepth(e,edge)+(top?15:14)+(Profile.sway==false?0:2.5f)+1;
        var limits=PeekLimits.Empty();
        foreach(float delta in Angles(edge)){
            var project=new SideProjection(e,edge,e.angle+delta,max);
            var end=outline[outline.Count-1];
            PointF a=project.Map(end.X,end.Y);
            foreach(var point in outline){
                PointF b=project.Map(point.X,point.Y);limits.Edge(a,b);a=b;
            }
        }
        if(limits.low>limits.high)throw new InvalidDataException("看不到待机小人，请调整探头位置。");
        return limits;
    }
    View PeekView(List<PointF> idleHull,List<PointF> total,int edge){
        bool top=edge==1;
        var e=Profile.edges[edge];
        var rest=PeekRange(idleHull,edge);
        float length=top?296:334,depth=top?224:210;
        float fit=Math.Min(1,Math.Min((depth-9)/Math.Max(1,rest.far),(length-18)/Math.Max(1,rest.high-rest.low)));
        float center=top?148+e.x:155+e.y;
        center=Math.Max(9-fit*rest.low,Math.Min(center,length-9-fit*rest.high));
        // 沿吸附边对称扩展，保持图像中心和面板的展开位置一致。
        var all=PeekRange(total,edge);
        float grow=Math.Max(0,Math.Max(14-center-fit*all.low,center+fit*all.high+14-length));
        length+=2*grow;center+=grow;
        depth=Math.Max(depth,fit*all.far+14);
        float origin=fit*CenterDepth(e,edge);
        return new View{w=top?length:depth,h=top?depth:length,x=top?center:edge==2?depth-origin:origin,
            y=top?origin:center,z=fit*e.zoom/100,fit=fit};
    }
    RectangleF FullRange(List<PointF> hull,int edge,ModelProfile.EdgeView e){
        float l=float.MaxValue,r=float.MinValue,t=float.MaxValue,b=float.MinValue;
        foreach(float delta in Angles(edge)){
            double rad=(e.angle+delta)*Math.PI/180;
            float c=(float)Math.Cos(rad),s=(float)Math.Sin(rad);
            foreach(var p in hull){
                float x=(p.X*c-p.Y*s)*(e.mirror?-1:1),y=p.X*s+p.Y*c;
                l=Math.Min(l,x);r=Math.Max(r,x);t=Math.Min(t,y);b=Math.Max(b,y);
            }
        }
        return RectangleF.FromLTRB(l,t,r,b);
    }
    View FullView(List<PointF> idleHull,List<PointF> total,int edge){
        bool portrait=edge==3,top=edge==1;
        var e=edge==4?floorView:portrait?new ModelProfile.EdgeView{zoom=100}:Profile.wholeEdges[edge];
        var rest=FullRange(idleHull,edge,e);
        float w=portrait?384:top?296:210,h=portrait?444:top?224:334,pad=portrait?9:6;
        float z=Math.Min((w-2*pad)/Math.Max(1,rest.Width),(h-2*pad)/Math.Max(1,rest.Height))*e.zoom/100*(portrait?1:.977f);
        float dx=Math.Max(0,(w-rest.Width*z)/2-pad),dy=Math.Max(0,(h-rest.Height*z)/2-pad);
        float x=w/2+dx*e.x/100-(rest.Left+rest.Right)*z/2;
        float y=h/2+dy*e.y/100-(rest.Top+rest.Bottom)*z/2;
        if(!portrait){
            var all=FullRange(total,edge,e);
            float l=Math.Max(0,12-x-all.Left*z),r=Math.Max(0,x+all.Right*z+12-w);
            float t=Math.Max(0,12-y-all.Top*z),b=Math.Max(0,y+all.Bottom*z+12-h);
            if(top||edge==4)l=r=Math.Max(l,r);else t=b=Math.Max(t,b);
            x+=l;y+=t;w+=l+r;h+=t+b;
        }
        return new View{w=w,h=h,x=x,y=y,z=z,fit=1};
    }
    void PrepareViews(){
        var rest=Outline(custom[0],new List<PointF>());
        if(rest.Count==0)throw new InvalidDataException("待机动作没有可见的网格。");
        var total=Outline(custom[2],Outline(custom[1],rest));
        for(int e=0;e<3;e++)views[e]=Whole?FullView(rest,total,e):PeekView(rest,total,e);
        views[3]=FullView(rest,rest,3);
        views[4]=FullView(rest,total,4);
    }
    public Size WindowSize(int edge,int size,int dpi,bool meter){
        var v=views[edge];
        nativeScale=size*((Whole||edge==4)?(edge==1?1.72f:1.4f):1f)*dpi/(210*96);
        nativeScale=Math.Min(nativeScale,1536f/Math.Max(v.w,v.h));
        return new Size(Math.Max(1,(int)Math.Ceiling(v.w*nativeScale)),
            Math.Max(1,(int)Math.Ceiling(v.h*nativeScale))+(meter?27:0));
    }
    void DrawLocal(Graphics g,Rectangle box,int edge,Part[] frame,float over,float arrival,float sway,bool fast){
        var v=views[edge];bool top=edge==1;
        bool full=Whole||edge==4;
        var e=edge==4?floorView:full?Profile.wholeEdges[edge]:Profile.edges[edge];
        int usableH=Math.Max(1,box.Height-(fast&&ReserveMeter?27:0));
        float k=Math.Min(box.Width/v.w,usableH/v.h);
        if(fast&&nativeScale>0)k=Math.Min(k,nativeScale);
        int samples=fast&&Math.Max(box.Width,box.Height)>560?1:2;
        Resize(Math.Max(1,box.Width*samples),Math.Max(1,box.Height*samples));
        Array.Clear(pixels,0,pixels.Length);
        bool tilt=Profile.sway!=false;
        if(!tilt)sway=0;
        float angle=e.angle+(tilt?sway*(top?2.4f:1.5f)-(top?0:over*2):0);
        float x=v.x,y=v.y;
        if(full){x+=2*sway;y+=1.7f*sway;}
        else{
            float shift=((top?15:14)*over+2.5f*sway)*v.fit-(top?v.h:v.w)*Math.Max(0,arrival);
            x+=top?2.2f*sway:edge==2?-shift:shift;
            y+=top?shift:2*sway;
        }
        x=(x*k+(box.Width-v.w*k)*((top||edge==4)?.5f:edge==2?1:0))*samples;
        y=(y*k+(usableH-v.h*k)*(top?0:edge==4?1:.5f))*samples;
        Mesh(frame,e.mirror?width-x:x,y,angle,k*samples*v.z,e.mirror,full||!Profile.trim);
        Blit(g,box);
    }
    public void CheckEdges(){
        for(int e=0;e<3;e++){
            int w=e==1?148:105,h=e==1?112:167;
            using(var bmp=new Bitmap(w,h))using(var g=Graphics.FromImage(bmp)){
                PaintLocal(g,new Rectangle(0,0,w,h),e,0,0,0,0);
                int hits=0;
                for(int i=3;i<pixels.Length;i+=4)if(pixels[i]>64)hits++;
                if(hits<(Whole?8:40))throw new InvalidDataException(new[]{"左侧","顶部","右侧"}[e]+"看不到待机小人，请调整位置或重置。");
            }
        }
    }
}
