using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

// 在工作线程准备各格式的数据，剪贴板读写只由主窗口负责。
internal static class ImageClipboard
{
    public sealed class Part
    {
        public string text {get;set;}
        public string path {get;set;}
        public string png {get;set;} // 仅 WebP 使用，由 WebView 解码为 PNG。
    }

    const int MaxEmbedded=32*1024*1024;
    const string TooLarge="图片过大，请缩小图片或分次复制。";

    internal static DataObject Build(Part[] parts)
    {
        var data=new DataObject();
        var images=new List<Bitmap>();
        try {
            var plain=new StringBuilder();
            int width=0,height=0,webpSize=0;
            foreach (Part part in parts) {
                if (part==null) continue;
                if (String.IsNullOrEmpty(part.path)) {
                    plain.Append(part.text);
                    continue;
                }
                if (images.Count>=32) throw new InvalidOperationException("每次最多复制 32 张图片。");
                if (part.png!=null && (webpSize+=part.png.Length)>MaxEmbedded) throw new InvalidOperationException(TooLarge);
                using (FileStream file=LocalImages.Open(part.path)) {
                    if (file==null) throw new InvalidOperationException("图片丢失或无法读取，请检查原文件。");
                    if (file.Length>64*1024*1024) throw new InvalidOperationException(TooLarge);
                    if (Path.GetExtension(file.Name).Equals(".webp",StringComparison.OrdinalIgnoreCase)) {
                        using (var decoded=DecodeWebP(part.png)) images.Add(Read(decoded,ref width,ref height));
                    } else images.Add(Read(file,ref width,ref height));
                }
            }
            if (images.Count==0) throw new InvalidOperationException("没有可复制的图片。");
            string text=plain.ToString();
            bool hasText=!String.IsNullOrWhiteSpace(text);
            // 单图只编码一次，HTML 和剪贴板共用 PNG。多图先复用该流逐张写 HTML，最后写入长图。
            var png=new MemoryStream();
            data.SetData("PNG",false,png);
            if (images.Count==1) EncodePng(png,images[0]);
            if (images.Count>1 || hasText) {
                var html=new MemoryStream();
                data.SetData(DataFormats.Html,false,html);
                WriteHtml(html,parts,images,png);
                if (hasText) data.SetData(DataFormats.UnicodeText,false,Lines(text).Replace("\n","\r\n"));
            }
            // 只接受一张位图的应用也能粘贴全部图片。按原始像素大小从上到下排列。
            if (images.Count==1) AddDib(data,images[0]);
            else using (var strip=Draw(width,height,images)) {
                foreach (Bitmap image in images) image.Dispose();
                images.Clear();
                EncodePng(png,strip);
                AddDib(data,strip);
            }
            return data;
        } catch (Exception ex) {
            Release(data);
            if (ex is InvalidOperationException) throw;
            throw new InvalidOperationException("无法复制图片，请检查图片大小和文件是否完整。",ex);
        } finally {
            foreach (Bitmap image in images) image.Dispose();
        }
    }

    // SetDataObject(data,true) 返回后（含失败时），由调用方在 finally 中释放。
    internal static void Release(DataObject data)
    {
        if (data==null) return;
        foreach (string format in new[]{"PNG",DataFormats.Dib,DataFormats.Html}) {
            var stream=data.GetData(format,false) as Stream;
            if (stream!=null) stream.Dispose();
        }
    }

    static MemoryStream DecodeWebP(string input)
    {
        const string prefix="data:image/png;base64,";
        if (String.IsNullOrEmpty(input)) throw new InvalidOperationException("无法读取 WebP 图片。");
        if (input.StartsWith(prefix,StringComparison.Ordinal)) input=input.Substring(prefix.Length);
        byte[] bytes=Convert.FromBase64String(input);
        if (bytes.Length<8 || bytes[0]!=0x89 || Encoding.ASCII.GetString(bytes,1,7)!="PNG\r\n\x1a\n")
            throw new InvalidOperationException("无法读取 WebP 图片。");
        return new MemoryStream(bytes,false);
    }

    static Bitmap Read(Stream source,ref int width,ref int height)
    {
        using (Image image=Image.FromStream(source,false,false)) {
            width=Math.Max(width,image.Width);
            if (width>32767 || image.Height>32767-height || (long)width*(height+image.Height)>24000000)
                throw new InvalidOperationException(TooLarge);
            height+=image.Height;
            return Draw(image.Width,image.Height,new[]{image});
        }
    }

    static Bitmap Draw(int width,int height,IEnumerable<Image> images)
    {
        var result=new Bitmap(width,height,PixelFormat.Format32bppArgb);
        try {
            using (Graphics g=Graphics.FromImage(result)) {
                g.CompositingMode=CompositingMode.SourceCopy;
                g.Clear(Color.Transparent);
                int y=0;
                foreach (Image image in images) {
                    g.DrawImageUnscaled(image,0,y);
                    y+=image.Height;
                }
            }
            return result;
        } catch {result.Dispose(); throw;}
    }

    static void EncodePng(MemoryStream png,Bitmap bitmap)
    {
        png.SetLength(0);
        bitmap.Save(png,ImageFormat.Png);
        png.Position=0;
    }

    // PNG 保留透明度。CF_DIB 为白底 24 位 RGB，避免旧应用把透明区域显示为黑色。
    // 在最终缓冲区中直接合成，避免同时保留一张 RGB 位图和它的完整 BMP 副本。
    static void AddDib(DataObject data,Bitmap bitmap)
    {
        const int header=40;
        int width=bitmap.Width,height=bitmap.Height;
        int stride=checked((width*3+3)&~3);
        var bytes=new byte[checked(header+stride*height)];
        using (var writer=new BinaryWriter(new MemoryStream(bytes))) {
            writer.Write(header);
            writer.Write(width);
            writer.Write(height);
            writer.Write((short)1);  // biPlanes
            writer.Write((short)24);
            writer.Write(0); // BI_RGB
            writer.Write(0); // 未压缩时允许 biSizeImage 为 0
            writer.Write(3780); // 96 DPI
            writer.Write(3780);
            writer.Write(0);
            writer.Write(0);
        }
        // 输入是 Draw 生成的非预乘 BGRA。DIB 为 BGR，由底向上写，每行 4 字节对齐。
        var row=new byte[checked(width*4)];
        var pixels=bitmap.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
        try {
            int start=bytes.Length-stride;
            for (int y=0;y<height;y++,start-=stride) {
                Marshal.Copy(IntPtr.Add(pixels.Scan0,y*pixels.Stride),row,0,row.Length);
                for (int src=0,dest=start;src<row.Length;src+=4,dest+=3) {
                    int alpha=row[src+3],white=255-alpha;
                    for (int i=0;i<3;i++) bytes[dest+i]=(byte)(white+(row[src+i]*alpha+127)/255);
                }
            }
        } finally { bitmap.UnlockBits(pixels); }
        data.SetData(DataFormats.Dib,false,new MemoryStream(bytes,false));
    }

    static string Lines(string text)
    {
        return text.Replace("\r\n","\n").Replace('\r','\n');
    }

    // 每块按完整的三字节组编码，只有最后一块允许补位，避免构建整张图片的 Base64 字符串。
    static void WriteBase64(StreamWriter writer,MemoryStream png,char[] chars)
    {
        writer.Flush();
        if (writer.BaseStream.Position+(png.Length+2)/3*4>MaxEmbedded) throw new InvalidOperationException(TooLarge);
        byte[] bytes=png.GetBuffer();
        int length=(int)png.Length,chunk=chars.Length/4*3;
        for (int offset=0;offset<length;offset+=chunk) {
            int count=Convert.ToBase64CharArray(bytes,offset,Math.Min(chunk,length-offset),chars,0);
            writer.Write(chars,0,count);
        }
    }

    // .NET Framework 可能按系统代码页导出 HTML 字符串。直接写 UTF-8 流，并以实际字节位置回填偏移。
    static void WriteHtml(MemoryStream output,Part[] parts,List<Bitmap> images,MemoryStream png)
    {
        const string header="Version:1.0\r\nStartHTML:{0:D10}\r\nEndHTML:{1:D10}\r\nStartFragment:{2:D10}\r\nEndFragment:{3:D10}\r\n";
        var chars=new char[4096];
        using (var writer=new StreamWriter(output,new UTF8Encoding(false),4096,true)) {
            writer.Write(String.Format(CultureInfo.InvariantCulture,header,0,0,0,0));
            writer.Flush();
            long start=output.Position;
            writer.Write("<html><head><meta charset=\"utf-8\"></head><body><!--StartFragment-->");
            writer.Flush();
            long first=output.Position;
            writer.Write("<div style=\"white-space:pre-wrap\">");
            int index=0;
            bool lastImage=false;
            foreach (Part part in parts) {
                if (part==null) continue;
                if (String.IsNullOrEmpty(part.path)) {
                    if (String.IsNullOrEmpty(part.text)) continue;
                    writer.Write(WebUtility.HtmlEncode(Lines(part.text)).Replace("\n","<br>"));
                    lastImage=false;
                } else {
                    if (lastImage) writer.Write("<br>");
                    if (images.Count>1) EncodePng(png,images[index++]);
                    writer.Write("<img src=\"data:image/png;base64,");
                    WriteBase64(writer,png,chars);
                    writer.Write("\">");
                    lastImage=true;
                }
            }
            writer.Write("</div>");
            writer.Flush();
            long last=output.Position;
            writer.Write("<!--EndFragment--></body></html>\0");
            writer.Flush();
            output.Position=0;
            writer.Write(String.Format(CultureInfo.InvariantCulture,header,start,output.Length-1,first,last));
        }
        output.Position=0;
    }
}
