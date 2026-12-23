using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Reflection;
using System.IO;
using System.Diagnostics;
class P{
 static void Main(string[] args){
  Assembly a=Assembly.LoadFrom(args[0]);
  Type ty=a.GetType("SpinePeek"), pose=a.GetType("DragonPose");
  var draw=ty.GetMethod("PaintDragon");
  using(var model=(IDisposable)ty.GetMethod("OpenDragon").Invoke(null,null)){
    Action<string,int,int,double,float,float,int> make=(path,side,c,t,gx,gy,size)=>{
        var q=Activator.CreateInstance(pose);
        pose.GetField("Side").SetValue(q,side);pose.GetField("Flip").SetValue(q,side==2);
        pose.GetField("Time").SetValue(q,t);pose.GetField("Action").SetValue(q,c);
        pose.GetField("GazeX").SetValue(q,gx);pose.GetField("GazeY").SetValue(q,gy);
        Size box=(Size)pose.GetMethod("Bounds").Invoke(null,new object[]{side,size,96});
        using(var img=new Bitmap(box.Width,box.Height,PixelFormat.Format32bppPArgb))
        using(var g=Graphics.FromImage(img)){
           draw.Invoke(model,new object[]{g,new Rectangle(Point.Empty,box),q});
           img.Save(path+".png",ImageFormat.Png);
        }
    };
    if(args.Length>1){
      string save=args[1];
      Directory.CreateDirectory(save);
      var sw=Stopwatch.StartNew();
      foreach(int c in new int[]{0,3,4,2,1}){
         int n=c==0?48:c==3?88:c==4?49:c==2?50:40;
         for(int i=0;i<n;i++)make(save+"/"+c+"-"+i.ToString("000"),4,c,i/20.0,0,0,125);
      }
      foreach(int s in new[]{0,1,2})
        for(int i=0;i<40;i++)make(save+"/p"+s+"-"+i.ToString("000"),s,1,i/20.0,(float)Math.Sin(i*Math.PI/20),(float)Math.Cos(i*Math.PI/20),125);
      Console.WriteLine(sw.Elapsed);
    }
  }
 }
}
