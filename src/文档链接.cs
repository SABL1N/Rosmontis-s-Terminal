using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;

// 外部文档中的链接只可指向本地盘。普通文件只在资源管理器中选中，避免执行文件或快捷方式。
internal static class DocumentLink
{
    const string Invalid="链接无效，请使用本地文件或目录。";
    static readonly Regex LocalPath=new Regex(@"\A[A-Za-z]:\\[^:*?""|<>\x00-\x1f]*\z");
    static readonly Regex Device=new Regex(@"\\(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³]) *(?:\.|\\|$)",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);

    public static string Fragment(string target)
    {
        string url=(target??"").Trim();
        if (url.Length>=2 && url[0]=='<' && url[url.Length-1]=='>') url=url.Substring(1,url.Length-2);
        int hash=url.IndexOf('#');
        return hash<0?null:url.Substring(hash+1);
    }

    static string Resolve(string document,string target)
    {
        string raw=(target??"").Trim();
        if (raw.Length>=2 && raw[0]=='<' && raw[raw.Length-1]=='>') raw=raw.Substring(1,raw.Length-2);
        int suffix=raw.IndexOfAny(new[]{'#','?'});
        if (suffix>=0) raw=raw.Substring(0,suffix);
        // 在解码前去除片段和查询，保留文件名中用 %23 表示的井号。
        bool fileUri=raw.StartsWith("file:///",StringComparison.OrdinalIgnoreCase);
        string path=Uri.UnescapeDataString(fileUri?raw.Substring(8):raw).Replace('/','\\');
        if (String.IsNullOrWhiteSpace(path)) throw new InvalidOperationException(Invalid);
        if (!fileUri && !Path.IsPathRooted(path)) path=Path.Combine(Path.GetDirectoryName(document),path);
        if (!LocalPath.IsMatch(path) || Device.IsMatch(path)) throw new InvalidOperationException(Invalid);
        var drive=new DriveInfo(path.Substring(0,1)).DriveType;
        if (drive!=DriveType.Fixed && drive!=DriveType.Removable && drive!=DriveType.CDRom && drive!=DriveType.Ram)
            throw new InvalidOperationException(Invalid);
        string full=Path.GetFullPath(path);
        if (!LocalPath.IsMatch(full) || Device.IsMatch(full)) throw new InvalidOperationException(Invalid);
        return full.Length==3?full:full.TrimEnd('\\');
    }

    static bool IsDirectory(string path)
    {
        // 父目录也可能通过联接或符号链接指向网络位置。
        for (int start=3;;) {
            int end=path.IndexOf('\\',start);
            var attributes=File.GetAttributes(end<0?path:path.Substring(0,end));
            if ((attributes & FileAttributes.ReparsePoint)!=0)
                throw new InvalidOperationException("不支持通过链接目录或符号链接打开文件。");
            if (end<0) return (attributes & FileAttributes.Directory)!=0;
            start=end+1;
        }
    }

    public static void Open(string document,string target,Action<string> openMarkdown,Action<ProcessStartInfo> explore=null)
    {
        try {
            string path=Resolve(document,target);
            bool folder=IsDirectory(path);
            if (!folder && String.Equals(Path.GetExtension(path),".md",StringComparison.OrdinalIgnoreCase)) {
                openMarkdown(path);
                return;
            }
            string explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
            string args=path.Length==3?path:(folder?"":"/select,")+"\""+path+"\"";
            var info=new ProcessStartInfo(explorer,args) {UseShellExecute=false};
            if (explore!=null) explore(info);
            else using (Process.Start(info)) {}
        } catch (Exception ex) {
            if (ex is FileNotFoundException || ex is DirectoryNotFoundException)
                throw new IOException("找不到链接指向的文件或目录。",ex);
            if (ex is UnauthorizedAccessException || ex is System.Security.SecurityException)
                throw new IOException("没有权限访问该位置。",ex);
            if (ex is ArgumentException || ex is NotSupportedException || ex is UriFormatException)
                throw new IOException(Invalid,ex);
            if (ex is IOException || ex is Win32Exception)
                throw new IOException("无法打开链接，请检查文件路径。",ex);
            throw;
        }
    }
}
