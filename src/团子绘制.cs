using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

// 悬浮团子和程序图标使用同一个轮廓。坐标以团子中心为原点，单位为 96 DPI 下的像素。
internal static class DangoArt
{
    // 从顶点沿右半边走到底部，每行控制一段三次贝塞尔曲线，左半边镜像生成。
    static readonly float[] Ball = {
        0, -19.5f,
        14, -19.5f, 25, -8.5f, 25, 5,
        25, 10.5f, 22.5f, 14.125f, 18.125f, 16.375f,
        13.75f, 18.625f, 7.5f, 19.5f, 0, 19.5f
    };
    static readonly float[] Side = {
        0, -21,
        13, -21, 23, -10, 23, 3,
        23, 9, 20.75f, 13.5f, 16.75f, 16.5f,
        12.75f, 19.5f, 7, 21, 0, 21
    };
    static readonly float[] Top = {
        0, -25,
        15, -25, 24, -14, 24, -3,
        24, 3, 21.75f, 8, 17.625f, 11.5f,
        13.5f, 15, 7.5f, 17, 0, 17
    };
    static readonly float[] Floor = {
        0, -15.5f,
        15, -15.5f, 27, -3, 27, 11,
        27, 16.5f, 24, 19.5f, 18.5f, 19.5f,
        12, 19.5f, 6, 19.5f, 0, 19.5f
    };

    // side 为 1 贴左，-1 贴右。三种贴合权重总和不超过 1，余下权重为球形。
    internal static GraphicsPath Body(float side, float top, float floor)
    {
        float lateral = Math.Abs(side), free = 1 - lateral - top - floor;
        float offset = -6 * side;
        var points = new PointF[Ball.Length - 1];
        for (int i = 0; i < Ball.Length; i += 2) {
            float x = Ball[i] * free + Side[i] * lateral + Top[i] * top + Floor[i] * floor;
            float y = Ball[i+1] * free + Side[i+1] * lateral + Top[i+1] * top + Floor[i+1] * floor;
            points[i/2] = new PointF(offset + x, y);
            points[points.Length - 1 - i/2] = new PointF(offset - x, y);
        }
        var path = new GraphicsPath();
        path.AddBeziers(points);
        path.CloseFigure();
        return path;
    }

    static Color Blend(Color color, Color tint, float amount)
    {
        return Color.FromArgb(
            (int)(color.R+(tint.R-color.R)*amount),
            (int)(color.G+(tint.G-color.G)*amount),
            (int)(color.B+(tint.B-color.B)*amount));
    }

    static byte[] IconFrame(int size, Color body, Color outline, Color eyes)
    {
        int samples = size <= 32 ? 8 : size < 128 ? 4 : 2;
        float rim = Math.Max(.95f, size*.033f);
        float scale = (size-rim-.65f)/50f;
        float center = size*.5f;
        // 低分辨率单独调整眼距、笔画和高度，让两只眼睛都能落到实像素上。
        float width = Math.Max(1.65f, size*.059f);
        float gap = size <= 24 ? size*.125f : (float)Math.Round(size*.117f);
        float half = size*.064f;
        float y = center-size*.018f;
        using (var large = new Bitmap(size*samples, size*samples, PixelFormat.Format32bppPArgb))
        using (var frame = new Bitmap(size, size, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(large))
            using (var path = Body(0, 0, 0))
            using (var fill = new LinearGradientBrush(new PointF(-7,-21),new PointF(5,21),body,body))
            using (var edge = new Pen(Blend(outline,eyes,.28f), rim / scale))
            using (var eye = new Pen(eyes, width)) {
                // 只在顶部受光处和底部投影处调色，脸部保持主题原色。
                fill.InterpolationColors = new ColorBlend {
                    Colors = new[] { Blend(body,Color.White,.39f), body, body,
                                     Blend(body,Color.Black,.14f) },
                    Positions = new[] { 0f, .42f, .66f, 1f }
                };
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.ScaleTransform(samples, samples);
                GraphicsState state = g.Save();
                g.TranslateTransform(center,center);
                g.ScaleTransform(scale,scale*.98f);
                g.FillPath(fill,path);
                g.DrawPath(edge,path);
                g.Restore(state);
                eye.StartCap = eye.EndCap = LineCap.Round;
                g.DrawLine(eye,center-gap,y-half,center-gap,y+half);
                g.DrawLine(eye,center+gap,y-half,center+gap,y+half);
            }
            using (var g = Graphics.FromImage(frame)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(large, new Rectangle(0, 0, size, size));
            }
            if (size <= 64) return DibFrame(frame);
            using (var png = new MemoryStream()) {
                frame.Save(png, ImageFormat.Png);
                return png.ToArray();
            }
        }
    }

    // .NET Framework 的 Icon.ToBitmap 读取小图标时按 DIB 解析。
    // 图标的位图自下而上排列，紧随其后的是每行按 32 位对齐的单色透明蒙版。
    static byte[] DibFrame(Bitmap frame)
    {
        int n = frame.Width, stride = n * 4, maskStride = (n + 31) / 32 * 4;
        const int header = 40;
        int mask = header + n * stride;
        var bytes = new byte[mask + n * maskStride];
        using (var writer = new BinaryWriter(new MemoryStream(bytes))) {
            writer.Write(header);
            writer.Write(n);
            writer.Write(2*n);
            writer.Write((ushort)1);
            writer.Write((ushort)32);
        }
        var pixels = frame.LockBits(new Rectangle(0, 0, n, n), ImageLockMode.ReadOnly, frame.PixelFormat);
        try {
            for (int y = 0; y < n; y++) {
                int offset = header + y*stride;
                Marshal.Copy(pixels.Scan0 + (n-1-y)*pixels.Stride, bytes, offset, stride);
                for (int x = 0; x < n; x++)
                    if (bytes[offset + 4*x + 3] == 0)
                        bytes[mask + y*maskStride + x/8] |= (byte)(128 >> (x%8));
            }
        } finally { frame.UnlockBits(pixels); }
        return bytes;
    }

    // 图标对象自己持有图像数据和句柄。替换窗体图标后由调用方释放旧图标。
    internal static Icon CreateIcon(Color body, Color outline, Color eyes)
    {
#if DANGO_BUILD_ICON
        int[] sizes = { 16, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128, 256 };
#else
        int[] sizes = { 16, 20, 24, 28, 32, 40, 48, 64 };
#endif
        // 每次切换主题只分配一次完整 ICO 缓冲区，避免逐帧写入时反复扩容和复制。
        var frames = new byte[sizes.Length][];
        int offset = 6 + 16 * sizes.Length;
        int length = offset;
        for (int i = 0; i < sizes.Length; i++) {
            frames[i] = IconFrame(sizes[i], body, outline, eyes);
            length += frames[i].Length;
        }
        using (var stream = new MemoryStream(length))
        using (var writer = new BinaryWriter(stream)) {
            writer.Write((ushort)0);
            writer.Write((ushort)1);
            writer.Write((ushort)sizes.Length);
            for (int i = 0; i < sizes.Length; i++) {
                byte size = (byte)(sizes[i] % 256); // ICO 目录用 0 表示 256
                writer.Write(size);
                writer.Write(size);
                writer.Write((ushort)0);
                writer.Write((ushort)1);
                writer.Write((ushort)32);
                writer.Write(frames[i].Length);
                writer.Write(offset);
                offset += frames[i].Length;
            }
            foreach (byte[] frame in frames) writer.Write(frame);
            stream.Position = 0;
            return new Icon(stream, 32, 32);
        }
    }

#if DANGO_BUILD_ICON
    // 仅在重新生成静态 EXE 图标时单独编译此文件，传入 /define:DANGO_BUILD_ICON。
    static void Main(string[] args)
    {
        using (var icon = CreateIcon(Color.FromArgb(185,220,172), Color.FromArgb(100,131,106), Color.FromArgb(38,59,49)))
        using (var file = File.Create(args[0])) icon.Save(file);
    }
#endif
}
