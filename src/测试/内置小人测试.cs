// 单独验证成品 EXE 的资源与透明绘制。不启动主窗体，不读取用户数据。
using System;
using System.IO;
using System.Reflection;
using System.Drawing;
using System.Drawing.Imaging;

class CheckModel {
    static void Check(bool ok,string error){if(!ok)throw new InvalidDataException(error);}
    static int Count(Bitmap img,bool top,bool left){
        int attached=0,cut=0;
        for(int x=0;x<img.Width;x++){
            if(img.GetPixel(x,0).A>100){if(top)attached++;else cut++;}
            if(img.GetPixel(x,img.Height-1).A>100)cut++;
        }
        for(int y=0;y<img.Height;y++){
            if(img.GetPixel(0,y).A>100){if(!top&&left)attached++;else cut++;}
            if(img.GetPixel(img.Width-1,y).A>100){if(!top&&!left)attached++;else cut++;}
        }
        Check(cut==0,"非贴边位置出现截断");
        return attached;
    }
    // 在 384 × 444 的原生全身预览中按行统计可见宽度，排除双腿之间的空隙。
    static int WidthAt(Bitmap img,int y){
        int width=0;
        for(int x=82;x<312;x++)if(img.GetPixel(x,y).A>=128)width++;
        return width;
    }
    static void CheckPortrait(object model,string style){
        var portrait=model.GetType().GetMethod("Portrait");
        using(var img=new Bitmap(384,444,PixelFormat.Format32bppPArgb))
        using(var g=Graphics.FromImage(img)){
            for(int i=0;i<24;i++){
                g.Clear(Color.Transparent);
                float t=i/6f,over=i<8?0:i<16?1:(i-16)/8f;
                portrait.Invoke(model,new object[]{g,new Rectangle(0,0,384,444),t,over});
                int first=0,last=img.Height-1;
                while(first<img.Height && WidthAt(img,first)==0)first++;
                while(last>=0 && WidthAt(img,last)==0)last--;
                int height=last-first+1;
                Check(height>=396 && height<=412,style+" 全身高度异常 "+height);
                Check(last>=427 && last<=430,style+" 鞋底基线异常 "+last);
                for(int y=0;y<img.Height;y++)
                    Check(img.GetPixel(0,y).A<64 && img.GetPixel(img.Width-1,y).A<64,style+" 全身像横向截断");
                if(style=="collab")continue;
                int start=style=="school"?330:374;
                int upper=WidthAt(img,start),lower=WidthAt(img,392);
                Check(upper>35 && lower>=upper+6,style+" 小腿需向下加宽 "+upper+"/"+lower);
                for(int y=start;y<=420;y++)
                    Check(WidthAt(img,y)>35,style+" 鞋袜衔接不完整");
                Check(WidthAt(img,443)==0,style+" 鞋底被裁切");
            }
        }
        Console.WriteLine("24 portrait poses OK");
    }
    static void CheckHover(Assembly asm){
        var type=asm.GetType("PeekHover",true);
        var h=Activator.CreateInstance(type);
        var settled=type.GetMethod("Settled");
        var active=type.GetProperty("Active");
        var move=type.GetMethod("Move");
        var tick=type.GetMethod("Tick");
        foreach(int clip in new[]{0,1}){
            Check(!(bool)settled.Invoke(null,new object[]{clip,1f-clip}),"不能把过渡起始帧存入目标缓存");
            Check((bool)settled.Invoke(null,new object[]{clip,(float)clip}),"稳定帧未进入缓存");
        }
        move.Invoke(h,new object[]{true,500L,true,1500});
        tick.Invoke(h,new object[]{1999L,true,false});
        Check((bool)active.GetValue(h,null),"悬停提前结束");
        tick.Invoke(h,new object[]{2000L,true,false});
        Check(!(bool)active.GetValue(h,null),"悬停没有回到待机");
        move.Invoke(h,new object[]{true,3000L,true,1500});
        Check(!(bool)active.GetValue(h,null),"指针停留期间重复触发");
        tick.Invoke(h,new object[]{3500L,false,false});
        move.Invoke(h,new object[]{true,4000L,true,1500});
        Check((bool)active.GetValue(h,null),"移出后再次悬停没有触发");
        Console.WriteLine("Hover cache and interaction state OK");
    }
    static void Main(string[] args){
        var asm=Assembly.LoadFile(Path.GetFullPath(args[0]));
        CheckHover(asm);
        var type=asm.GetType("SpinePeek",true);
        var paint=type.GetMethod("Paint");
        int cases=0;
        foreach(string style in new[]{"collab","school","casual"})
        using(var model=(IDisposable)Activator.CreateInstance(type,new object[]{style})){
            Console.WriteLine(style);
            Check((string)type.GetField("Style").GetValue(model)==style,"款式加载错误");
            string image=(string)type.GetMethod("Preview").Invoke(model,null);
            Check(image.StartsWith("data:image/png;base64,"),"无预览资源");
            using(var data=new MemoryStream(Convert.FromBase64String(image.Split(',')[1])))
            using(var preview=new Bitmap(data))Check(preview.Size==new Size(672,564),"预览尺寸错误");
            CheckPortrait(model,style);
            foreach(int size in new[]{54,72,92})
            foreach(float dpi in new[]{1f,1.25f,1.5f,2f})
            for(int side=0;side<3;side++){
                bool top=side==2,left=side==0;
                int w=(int)Math.Round(Math.Round(size*(top?296:210)/210.0)*dpi);
                int h=(int)Math.Round(Math.Round(size*(top?224:334)/210.0)*dpi);
                using(var bitmap=new Bitmap(w,h,PixelFormat.Format32bppPArgb))
                using(var g=Graphics.FromImage(bitmap)){
                    byte[] first=null;
                    for(int f=0;f<4;f++){
                        g.Clear(Color.Transparent);
                        paint.Invoke(model,new object[]{g,new Rectangle(0,0,w,h),top,left,
                            new[]{.35f,1f,.7f,.35f}[f],new[]{0f,0f,.5f,1f}[f],0f});
                        Check(Count(bitmap,top,left)>6,"角色未贴边");
                        using(var bytes=new MemoryStream()){
                            bitmap.Save(bytes,ImageFormat.Png);
                            var frame=bytes.ToArray();
                            if(f==0)first=frame;
                            else Check(!System.Collections.StructuralComparisons.StructuralEqualityComparer.Equals(first,frame),"动作未切换");
                        }
                        cases++;
                    }
                }
            }
        }
        Console.WriteLine("OK - "+cases+" renders");
    }
}
