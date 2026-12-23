using System;
using System.Diagnostics;
using System.IO;

// 用模拟回调检查所有跳转，不打开窗口，不依赖当前用户的文档。
internal static class DocumentLinkChecks
{
    static string document,opened;
    static ProcessStartInfo explorer;
    static int checks;

    static void Check(bool ok,string message)
    {
        if (!ok) throw new Exception(message);
        checks++;
    }

    static void Follow(string target)
    {
        explorer=null;
        opened=null;
        DocumentLink.Open(document,target,path=>opened=path,info=>explorer=info);
    }

    static void Expect(string target,string path,bool select=false)
    {
        Follow(target);
        string args=path.Length==3?path:(select?"/select,":"")+"\""+path+"\"";
        Check(opened==null && explorer!=null && !explorer.UseShellExecute &&
            explorer.FileName==Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe") &&
            explorer.Arguments==args,"Unexpected Explorer arguments for "+target);
    }

    static void Reject(string target,string reason="链接无效")
    {
        try { Follow(target); }
        catch (Exception e) {
            Check((e is InvalidOperationException || e is IOException) && e.Message.Contains(reason) &&
                explorer==null && opened==null,"Unexpected result for "+target+" "+e);
            return;
        }
        throw new Exception("Unexpectedly accepted "+target);
    }

    static void Main()
    {
        string root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"links-"+Guid.NewGuid().ToString("N"));
        string docs=Path.Combine(root,@"项目\说明");
        string assets=Path.Combine(root,@"assets\目录 A");
        document=Path.Combine(docs,"示例.md");
        string readme=Path.Combine(assets,"教程.MD");
        string catalog=Path.Combine(assets,"清单 #1.json");
        string exe=Path.Combine(assets,"模拟.exe");
        string folder=Path.Combine(docs,"名称.md");
        string blend=Path.Combine(assets,"文件 (1), 文档.blend");
        Directory.CreateDirectory(folder);
        Directory.CreateDirectory(assets);
        try {
            foreach (string file in new[]{document,readme,catalog,exe,blend}) File.WriteAllText(file,"");
            Expect("../../assets/目录 A/",assets);
            Check(DocumentLink.Fragment("<./接口%23文档.md?version=1#部署-目录>")=="部署-目录","linked heading");
            Check(DocumentLink.Fragment("./接口%23文档.md")==null,"encoded file name");
            Expect(@"..\..\assets\目录 A",assets);
            Expect("../../assets/%E7%9B%AE%E5%BD%95%20A/",assets);
            Expect("<../../assets/目录 A/>",assets);
            Expect(assets,assets);
            Expect(new Uri(assets).AbsoluteUri,assets);
            Expect(".",docs);
            Expect("./名称.md",folder);
            Expect("../..",root);
            Expect(Path.GetPathRoot(root),Path.GetPathRoot(root));
            Expect("../../assets/目录%20A/清单%20%231.json?mode=raw#x",catalog,true);
            Expect(new Uri(catalog).AbsoluteUri,catalog,true);
            Expect("../../assets/目录 A/文件 (1), 文档.blend",blend,true);
            Expect("../../assets/目录 A/模拟.exe",exe,true);
            Follow("../../assets/目录%20A/教程.MD#章节");
            Check(opened==readme && explorer==null,"Markdown link");
            document=Path.Combine(assets,"另存为.md");
            Expect("./清单 %231.json",catalog,true);
            foreach (string target in new[]{null,"","#标题","?query","<>","https://example.org","file://server/share",
                "file:///relative","file:////server/share","data:text/plain,evil","shell:AppsFolder","javascript:alert(1)",
                "//server/share",@"\\server\share","%5C%5Cserver%5Cfolder",@"\\?\C:\Windows",@"\\.\PhysicalDrive0",
                "/absolute","C:relative","NUL","./con.txt","./lpt3","%43ONIN%24","./目录/COM1.test",
                "stream.md:alternate","stream.md%3Aalternate","bad%00name","a%22/test","a*","a%0A","x%7Cy"})
                Reject(target);
            Reject("missing.json","找不到");
            Reject("missing/readme.md","找不到");
            document=@"\\server\share\教程.md";
            Reject("a.md");
            Console.WriteLine("PASS Markdown local link checks: "+checks);
        } finally {
            foreach (string file in new[]{Path.Combine(docs,"示例.md"),readme,catalog,exe,blend}) File.Delete(file);
            foreach (string dir in new[]{folder,docs,Path.GetDirectoryName(docs),assets,Path.GetDirectoryName(assets),root})
                Directory.Delete(dir);
        }
    }
}
