using System;
using System.IO;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal sealed class MarkdownConflictException : IOException
{
    internal MarkdownConflictException() : base("原文件已被修改、移动或删除。请另存当前内容，或重新打开文件。") {}
}

// 每次读取和保存都返回独立快照。文本在编辑器中使用 LF，编码和原换行只在文件层处理。
internal sealed class MarkdownFile
{
    const int MaxBytes = 16 * 1024 * 1024;
    const string TooLarge = "文档不能超过 16 MiB。";
    static readonly Encoding Utf8 = new UTF8Encoding(false,true);
    static readonly Encoding[] WithBom = {
        // UTF-32 LE 的前两个字节也是 UTF-16 LE 的标记，先检查长标记。
        new UTF32Encoding(false,true,true), new UTF32Encoding(true,true,true),
        new UnicodeEncoding(false,true,true), new UnicodeEncoding(true,true,true),
        new UTF8Encoding(true,true)
    };
    static readonly Regex Device = new Regex(@"(?:^|\\)(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³]) *(?:\.|\\|$)",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    readonly Encoding encoding;
    readonly string stamp;
    readonly LineBreaks breaks;
    public string FilePath { get; private set; }
    public string Text { get; private set; }
    public bool ReadOnly { get; private set; }
    public string NewlineName { get { return breaks.Name; } }
    public string EncodingName {
        get {
            switch (encoding.CodePage) {
                case 1200: return "UTF-16 LE";
                case 1201: return "UTF-16 BE";
                case 12000: return "UTF-32 LE";
                case 12001: return "UTF-32 BE";
                case 54936: return "GB18030";
                default: return encoding==Utf8 ? "UTF-8" : "UTF-8 BOM";
            }
        }
    }

    MarkdownFile(string file, string raw, Encoding codec, string fingerprint, bool readOnly, LineBreaks previous=null)
    {
        FilePath = file;
        Text = Normalize(raw);
        encoding = codec;
        stamp = fingerprint;
        breaks = new LineBreaks(raw,previous);
        ReadOnly = readOnly;
    }

    // 编辑器已持有正文和撤销栈，桌面端仅在恢复混合换行时需要上次的全文。
    // 返回独立元数据快照，初次打开时仍可把原快照交给 WebView。
    internal MarkdownFile ForTracking()
    {
        if (Text==null || breaks.IsMixed) return this;
        var metadata=(MarkdownFile)MemberwiseClone();
        metadata.Text=null;
        return metadata;
    }

    static string Normalize(string text)
    {
        if (text==null || text.IndexOf('\0')>=0) throw new InvalidDataException("文档包含空字符，请检查文件类型和编码。");
        return text.IndexOf('\r')<0 ? text : text.Replace("\r\n","\n").Replace('\r','\n');
    }

    internal static string ValidatePath(string path)
    {
        string file;
        try { file = Path.GetFullPath(path); }
        catch (Exception e) {
            if (!(e is ArgumentException || e is NotSupportedException || IsFileError(e))) throw;
            throw new IOException("文档路径无效，请检查文件名或位置。",e);
        }
        if (!string.Equals(Path.GetExtension(file),".md",StringComparison.OrdinalIgnoreCase) ||
            file.StartsWith(@"\\?\") || file.StartsWith(@"\\.\") || file.IndexOf(':',2)>=0 || Device.IsMatch(file))
            throw new IOException("请选择有效的 .md 文件。");
        return file;
    }

    static bool IsFileError(Exception e)
    {
        return e is IOException || e is UnauthorizedAccessException || e is SecurityException;
    }

    static bool Protected(string file)
    {
        // 替换符号链接会删除链接本身，故只允许另存到普通文件。
        return (File.GetAttributes(file)&(FileAttributes.ReadOnly|FileAttributes.ReparsePoint))!=0;
    }

    static string Stamp(Stream input)
    {
        using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(input));
    }

    static string Stamp(byte[] bytes)
    {
        using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(bytes));
    }

    static string Decode(byte[] bytes, out Encoding codec)
    {
        foreach (var candidate in WithBom) {
            var bom = candidate.GetPreamble();
            if (bytes.Length<bom.Length) continue;
            int i = 0;
            while (i<bom.Length && bytes[i]==bom[i]) i++;
            if (i!=bom.Length) continue;
            codec = candidate;
            return codec.GetString(bytes,i,bytes.Length-i);
        }
        codec = Utf8;
        try { return codec.GetString(bytes); }
        catch (DecoderFallbackException) {
            // 只有无 BOM 且不是 UTF-8 的文件才尝试中文旧编码。拒绝不可逆的解码结果。
            codec = Encoding.GetEncoding(54936,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback);
            string text = codec.GetString(bytes);
            byte[] copy = codec.GetBytes(text);
            if (copy.Length!=bytes.Length) throw new DecoderFallbackException();
            for (int i=0;i<bytes.Length;i++) if (copy[i]!=bytes[i]) throw new DecoderFallbackException();
            return text;
        }
    }

    public static MarkdownFile Open(string path)
    {
        string file = ValidatePath(path);
        try {
            byte[] bytes;
            bool readOnly;
            using (var input = File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                if (input.Length>MaxBytes) throw new InvalidDataException(TooLarge);
                readOnly = Protected(file);
                bytes = new byte[(int)input.Length];
                for (int pos=0;pos<bytes.Length;) {
                    int count = input.Read(bytes,pos,bytes.Length-pos);
                    if (count==0) throw new EndOfStreamException();
                    pos += count;
                }
            }
            Encoding codec;
            string raw = Decode(bytes,out codec);
            return new MarkdownFile(file,raw,codec,Stamp(bytes),readOnly);
        } catch (ArgumentException e) {
            if (!(e is DecoderFallbackException || e is EncoderFallbackException)) throw;
            throw new InvalidDataException("无法识别文档编码，请先转换为 UTF-8。",e);
        } catch (Exception e) {
            if (e is FileNotFoundException || e is DirectoryNotFoundException)
                throw new FileNotFoundException("找不到文档，请检查位置。",file,e);
            if (!IsFileError(e)) throw;
            throw new IOException("无法打开文档，请检查权限或文件占用。",e);
        }
    }

    // 只校验当前标签。时间戳和文件长度都可能被保留，仍按原始字节比较。
    // 探测不改变保存基线，用户确认重新加载时才替换快照。
    public bool MatchesDisk()
    {
        try {
            using (var input=File.Open(FilePath,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)) {
                if (input.Length>MaxBytes) throw new InvalidDataException(TooLarge);
                return ReadOnly==Protected(FilePath) && Stamp(input)==stamp;
            }
        } catch (Exception e) {
            if (!IsFileError(e)) throw;
            throw new IOException("无法读取原文件，请检查文件位置或占用情况。",e);
        }
    }

    public MarkdownFile Save(string text)
    {
        return Write(FilePath,text,true);
    }

    // 只有用户经系统对话框选定的其他路径可以覆盖。回到原路径时仍然检查版本。
    public MarkdownFile SaveAs(string path, string text)
    {
        string file = ValidatePath(path);
        return string.Equals(file,FilePath,StringComparison.OrdinalIgnoreCase) ? Save(text) : Write(file,text,false);
    }

    MarkdownFile Write(string file, string text, bool original)
    {
        string temp = Path.Combine(Path.GetDirectoryName(file),".dango-"+Guid.NewGuid().ToString("N")+".tmp");
        bool created = false;
        try {
            if (text!=null && text.Length>MaxBytes) throw new InvalidDataException(TooLarge);
            string raw = breaks.Restore(Text,Normalize(text));
            byte[] bom = encoding.GetPreamble();
            int size = encoding.GetByteCount(raw);
            if (size>MaxBytes-bom.Length) throw new InvalidDataException(TooLarge);
            bool exists = original || File.Exists(file);
            if (exists && Protected(file)) throw new UnauthorizedAccessException();

            // 只编码一次，用实际写出的字节计算新指纹，避免回读临时文件。
            byte[] bytes = new byte[size+bom.Length];
            bom.CopyTo(bytes,0);
            encoding.GetBytes(raw,0,raw.Length,bytes,bom.Length);
            string next = Stamp(bytes);
            var saved = new MarkdownFile(file,raw,encoding,next,false,breaks);
            // 内容未变时只检查冲突。写入使用同目录临时文件，不直接截断原文。
            if (!original || next!=stamp) {
                using (var output = new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    created = true;
                    output.Write(bytes,0,bytes.Length);
                    output.Flush(true);
                }
            }
            if (original) {
                using (var current = File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)) {
                    if (current.Length>MaxBytes || Stamp(current)!=stamp) throw new MarkdownConflictException();
                    if (next==stamp) return saved;
                    File.Replace(temp,file,null);
                }
            } else if (exists) File.Replace(temp,file,null);
            else File.Move(temp,file);
            created = false;
            return saved;
        } catch (MarkdownConflictException) { throw; }
        catch (EncoderFallbackException e) {
            throw new InvalidDataException("内容无法用原编码保存，请检查特殊字符。",e);
        } catch (UnauthorizedAccessException e) {
            throw new IOException("文件只读或没有写入权限，请另存到其他位置。",e);
        } catch (Exception e) {
            if (original && (e is FileNotFoundException || e is DirectoryNotFoundException))
                throw new MarkdownConflictException();
            if (!IsFileError(e)) throw;
            throw new IOException("无法保存文档，请检查权限、文件占用及磁盘空间，或另选位置。",e);
        } finally {
            if (created) {
                try { File.Delete(temp); }
                catch (Exception e) { if (!IsFileError(e)) throw; }
            }
        }
    }

    // 换行统一时只存一个类型。混合换行逐行记录，插入或删除行后仍保留未改动后缀的格式。
    sealed class LineBreaks
    {
        static readonly string[] Endings = {"\r\n","\n","\r"};
        readonly byte preferred;
        readonly byte[] mixed;
        public bool IsMixed { get { return mixed!=null; } }
        public string Name { get { return IsMixed ? "混合" : preferred==0 ? "CRLF" : preferred==1 ? "LF" : "CR"; } }

        static byte Kind(string raw,ref int i)
        {
            if (raw[i]=='\n') return 1;
            if (i+1<raw.Length && raw[i+1]=='\n') { i++; return 0; }
            return 2;
        }

        public LineBreaks(string raw,LineBreaks previous)
        {
            int[] counts = new int[3];
            int n = 0;
            for (int i=0;i<raw.Length;i++) {
                if (raw[i]!='\r' && raw[i]!='\n') continue;
                counts[Kind(raw,ref i)]++;
                n++;
            }
            if (n==0 && previous!=null) preferred=previous.preferred;
            for (byte type=1;type<3;type++) if (counts[type]>counts[preferred]) preferred=type;
            if (counts[preferred]==n) return;
            mixed = new byte[n];
            int index=0;
            for (int i=0;i<raw.Length;i++)
                if (raw[i]=='\n' || raw[i]=='\r') mixed[index++]=Kind(raw,ref i);
        }

        public string Restore(string previous,string text)
        {
            if (mixed==null) return preferred==1 ? text : text.Replace("\n",Endings[preferred]);
            int count=0;
            foreach (char c in text) if (c=='\n') count++;
            int tail=0;
            if (count!=mixed.Length) {
                int first=0,limit=Math.Min(previous.Length,text.Length);
                while (first<limit && previous[first]==text[first]) first++;
                for (int i=1;i<=limit-first && previous[previous.Length-i]==text[text.Length-i];i++)
                    if (text[text.Length-i]=='\n') tail++;
            }
            var result = new StringBuilder(text.Length);
            int row=0;
            foreach (char c in text) {
                if (c!='\n') { result.Append(c); continue; }
                int prior = row>=count-tail ? row+mixed.Length-count : row<mixed.Length-tail ? row : -1;
                byte kind = prior<0 ? preferred : mixed[prior];
                // 删除行文本后，两个原本独立的 CR 和 LF 不能合并为一次换行。
                if (kind==1 && result.Length>0 && result[result.Length-1]=='\r') kind=0;
                result.Append(Endings[kind]);
                row++;
            }
            return result.ToString();
        }
    }
}
