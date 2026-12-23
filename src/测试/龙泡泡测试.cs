// 直接使用待测成品的内嵌资源和实际绘制方法。不需要启动主窗口或访问个人数据。
using System;
using System.IO;
using System.Reflection;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Collections.Generic;
class DragonTests {
    static Type pose,actor;
    static object state;
    static void Check(bool ok,string why){if(!ok)throw new Exception(why);}
    static object Call(string name,params object[] args){return actor.GetMethod(name).Invoke(state,args);}
    static object Value(string name){return pose.GetField(name).GetValue(actor.GetField("Pose").GetValue(state));}
    static int Advance(long t,int cx,Point pt,bool motion=true){
        return (int)Call("Advance",t,cx,new Rectangle(-1920,0,1920,1080),new Rectangle(cx-95,0,190,310),1f,pt,false,motion);
    }
    static void CheckActor(){
        state=Activator.CreateInstance(actor,true);
        Point far=new Point(500,800);
        foreach(int side in new[]{0,1,2}){
            Call("Reset",0L,side);
            Advance(100,-500,new Point(600,100));
            Check((float)Value("GazeX")*(side==2?-1:1)>.18,"gaze x "+side);
            Advance(200,-500,new Point(-500,1700));
            if(side==1)Check((float)Value("GazeX")>.5,"top gaze");
            else Check((float)Value("GazeY")>.6,"side gaze");
            Call("Enter",240L,true); Check((int)Value("Action")==2,"hover");
            Call("Next",310L); Check((int)Value("Action")==3,"sleep");
            Call("Next",320L); Check((int)Value("Action")==4,"fire");
            Advance(2770,-500,far);Check((int)Value("Action")==1,"reset");
            Advance(18000,-500,far);Check((int)Value("Action")==3,"auto nap");
            Call("Reset",18010L,side);Advance(35000,-500,far,false);
            Check((int)Value("Action")==1&&(double)Value("Time")==0,"static");
        }
        Call("Reset",0L,4);
        int x=-1200;
        x=Advance(900,x,far);
        Check((int)Value("Action")==0,"start");
        Check((float)Value("GazeX")<-.5,"distant gaze on floor");
        for(int i=0;i<120;i++){
            x=Advance(900L+(long)Math.Round(i*1000.0/120),x,far);
            Check((int)pose.GetProperty("Tick").GetValue(actor.GetField("Pose").GetValue(state),null)==i,"sampling");
        }
        Check(x < -1200,"move");
        Check(x==Advance(2000,x,new Point(x,145))&&(int)Value("Action")==1,"stop near");
        x=-1810;
        Call("Reset",0L,4);
        for(long t=0;t<=200000;t+=25){x=Advance(t,x,far);Check(x>=-1825&&x<=-95,"off screen");}
        Console.WriteLine("PASS walking, edges, hover, right click, sleep, gaze and 120 Hz clock");
    }
    static void Main(string[] args){
        var a=Assembly.LoadFrom(args[0]);pose=a.GetType("DragonPose",true);actor=a.GetType("DragonActor",true);CheckActor();
        var ty=a.GetType("SpinePeek");var draw=ty.GetMethod("PaintDragon");var bounds=pose.GetMethod("Bounds");
        int total=0,bad=0;
        var cases=new HashSet<string>();
        using(var model=(IDisposable)ty.GetMethod("OpenDragon").Invoke(null,null))
        foreach(int side in new[]{0,1,2,3,4})
        foreach(int size in new[]{54,72,92})
        foreach(int dpi in new[]{96,120,144,192}){
            var dim=(Size)bounds.Invoke(null,new object[]{side,size,dpi});
            int w=dim.Width,h=dim.Height;var rect=new Rectangle(0,0,w,h);
            using(var b=new Bitmap(w,h,PixelFormat.Format32bppPArgb))
            using(var g=Graphics.FromImage(b)){
                var data=new byte[4*w*h];
                foreach(int c in new[]{0,1,2,3,4}){
                    if((c==0&&side!=4)||(side==3&&c!=1))continue;
                    int duration=(int)pose.GetMethod("Duration").Invoke(null,new object[]{c});
                    int count=args.Length>1?(int)Math.Round(duration*.12):24;
                    for(int i=0;i<count;i++){
                        object q=Activator.CreateInstance(pose);
                        double t=i*duration/(count*1000.0);
                        pose.GetField("Side").SetValue(q,side);pose.GetField("Action").SetValue(q,c);
                        pose.GetField("Flip").SetValue(q,side==2||side==4&&i%2==1);
                        pose.GetField("Time").SetValue(q,t);pose.GetField("Reach").SetValue(q,(i%4)/3f);
                        pose.GetField("GazeX").SetValue(q,(float)Math.Sin(i));pose.GetField("GazeY").SetValue(q,(float)Math.Cos(i));
                        if(side==3)pose.GetField("Tilt").SetValue(q,16f*(float)Math.Sin(i));
                        g.Clear(Color.Transparent);draw.Invoke(model,new object[]{g,rect,q});g.Flush();total++;
                        var mem=b.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppPArgb);
                        Marshal.Copy(mem.Scan0,data,0,data.Length);b.UnlockBits(mem);
                        int solid=0,edge=0;
                        for(int j=3;j<data.Length;j+=4)if(data[j]>150)solid++;
                        Check(solid>w*h/80,"missing body "+side+" "+c+" "+t);
                        for(int j=0;j<w;j++){
                            if(side!=1)edge=Math.Max(edge,data[j*4+3]);
                            edge=Math.Max(edge,data[((h-1)*w+j)*4+3]);
                        }
                        for(int j=0;j<h;j++){
                            if(side!=0)edge=Math.Max(edge,data[j*w*4+3]);
                            if(side!=2)edge=Math.Max(edge,data[(j*w+w)*4-1]);
                        }
                        if(edge>=100){
                            bad++;
                            if(cases.Add(side+"/"+c))
                                Console.WriteLine("Check edge side {0} clip {1} time {2} size {3} dpi {4} alpha {5}",side,c,t,size,dpi,edge);
                        }
                    }
                }
            }
        }
        Console.WriteLine("{0} frames, {1} with unintended edge contact",total,bad);
        Check(bad==0,"unexpected crop");
    }
}
