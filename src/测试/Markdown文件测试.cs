// 与 Markdown文件.cs 一同编译。仅在测试 EXE 目录中创建独立的合成数据。
using System;
using System.IO;
using System.Linq;
using System.Text;

internal static class MarkdownFileChecks
{
    static readonly Encoding Utf8 = new UTF8Encoding(false,true);
    static int count;
    static string dir;
    static string At(string name) { return Path.Combine(dir,name); }
    static void Check(bool result,string name)
    {
        if (!result) throw new Exception(name);
        count++;
    }
    static void Throws<T>(Action action,string name) where T:Exception
    {
        try { action(); }
        catch (T) { count++; return; }
        throw new Exception("Expected "+typeof(T).Name+" for "+name);
    }
    static byte[] Bytes(string text,Encoding encoding)
    {
        return encoding.GetPreamble().Concat(encoding.GetBytes(text)).ToArray();
    }
    static void Codec(Encoding encoding,string label,string name)
    {
        string file=At(name+".MD"),copy=At(name+" 副本.md");
        string original="# 中文 😀\r\n\r\n- 测试\r\n正文 \t";
        string first=original.Replace("正文","正文 📌");
        string second=first+"\r\n";
        File.WriteAllBytes(file,Bytes(original,encoding));
        var doc=MarkdownFile.Open(file);
        Check(doc.MatchesDisk(),"initial disk snapshot");
        Check(doc.EncodingName==label && doc.NewlineName=="CRLF" && !doc.ReadOnly,label+" metadata");
        Check(doc.Text==original.Replace("\r\n","\n"),label+" normalized");
        var metadata=doc.ForTracking();
        Check(metadata.Text==null && metadata.MatchesDisk(),label+" uniform file drops native text");
        var stable=metadata.Save(doc.Text);
        Check(File.ReadAllBytes(file).SequenceEqual(Bytes(original,encoding)),label+" no edit");
        var saved=stable.Save(first.Replace("\r\n","\n"));
        Check(File.ReadAllBytes(file).SequenceEqual(Bytes(first,encoding)),label+" edited");
        Check(saved.Text==first.Replace("\r\n","\n") && doc.Text==original.Replace("\r\n","\n"),label+" snapshots");
        var final=saved.Save(second);
        Check(File.ReadAllBytes(file).SequenceEqual(Bytes(second,encoding)),label+" final newline");
        var other=final.SaveAs(copy,first);
        Check(other.FilePath==copy && final.FilePath==file && File.ReadAllBytes(copy).SequenceEqual(Bytes(first,encoding)),label+" save as");
        Check(File.ReadAllBytes(file).SequenceEqual(Bytes(second,encoding)),label+" original preserved");
        var reopened=MarkdownFile.Open(copy);
        Check(reopened.Text==other.Text && reopened.EncodingName==label,label+" reopen");
        reopened.Save("");
        Check(File.ReadAllBytes(copy).SequenceEqual(encoding.GetPreamble()),label+" clear document");
    }
    static void Endings()
    {
        var file=At("endings.md");
        foreach (string raw in new[]{"","\n","\r","\r\n","一\n二\n","一\r二","三\r\n四\n五\r六","😀\n中\r\n\r"}) {
            File.WriteAllText(file,raw,Utf8);
            var doc=MarkdownFile.Open(file);
            var tracked=doc.ForTracking();
            Check((tracked.Text!=null)==(doc.NewlineName=="混合"),"keep baseline only for mixed newlines");
            var saved=tracked.Save("前缀"+doc.Text);
            Check(File.ReadAllText(file,Utf8)=="前缀"+raw,"preserve line breaks");
            saved.Save(saved.Text);
            Check(File.ReadAllText(file,Utf8)=="前缀"+raw,"round-trip line breaks");
        }
        File.WriteAllText(file,"一\r\n二\n三\r四",Utf8);
        var mixed=MarkdownFile.Open(file);
        Check(mixed.NewlineName=="混合","mixed");
        var inserted=mixed.ForTracking().Save("一\n插入\n二\n三\n四");
        Check(File.ReadAllText(file)=="一\r\n插入\r\n二\n三\r四","insert");
        inserted.Save(mixed.Text);
        Check(File.ReadAllText(file)=="一\r\n二\n三\r四","delete");
        File.WriteAllText(file,"a\rb\nc",Utf8);
        var blank=MarkdownFile.Open(file).Save("a\n\nc");
        Check(blank.Text=="a\n\nc" && MarkdownFile.Open(file).Text==blank.Text,"adjacent CR and LF stay separate");
        File.WriteAllText(file,"1\n2",Utf8);
        MarkdownFile.Open(file).Save("1").Save("1\n2");
        Check(File.ReadAllText(file)=="1\n2","retain LF throughout edit session");
    }

    static void Conflicts()
    {
        var file=At("collision.md");
        File.WriteAllText(file,"1234",Utf8);
        var doc=MarkdownFile.Open(file);
        var time=File.GetLastWriteTimeUtc(file);
        File.WriteAllText(file,"5678",Utf8);
        File.SetLastWriteTimeUtc(file,time);
        Check(!doc.MatchesDisk(),"external change despite equal length and timestamp");
        Throws<MarkdownConflictException>(()=>doc.Save("edit"),"same length and timestamp");
        Throws<MarkdownConflictException>(()=>doc.Save(doc.Text),"unchanged after external write");
        Throws<MarkdownConflictException>(()=>doc.SaveAs(At("COLLISION.MD"),"edit"),"same path save as");
        Check(File.ReadAllText(file)=="5678","external version untouched");
        string moved=At("moved.md");
        File.Move(file,moved);
        Throws<IOException>(()=>doc.MatchesDisk(),"missing external document");
        Throws<MarkdownConflictException>(()=>doc.Save("edit"),"moved source");
        Check(!File.Exists(file),"no recreation after deletion");
        doc.SaveAs(At("copy.md"),"edit");
        Check(File.ReadAllText(At("copy.md"))=="edit","save as changed source");
        doc.SaveAs(moved,"confirmed");
        Check(File.ReadAllText(moved)=="confirmed","confirmed save as");
        var opened=MarkdownFile.Open(moved);
        using (var locked=File.Open(moved,FileMode.Open,FileAccess.Read,FileShare.None))
            Throws<IOException>(()=>opened.Save("blocked"),"locked file");
        File.SetAttributes(moved,FileAttributes.ReadOnly);
        try {
            var readOnly=MarkdownFile.Open(moved);
            Check(readOnly.ReadOnly,"read only metadata");
            Throws<IOException>(()=>readOnly.Save("blocked"),"read only");
            Throws<IOException>(()=>doc.SaveAs(moved,"blocked"),"read only save as");
            Check(!readOnly.SaveAs(At("new.md"),"copy").ReadOnly,"save read only as");
            Check(File.ReadAllText(moved)=="confirmed","failed writes leave original intact");
        } finally { File.SetAttributes(moved,FileAttributes.Normal); }
    }
    static void InvalidFiles()
    {
        string file=At("input.md");
        Throws<IOException>(()=>MarkdownFile.Open(At("missing.md")),"missing");
        Throws<IOException>(()=>MarkdownFile.Open(At("config.json")),"wrong extension");
        Throws<IOException>(()=>MarkdownFile.Open(At("NUL.md")),"reserved device");
        Throws<IOException>(()=>MarkdownFile.Open(At("x:ads.md")),"alternate stream");
        File.WriteAllBytes(file,new byte[]{0xef,0xbb,0xbf,0xff});
        Throws<InvalidDataException>(()=>MarkdownFile.Open(file),"invalid UTF-8 BOM");
        File.WriteAllBytes(file,new byte[]{0xff,0xfe,0x42});
        Throws<InvalidDataException>(()=>MarkdownFile.Open(file),"invalid UTF-16");
        File.WriteAllBytes(file,new byte[]{0xff});
        Throws<InvalidDataException>(()=>MarkdownFile.Open(file),"invalid bytes");
        File.WriteAllText(file,"\0binary",Utf8);
        Throws<InvalidDataException>(()=>MarkdownFile.Open(file),"binary");
        File.WriteAllText(file,"ok",Utf8);
        var doc=MarkdownFile.Open(file);
        File.SetLastWriteTimeUtc(file,DateTime.UtcNow.AddDays(-1));
        var unchanged=File.GetLastWriteTimeUtc(file);
        doc.Save(doc.Text);
        Check(File.GetLastWriteTimeUtc(file)==unchanged,"no timestamp change for identical save");
        Throws<IOException>(()=>doc.SaveAs(At("x.txt"),"no"),"save invalid extension");
        Throws<InvalidDataException>(()=>doc.Save("a\0b"),"embedded NUL");
        Throws<InvalidDataException>(()=>doc.Save("invalid\udc00"),"invalid surrogate");
        Throws<InvalidDataException>(()=>doc.Save(new string('文',6000000)),"oversize write");
        Check(File.ReadAllText(file)=="ok","failed encodes leave source intact");
        using (var stream=File.Create(file)) stream.SetLength(16*1024*1024+1);
        Throws<InvalidDataException>(()=>MarkdownFile.Open(file),"oversize read");
        Throws<MarkdownConflictException>(()=>doc.Save("other"),"oversized external change");
    }

    static int Main()
    {
        dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"md-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try {
            Codec(Utf8,"UTF-8","测试 文档");
            Codec(new UTF8Encoding(true,true),"UTF-8 BOM","utf8bom");
            Codec(new UnicodeEncoding(false,true,true),"UTF-16 LE","utf16le");
            Codec(new UnicodeEncoding(true,true,true),"UTF-16 BE","utf16be");
            Codec(new UTF32Encoding(false,true,true),"UTF-32 LE","utf32le");
            Codec(new UTF32Encoding(true,true,true),"UTF-32 BE","utf32be");
            Codec(Encoding.GetEncoding(54936),"GB18030","gb");
            Endings();
            Conflicts();
            InvalidFiles();
            Check(Directory.GetFiles(dir,"*.tmp").Length==0,"temporary files");
            Console.WriteLine("PASS Markdown file checks: "+count);
            return 0;
        } catch (Exception e) { Console.Error.WriteLine(e);return 1; }
        finally {
            foreach (var file in Directory.GetFiles(dir)) File.Delete(file);
            Directory.Delete(dir);
        }
    }
}
