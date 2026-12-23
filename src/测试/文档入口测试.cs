// 以内存注册表、随机命名的专用管道和合成文件检查文档入口，不接触用户窗口。
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;

internal static class DocumentEntryChecks
{
    const BindingFlags Flags=BindingFlags.Static|BindingFlags.Public|BindingFlags.NonPublic;
    static void Check(bool ok,string message) { if (!ok) throw new Exception(message); }

    static void Main(string[] args)
    {
        var app=Assembly.Load(File.ReadAllBytes(args[0]));
        var register=app.GetType("MarkdownAssociation",true).GetMethod("Register",Flags);
        var entries=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        Action<string,string,string> add=(path,key,value)=>entries.Add(path+"|"+key,value);
        const string exe=@"D:\含空格 测试\团子备忘录.exe";
        register.Invoke(null,new object[]{exe,add});
        string name=entries[@"Software\Classes\Applications\团子备忘录.exe|FriendlyAppName"];
        string capabilities=entries[@"Software\RegisteredApplications|"+name];
        string id=entries[capabilities+@"\FileAssociations|.md"];
        const string command="\""+exe+"\" \"%1\"";
        Check(entries[@"Software\Classes\"+id+@"\shell\open\command|"]==command,"ProgID command");
        Check(entries[@"Software\Classes\Applications\团子备忘录.exe\shell\open\command|"]==command,"Open With command");
        Check(entries.ContainsKey(@"Software\Classes\.md\OpenWithProgids|"+id),"Open With list");
        Check(!entries.ContainsKey(@"Software\Classes\.md|"),"must not set a default handler");
        foreach(var entry in entries.Keys) Check(entry.IndexOf("UserChoice",StringComparison.OrdinalIgnoreCase)<0,"UserChoice");

        PipeChecks(app);
        TabChecks(app);
        Console.WriteLine("PASS document association, quoting, tab routing, duplicate paths, save-as and release");
    }

    static void PipeChecks(Assembly app)
    {
        var type=app.GetType("DocumentInstance",true);
        string key="DangoMemoTest."+Guid.NewGuid().ToString("N");
        var constructor=type.GetConstructor(BindingFlags.Instance|BindingFlags.NonPublic,null,
            new Type[]{typeof(string),typeof(Mutex)},null);
        string[] accepted=null;
        Func<string[],bool> receive=paths=>{accepted=paths;return true;};
        var forward=type.GetMethod("Forward",Flags);
        using(var gate=new Mutex())
        using(var instance=(IDisposable)constructor.Invoke(new object[]{key,gate})){
            var listen=(Task)type.GetMethod("Listen").Invoke(instance,new object[]{receive});
            var paths=new[]{@"D:\模拟 目录\一.MD",@"D:\资料\目录 二.md"};
            foreach(string bad in new[]{"relative.md", @"D:\bad.exe",@"C:\docs\test.md:stream"}){
                Check(!(bool)forward.Invoke(null,new object[]{key,new[]{bad}}),"reject "+bad);
                Check(accepted==null,"reject completely");
            }
            Check((bool)forward.Invoke(null,new object[]{key,paths}),"acknowledge");
            Check(accepted!=null&&accepted.Length==2&&accepted[0]==paths[0]&&accepted[1]==paths[1],"one batch");
            Check(!listen.IsFaulted,"listener still operating");
        }
    }

    static void Reject(Action action)
    {
        try {action();}
        catch(TargetInvocationException e){
            if (e.InnerException is InvalidOperationException||e.InnerException is IOException) return;
            throw;
        }
        throw new Exception("unexpected success");
    }

    static void TabChecks(Assembly app)
    {
        var type=app.GetType("DocumentTabs",true);
        var tabs=Activator.CreateInstance(type,true);
        var open=app.GetType("MarkdownFile",true).GetMethod("Open",Flags);
        var root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"tabs-"+Guid.NewGuid().ToString("N"));
        string a=Path.Combine(root,"第一份.md"),b=Path.Combine(root,"第二份.md"),c=Path.Combine(root,"新名字.md");
        Directory.CreateDirectory(root);
        try {
            File.WriteAllText(a,"first");File.WriteAllText(b,"second");
            var source=open.Invoke(null,new object[]{a});
            var first=(string)type.GetMethod("Add").Invoke(tabs,new[]{source});
            Reject(()=>type.GetMethod("Accept").Invoke(tabs,new object[]{b}));
            type.GetMethod("Offer").Invoke(tabs,new object[]{new[]{b}});
            type.GetMethod("Accept").Invoke(tabs,new object[]{b});
            Reject(()=>type.GetMethod("Accept").Invoke(tabs,new object[]{b}));
            var other=open.Invoke(null,new object[]{b});
            var second=(string)type.GetMethod("Add").Invoke(tabs,new[]{other});
            Func<string,string> find=path=>(string)type.GetMethod("Find").Invoke(tabs,new object[]{path});
            Check(first!=second&&find(a.ToUpperInvariant())==first&&find(b)==second,"case-insensitive tab lookup");
            Reject(()=>type.GetMethod("CheckTarget").Invoke(tabs,new object[]{first,b}));
            type.GetMethod("CheckTarget").Invoke(tabs,new object[]{first,c});
            var saved=source.GetType().GetMethod("SaveAs").Invoke(source,new object[]{c,"third"});
            type.GetMethod("Replace").Invoke(tabs,new object[]{first,saved});
            Check(find(a)==null&&find(c)==first&&find(b)==second,"rename isolated to one tab");
            type.GetMethod("Release").Invoke(tabs,new object[]{first});
            Reject(()=>type.GetMethod("Get").Invoke(tabs,new object[]{first}));
            Check(find(c)==null&&find(b)==second&&File.ReadAllText(b)=="second","release isolated to one tab");
            Check((string)type.GetMethod("RecentlyClosed").Invoke(tabs,null)==c,"reopen uses updated path");
            Check(type.GetMethod("RecentlyClosed").Invoke(tabs,null)==null,"reopen consumes history");
            type.GetMethod("Release").Invoke(tabs,new object[]{second});
            type.GetMethod("Add").Invoke(tabs,new[]{other});
            Check(type.GetMethod("RecentlyClosed").Invoke(tabs,null)==null,"skip tabs already opened again");
        } finally {
            foreach(var file in new[]{a,b,c})File.Delete(file);
            Directory.Delete(root);
        }
    }
}
