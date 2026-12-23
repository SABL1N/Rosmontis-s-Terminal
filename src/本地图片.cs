using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

// 图片使用外部文件。虚拟地址只供编辑器和大图查看器读取，不启动服务，也不复制文件。
internal static class LocalImages
{
    internal const string Filter="图片文件|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp";
    const string Origin="https://memo-image.invalid/";
    const string Prefix=Origin+"local?path=";
    const string Headers="Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nAccess-Control-Allow-Origin: *";
    static readonly Regex Device=new Regex(@"\\(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³]) *(?:\.|\\|$)",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);

    static string Mime(string path)
    {
        switch (Path.GetExtension(path).ToLowerInvariant()) {
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".gif": return "image/gif";
            case ".webp": return "image/webp";
            case ".bmp": return "image/bmp";
            default: return null;
        }
    }

    // 只接受本地盘符的绝对路径。导入的文档也不能通过链接、共享路径或备用数据流访问其他资源。
    static FileInfo Resolve(string input)
    {
        try {
            if (String.IsNullOrEmpty(input) || !Regex.IsMatch(input,@"\A[A-Za-z]:[\\/][^:*?""|<>\x00-\x1f]+\z")) return null;
            var drive=new DriveInfo(input.Substring(0,1)).DriveType;
            if (drive!=DriveType.Fixed && drive!=DriveType.Removable && drive!=DriveType.CDRom && drive!=DriveType.Ram) return null;
            // Windows 可能把含有 ~ 的短文件名展开，校验和访问都使用展开后的路径。
            string path=Path.GetFullPath(input);
            if (!path.StartsWith(input.Substring(0,2)+"\\",StringComparison.OrdinalIgnoreCase) ||
                Device.IsMatch(path) || Mime(path)==null) return null;
            for (int i=path.IndexOf('\\',3);i>=0;i=path.IndexOf('\\',i+1))
                if ((File.GetAttributes(path.Substring(0,i)) & FileAttributes.ReparsePoint)!=0) return null;
            var file=new FileInfo(path);
            return file.Exists && (file.Attributes & FileAttributes.ReparsePoint)!=0 ? null : file;
        } catch (Exception) {return null;}
    }

    static bool MatchesHeader(FileStream stream)
    {
        byte[] h=new byte[12];
        if (stream.Read(h,0,h.Length)!=h.Length) return false;
        string tag=Encoding.ASCII.GetString(h);
        switch (Mime(stream.Name)) {
            case "image/png": return h[0]==0x89 && tag.Substring(1,7)=="PNG\r\n\x1a\n";
            case "image/jpeg": return h[0]==0xff && h[1]==0xd8 && h[2]==0xff;
            case "image/gif": return tag.Substring(0,6)=="GIF87a" || tag.Substring(0,6)=="GIF89a";
            case "image/webp": return tag.Substring(0,4)=="RIFF" && tag.Substring(8,4)=="WEBP";
            case "image/bmp": return h[0]=='B' && h[1]=='M' && h[6]==0 && h[7]==0 && h[8]==0 && h[9]==0;
            default: return false;
        }
    }

    internal static FileStream Open(string path)
    {
        var file=Resolve(path);
        if (file==null || !file.Exists) return null;
        FileStream stream=null;
        try {
            stream=file.Open(FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
            if (MatchesHeader(stream)) {
                stream.Position=0;
                return stream;
            }
        } catch (Exception) {}
        if (stream!=null) stream.Dispose();
        return null;
    }

    internal static string CheckSelection(string path)
    {
        using (var stream=Open(path)) {
            if (stream==null) throw new InvalidOperationException("无法读取图片，请选择本地的 PNG、JPEG、GIF、WebP 或 BMP 文件。");
            return stream.Name;
        }
    }
    internal static string Stamp(string path)
    {
        var file=Resolve(path);
        return file==null || !file.Exists ? null : file.Length+":"+file.LastWriteTimeUtc.Ticks;
    }
    internal static void ShowFolder(string path)
    {
        var file=Resolve(path);
        if (file==null || !file.Directory.Exists) throw new DirectoryNotFoundException("找不到图片所在的目录。");
        string args=file.Exists ? "/select,\""+file.FullName+"\"" : "\""+file.DirectoryName+"\"";
        string explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
        using (Process.Start(new ProcessStartInfo(explorer,args){UseShellExecute=false})) {}
    }

    internal static void Register(CoreWebView2 core)
    {
        core.AddWebResourceRequestedFilter(Origin+"*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested+=Serve;
    }
    static async void Serve(object sender,CoreWebView2WebResourceRequestedEventArgs e)
    {
        FileStream stream=null;
        try {
            using (e.GetDeferral()) {
                string uri=e.Request.Uri;
                if (e.ResourceContext==CoreWebView2WebResourceContext.Image && e.Request.Method=="GET" &&
                    uri.StartsWith(Prefix,StringComparison.Ordinal)) {
                    string path=Uri.UnescapeDataString(uri.Substring(Prefix.Length).Split('&')[0]);
                    stream=await Task.Run(()=>Open(path));
                }
                var env=((CoreWebView2)sender).Environment;
                e.Response=stream==null
                    ? env.CreateWebResourceResponse(null,404,"Not Found",Headers)
                    : env.CreateWebResourceResponse(stream,200,"OK",Headers+"\r\nContent-Type: "+Mime(stream.Name));
                // WebView2 在事件结束之后读取流，读取期间仍允许原图被移动、替换或删除。
                stream=null;
            }
        } catch (COMException) {} catch (InvalidOperationException) {}
        finally {if (stream!=null) stream.Dispose();}
    }
}
