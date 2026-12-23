// 使用给定的本地模型比对两份 EXE 的取景和实际输出像素。只使用渲染类，不启动主窗体。
// Compare.exe <1.9.0.exe> <待测.exe> <模型.memofigure> [旧坐标映射.txt] [floor]
using System;
using System.IO;
using System.Globalization;
using System.Reflection;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
class Compare{
 sealed class Player:IDisposable{
  public Type T;
  public object Model;
  public Player(string app,byte[] file,double[] map){
   T=Assembly.Load(File.ReadAllBytes(app)).GetType("SpinePeek",true);
   using(var stream=new MemoryStream(file))Model=Activator.CreateInstance(T,new object[]{"demo",stream,map});
   Call("CheckEdges");
  }
  public object Call(string n,params object[] a){return T.GetMethod(n).Invoke(Model,a);}
  public Size Window(int edge,int size,int dpi,bool meter){
   T.GetField("ReserveMeter").SetValue(Model,meter);
   return (Size)Call("WindowSize",edge,size,dpi,meter);
  }
  public byte[] Draw(Size size,int e,int clip,int frame,float mix){
   var box=new Rectangle(Point.Empty,size);
   using(var bmp=new Bitmap(size.Width,size.Height,PixelFormat.Format32bppPArgb))
   using(var g=Graphics.FromImage(bmp)){
    g.Clear(Color.Transparent);
    Call("RenderStep",g,box,e,clip,60,frame,clip>0?1f:0f,0f,mix,true);
    byte[] buf=new byte[size.Width*size.Height*4];
    var bits=bmp.LockBits(box,ImageLockMode.ReadOnly,bmp.PixelFormat);
    Marshal.Copy(bits.Scan0,buf,0,buf.Length);
    bmp.UnlockBits(bits);return buf;
   }
  }
  public void Dispose(){((IDisposable)Model).Dispose();}
 }
 static void Main(string[] args){
  var data=File.ReadAllBytes(args[2]);
  var map=args.Length>3&&args[3]!="-"?Array.ConvertAll(File.ReadAllLines(args[3]),s=>double.Parse(s,CultureInfo.InvariantCulture)):null;
  int exact=0,floor=0;
  using(var a=new Player(args[0],data,map))using(var b=new Player(args[1],data,map)){
   bool whole=(bool)b.T.GetProperty("Whole").GetValue(b.Model,null);
   var click=(float)b.T.GetProperty("ClickLength").GetValue(b.Model,null)>0;
   foreach(int e in args.Length>4?new[]{0,1,2,4}:new[]{0,1,2}){
    foreach(int size in new[]{54,72,92}){
     bool meter=size==54;
     int dpi=size==92?144:96;
     var box=b.Window(e,size,dpi,meter);
     if(e!=4&&box!=a.Window(e,size,dpi,meter))throw new Exception("窗口尺寸不同");
     if(b.Window(e,size,dpi,!meter).Height!=box.Height+(meter?-27:27))throw new Exception("统计条高度错误");
     b.Window(e,size,dpi,meter);
     a.Call("ResetMix");b.Call("ResetMix");
     foreach(int clip in click?new[]{0,1,0,2}:new[]{0,1,0}){
      a.Call("StartMix");b.Call("StartMix");
      int steps=(int)b.Call("CountSteps",clip,60);
      foreach(int frame in new[]{0,Math.Min(9,steps-1),steps/2,steps-1}){
       float mix=Math.Min(1,frame/16f);
       var img=b.Draw(box,e,clip,frame,mix);
       if(e!=4){
        var original=a.Draw(box,e,clip,frame,mix);
        for(int k=0;k<img.Length;k++)if(img[k]!=original[k])throw new Exception("像素不同 "+e+"/"+size+"/"+clip+"/"+frame+" @"+k);
        exact++;
       }else floor++;
       int hits=0;
       for(int i=3;i<img.Length;i+=4)if(img[i]>64){
        int x=i/4%box.Width,y=i/4/box.Width;
        if((x==0&&(whole||e!=0))||(y==0&&(whole||e!=1))||(x==box.Width-1&&(whole||e!=2))||y>=box.Height-(meter?27:0)-1)
         throw new Exception("画面碰到边界 "+e+"/"+size+"/"+clip+"/"+frame);
        hits++;
       }
       if(hits<8)throw new Exception("画面空白");
      }
     }
    }
   }
  }
  Console.WriteLine("PASS "+args[2]+" 逐像素一致 "+exact+" 帧，底部全身 "+floor+" 帧");
 }
}
