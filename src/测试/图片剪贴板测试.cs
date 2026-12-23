// 与 图片剪贴板.cs 一同编译。合成内存位图，仅检查准备好的数据，不读写系统剪贴板。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class LocalImages
{
    public static FileStream Open(string path) {throw new NotSupportedException();}
}

internal static class ImageClipboardChecks
{
    static readonly MethodInfo AddDib=typeof(ImageClipboard).GetMethod("AddDib",BindingFlags.Static|BindingFlags.NonPublic);

    // 使用 GDI+ 生成白底参考数据，比较头部、行顺序、对齐字节和透明度舍入。
    static byte[] Reference(Bitmap source)
    {
        using (var rgb=new Bitmap(source.Width,source.Height,PixelFormat.Format24bppRgb))
        using (var bmp=new MemoryStream()) {
            using (Graphics g=Graphics.FromImage(rgb)) {
                g.Clear(Color.White);
                g.DrawImageUnscaled(source,0,0);
            }
            rgb.Save(bmp,ImageFormat.Bmp);
            return new MemoryStream(bmp.GetBuffer(),14,(int)bmp.Length-14,false).ToArray();
        }
    }

    static void Check(Bitmap source)
    {
        var data=new DataObject();
        try {
            AddDib.Invoke(null,new object[]{data,source});
            var stream=(MemoryStream)data.GetData(DataFormats.Dib,false);
            var actual=stream.ToArray();
            var expected=Reference(source);
            if (stream.Position!=0||actual.Length!=expected.Length) throw new Exception("DIB 长度或位置不符");
            for (int i=0;i<expected.Length;i++)
                if (actual[i]!=expected[i]) throw new Exception("DIB 字节不符 "+source.Size+" "+i);
        } finally {ImageClipboard.Release(data);}
    }

    static void Main(string[] args)
    {
        if (args.Length==1&&args[0]=="bench") {
            using (var source=new Bitmap(5000,4000,PixelFormat.Format32bppArgb)) {
                using (var g=Graphics.FromImage(source)) g.Clear(Color.FromArgb(128,223,228,124));
                var data=new DataObject();
                var watch=Stopwatch.StartNew();
                AddDib.Invoke(null,new object[]{data,source});
                watch.Stop();
                using (var process=Process.GetCurrentProcess())
                    Console.WriteLine("DIB 5000x4000: "+watch.ElapsedMilliseconds+" ms, peak "+process.PeakWorkingSet64/1048576+" MiB");
                ImageClipboard.Release(data);
            }
            return;
        }
        using (var grid=new Bitmap(256,256,PixelFormat.Format32bppArgb)) {
            for (int a=0;a<256;a++) for (int c=0;c<256;c++) grid.SetPixel(c,a,Color.FromArgb(a,c,255-c,c));
            Check(grid);
        }
        var random=new Random(152);
        foreach (int w in new[]{1,2,3,4,5,7,8,79,256,677,1245})
        foreach (int h in new[]{1,2,3,10,11,120,277,499}) {
            using (var bitmap=new Bitmap(w,h,PixelFormat.Format32bppArgb)) {
                for (int i=0;i<150;i++) bitmap.SetPixel(random.Next(w),random.Next(h),
                    Color.FromArgb(random.Next(256),random.Next(256),random.Next(256),random.Next(256)));
                Check(bitmap);
            }
        }
        Console.WriteLine("PASS DIB 88 sizes and 65536 alpha/channel combinations");
    }
}
