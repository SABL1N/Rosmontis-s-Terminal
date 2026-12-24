// 从配套的 Spine 骨骼采样数据读取纹理、网格、眼部裁切区及绘制顺序。
// 窗口坐标以工作区边缘为原点。只在原生分层窗口可见时绘制。
using System;
using System.IO;
using System.IO.Compression;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

internal sealed partial class SpinePeek : IDisposable
{
    struct Vertex {
        public float x,y,u,v;
    }
    sealed class Part {
        public int flags,opacity,slot;
        public Vertex[] vertices;
        public ushort[] triangles;
        public int red=255,green=255,blue=255;
        public Vertex[] mask;
    }
    readonly int texW,texH;
    readonly byte[] texture;
    readonly Part[][] idle,look;
    Vertex[] tmp=new Vertex[4096];
    Bitmap surface;
    byte[] pixels;
    int width,height;
    public readonly string Style;
    public static bool ValidStyle(string id){
        return id=="collab"||id=="school"||id=="casual";
    }
    public SpinePeek():this("collab"){}
    public SpinePeek(string id){
        Style=ValidStyle(id)?id:"collab";
        using(var packed=Program.Resource(Style+".motion"))
        using(var stream=new GZipStream(packed,CompressionMode.Decompress))
        using(var reader=new BinaryReader(stream)){
            int header=reader.ReadUInt16();
            bool ids=header==0xb018||header==0xb019;
            texW=ids?reader.ReadUInt16():header;texH=reader.ReadUInt16();
            texture=reader.ReadBytes(texW*texH*4);
            idle=Read(reader,ids);look=Read(reader,ids);
            if(header==0xb019){move.ms=reader.ReadUInt16();move.frames=Read(reader,true);move.filled=move.frames.Length;}
        }
    }
    static Part[][] Read(BinaryReader r,bool ids){
        var result=new Part[r.ReadUInt16()][];
        for(int frame=0;frame<result.Length;frame++){
            var parts=result[frame]=new Part[r.ReadUInt16()];
            for(int i=0;i<parts.Length;i++){
                var p=parts[i]=new Part();
                if(ids)p.slot=r.ReadUInt16();
                p.flags=r.ReadByte();p.opacity=r.ReadByte();
                p.vertices=new Vertex[r.ReadUInt16()];
                int n=r.ReadUInt16();
                for(int j=0;j<p.vertices.Length;j++){
                    p.vertices[j]=new Vertex{x=r.ReadInt16()/32f,y=r.ReadInt16()/32f,
                                             u=r.ReadInt16()/16f,v=r.ReadInt16()/16f};
                }
                p.triangles=Array.ConvertAll(r.ReadBytes(n),b=>(ushort)b);
            }
        }
        return result;
    }
    void Resize(int w,int h){
        if(w==width && h==height)return;
        if(surface!=null)surface.Dispose();
        surface=new Bitmap(w,h,PixelFormat.Format32bppPArgb);
        pixels=new byte[w*h*4];width=w;height=h;
    }
    // 眼球和高光只出现在原模型的眼睑遮罩内。
    static bool Inside(Vertex[] poly,float x,float y){
        bool inside=false;
        for(int i=0,j=poly.Length-1;i<poly.Length;j=i++){
            Vertex a=poly[i],b=poly[j];
            if((a.y>y)!=(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
        }
        return inside;
    }
    readonly Vertex[][] masks={new Vertex[13],new Vertex[15]};
    void Triangle(Vertex a,Vertex b,Vertex c,Vertex[] clip,Part part){
        int opacity=part.opacity;
        bool tint=(part.red&part.green&part.blue)!=255;
        int x0=Math.Max(0,(int)Math.Min(a.x,Math.Min(b.x,c.x)));
        int y0=Math.Max(0,(int)Math.Min(a.y,Math.Min(b.y,c.y)));
        int x1=Math.Min(width-1,(int)Math.Max(a.x,Math.Max(b.x,c.x)));
        int y1=Math.Min(height-1,(int)Math.Max(a.y,Math.Max(b.y,c.y)));
        if(x0>x1||y0>y1)return;
        float dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y;
        float det=dx*ey-dy*ex;
        if(Math.Abs(det)<.00001f)return;
        float bx=ey/det,by=-ex/det,cx=-dy/det,cy=dx/det;
        int pitch=texW*4;
        for(int y=y0;y<=y1;y++){
            float v=bx*(x0+.5f-a.x)+by*(y+.5f-a.y);
            float w=cx*(x0+.5f-a.x)+cy*(y+.5f-a.y);
            for(int x=x0;x<=x1;x++,v+=bx,w+=cx){
                if(v<0 || w<0 || v+w>1 || (clip!=null&&!Inside(clip,x+.5f,y+.5f)))continue;
                float u=a.u+v*(b.u-a.u)+w*(c.u-a.u)-.5f;
                float t=a.v+v*(b.v-a.v)+w*(c.v-a.v)-.5f;
                if(u<0||t<0||u>=texW-1||t>=texH-1)continue;
                int ix=(int)u,iy=(int)t,src=(ix+iy*texW)*4,dst=(x+y*width)*4;
                int fx=(int)((u-ix)*256),fy=(int)((t-iy)*256);
                int l0=(256-fx)*(256-fy),r0=fx*(256-fy),l1=(256-fx)*fy,r1=fx*fy;
                int remain=0;
                for(int k=3;k>=0;k--){
                    int b0=src+k,b1=b0+pitch;
                    int value=(texture[b0]*l0+texture[b0+4]*r0+texture[b1]*l1+texture[b1+4]*r1+32768)>>16;
                    if(k<3 && tint)value=value*(k==0?part.blue:k==1?part.green:part.red)/255;
                    if(opacity!=255)value=(value*opacity+127)/255;
                    if(k==3){if(value==0)break;remain=255-value;}
                    pixels[dst+k]=(byte)(value+(pixels[dst+k]*remain+127)/255);
                }
            }
        }
    }
    void Mesh(Part[] frame,float ox,float oy,float angle,float k,bool flip,bool full=false){
        meshX=ox;meshY=oy;meshK=k;meshAngle=angle;meshMirror=flip;
        double radians=angle*Math.PI/180;
        float co=(float)Math.Cos(radians)*k,si=(float)Math.Sin(radians)*k;
        Vertex[] clip=null;
        foreach(Part part in frame){
            if(!full && (part.flags&4)!=0)continue;
            bool isClip=(part.flags&1)!=0;
            if(isClip && !Local && part.vertices.Length!=13 && part.vertices.Length!=15)continue;
            Vertex[] verts=isClip?(part.mask??masks[part.vertices.Length==13?0:1]):tmp;
            for(int i=0;i<part.vertices.Length;i++){
                Vertex p=part.vertices[i];
                float x=p.x,y=300-p.y;
                p.x=ox+x*co-y*si;
                if(flip)p.x=width-p.x;
                p.y=oy+x*si+y*co;
                verts[i]=p;
            }
            if(isClip){clip=(part.flags&2)!=0?null:verts;continue;}
            ushort[] tri=part.triangles;
            for(int j=0;j<tri.Length;j+=3)
                Triangle(verts[tri[j]],verts[tri[j+1]],verts[tri[j+2]],clip,part);
            if((part.flags&2)!=0)clip=null;
        }
    }
    void Blit(Graphics g,Rectangle box){
        meshBox=box;
        BitmapData bits=surface.LockBits(new Rectangle(0,0,width,height),ImageLockMode.WriteOnly,PixelFormat.Format32bppPArgb);
        try {Marshal.Copy(pixels,0,bits.Scan0,pixels.Length);}
        finally{surface.UnlockBits(bits);}
        g.InterpolationMode=InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode=PixelOffsetMode.Half;
        g.DrawImage(surface,box);
    }
    public void Paint(Graphics g,Rectangle box,bool top,bool left,float seconds,float attention,float arrival) {
        if(Local){PaintLocal(g,box,top?1:left?0:2,attention>.5f?1:0,seconds,attention,arrival);return;}
        PaintBuilt(g,box,top,left,seconds,attention,arrival,false);
    }
    static float ScaleFor(Rectangle box,bool top,bool fast){
        float scale=box.Width/(top?296f:210f);
        return fast?Math.Min(1.5f,Math.Max(.52f,scale*1.8f)):Math.Min(2f,Math.Max(1f,scale*2f));
    }
    void PaintBuilt(Graphics g,Rectangle box,bool top,bool left,float seconds,float attention,float arrival,bool fast){
        float k=ScaleFor(box,top,fast);
        Resize((int)((top?296:210)*k),(int)((top?224:334)*k));
        Array.Clear(pixels,0,pixels.Length);
        float breath=(float)Math.Sin(seconds*Math.PI);
        float angle=top?173+3*breath:42+1.6f*breath-1.5f*attention+13*arrival;
        float x=top?128-20*attention:58+18*attention+3*breath-182*arrival;
        float y=top?69+16*attention+3*breath-213*arrival:171+2*breath;
        float zoom=top?1:.945f;
        if(Style!="collab"){
            // 无角造型增加肩膀和衣领的可见面积，侧边留出格裙的轮廓。
            bool uniform=Style=="school";
            angle=top?178+3*breath:43+1.6f*breath-4*attention+10*arrival;
            x=top?146-12*attention:(uniform?94:90)+15*attention+3*breath-220*arrival;
            y=top?(uniform?114:110)+15*attention+3*breath-226*arrival:(uniform?120:105)+2*breath;
            zoom=top?.965f:(uniform?.946f:.926f);
        }
        Mesh(Pose(seconds,attention),x*k,y*k,angle,k*zoom,!top&&!left);
        Blit(g,box);
    }
    Part[] Pose(float seconds,float attention,Part[] basis=null){
        float breath=(float)Math.Sin(seconds*Math.PI);
        var a=basis??Between(idle,seconds*18,true);
        if(attention<=0)return a;
        // 抬手只随移入进度前进一次。停留时保留呼吸与轻微的发丝摆动。
        var b=Between(look,attention*(16+.75f*breath),false);
        return attention<.24f?BlendPose(a,b,Smooth(attention/.24f)):b;
    }
    // 换装卡片显示完整服装，仍使用相同骨骼与动作。
    public void Portrait(Graphics g,Rectangle box,float seconds,float attention){
        Resize(384,444);
        Array.Clear(pixels,0,pixels.Length);
        if(Local){var v=views[3];Mesh(SampleBase(0,seconds),v.x,v.y,0,v.z,false,true);Blit(g,box);return;}
        bool horns=Style=="collab";
        // 三套造型共用鞋底基线，角饰计入总高度，横向给尾巴留出空间。
        Mesh(Pose(seconds,attention),horns?217:209,horns?137:105,0,horns?.971f:1.07f,false,true);
        Blit(g,box);
    }
    public string Preview() {
        using(var atlas=new Bitmap(672,564,PixelFormat.Format32bppPArgb))
        using(var bytes=new MemoryStream()){
            using(var g=Graphics.FromImage(atlas)){
                // 悬停缩略图取互动中段，短动作同样可以看到表情。
                float hoverTime=Local?durations[1]*.45f*100/Profile.speed:.35f;
                for(int i=0;i<4;i++){
                    bool top=i>=2;
                    var frame=top?new Rectangle(336+(i-2)*168,0,168,128):new Rectangle(i*168,0,168,268);
                    Paint(g,frame,top,false,i%2==0?.35f:hoverTime,i%2,0);
                }
                if(Local){
                    Paint(g,new Rectangle(336,268,168,268),false,true,.35f,0,0);
                    Paint(g,new Rectangle(504,268,168,268),false,true,hoverTime,1,0);
                }
                Portrait(g,new Rectangle(0,268,256,296),.35f,0);
            }
            atlas.Save(bytes,ImageFormat.Png);
            return "data:image/png;base64,"+Convert.ToBase64String(bytes.ToArray());
        }
    }
    public void Dispose(){if(surface!=null)surface.Dispose();}
}
