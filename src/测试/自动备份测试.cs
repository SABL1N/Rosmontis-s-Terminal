using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Win32;

// 与存储模块一起编译，注册表操作留在内存中。
internal static class Registry {
    public static Dictionary<string,string> keys=new Dictionary<string,string>();
    public static bool failWrites;
    public static object GetValue(string key,string name,object fallback){
        string value;
        return keys.TryGetValue(key+"/"+name,out value) ? value : fallback;
    }
    public static void SetValue(string key,string name,object value,RegistryValueKind kind){
        if(failWrites)throw new IOException("synthetic failure");
        keys[key+"/"+name]=(string)value;
    }
}
internal static class Program {
    public const string StorageId="SyntheticAutoBackupQA";
    public const string Name="团子备忘录";
    static int count;
    static void Check(bool ok,string message) {
        if(!ok)throw new Exception(message);
        count++;
    }
    const string data="{\"format\":\"shinian\",\"version\":1,\"activeId\":\"one\",\"projects\":[{\"id\":\"one\",\"name\":\"合成测试\",\"items\":[],\"draft\":\"\",\"target\":\"inbox\"}],\"prompts\":[],\"trash\":[],\"vaultLock\":\"lock1:synthetic\",\"credentials\":[{\"id\":\"test-cred\",\"box\":\"dpapi2:synthetic\"}]}";
    static void Main(){
        string baseDir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"test-"+Guid.NewGuid().ToString("N").Substring(0,8));
        Directory.CreateDirectory(baseDir);
        string a=Path.Combine(baseDir,"A.json"), b=Path.Combine(baseDir,"B.json");
        string directory=Path.Combine(baseDir,"backups");
        Directory.CreateDirectory(directory);
        Registry.SetValue(@"HKEY_CURRENT_USER\Software\"+StorageId,"DataFile",a,RegistryValueKind.String);
        File.WriteAllText(a,data);
        var store=new MemoStore();
        Check(store.Read()==data,"input");
        store.Write(data);
        Check(store.Backup.DirectoryPath=="" && !Directory.GetFiles(directory).Any(),"default off");
        store.SetBackup(directory);
        string draft=data.Insert(1,"\"pendingEdit\":{\"text\":\"未保存内容\"},");
        store.Write(draft);
        Check(!Directory.GetFiles(directory).Any()&&File.ReadAllText(a)==draft,"crash recovery draft excluded from history");
        store.Write(data);
        string first=Directory.GetFiles(directory).Single();
        Check(File.ReadAllText(first)==data && store.Backup.Warning==null,"unchanged ciphertext");
        var restarted=new MemoStore();
        Check(restarted.Read()==data && restarted.Backup.DirectoryPath==directory,"persistence");
        restarted.Write(data+" ");
        Check(Directory.GetFiles(directory).Length==1 && File.ReadAllText(first)==data,"once across sessions");
        restarted.Export(Path.Combine(baseDir,"manual.json"),data);
        restarted.MoveTo(b,data);
        Check(restarted.Backup.DirectoryPath=="","new file isolated");
        restarted.SetBackup(directory);
        restarted.Write(data);
        restarted.ReadCandidate(a,true);restarted.FinishOpen(true);
        Check(restarted.PathName==a&&restarted.Backup.DirectoryPath==directory,"switch back");
        string manual=Path.Combine(directory,"A_2025-01-01_aabbccdd1234.json");
        File.WriteAllText(manual,data);
        string main=File.ReadAllText(a);
        for(int i=1;i<=7;i++) restarted.Backup.AfterSave(data,DateTime.Today.AddDays(i));
        Check(restarted.Backup.Warning==null && !File.Exists(first),"prune first");
        Check(Directory.GetFiles(directory,"A_*.json").Length==8 && File.Exists(manual),"keep seven + manual");
        Check(Directory.GetFiles(directory,"B_*.json").Length==1,"other source retained");
        Check(File.ReadAllText(a)==main,"master untouched");
        var history=restarted.BackupHistory();
        Check(history.Count==7&&history.All(s=>s.count==1)&&history[0].time.Length==16,"history metadata");
        Check(history[0].token.StartsWith(DateTime.Today.AddDays(7).ToString("yyyy-MM-dd")),"newest first");
        var destination=Path.Combine(baseDir,"new.json");
        bool blocked=false;
        try { restarted.RestoreCopy("..\\A.json",destination); }
        catch(IOException) {blocked=true;}
        Check(blocked&&!File.Exists(destination),"history IDs only");
        blocked=false;
        try { restarted.RestoreCopy(history[0].token,b); }
        catch(IOException) {blocked=true;}
        Check(blocked&&File.ReadAllText(b)==data,"restore cannot overwrite existing file");
        Check(restarted.RestoreCopy(history[0].token,destination)==data&&restarted.PathName==a,"restore waits for frontend");
        restarted.FinishOpen(true);
        Check(restarted.PathName==destination&&File.ReadAllText(destination)==data,"switched to new copy");
        restarted.Write(data+"  ");
        Check(File.ReadAllText(a)==main&&File.ReadAllText(destination)==data+"  ","isolated restored file");
        restarted.ReadCandidate(a,true);restarted.FinishOpen(true);
        Check(restarted.BackupHistory().All(s=>s.count==1),"backup files unchanged");
        string second=Directory.GetFiles(directory,"A_*.json").Where(file=>file!=manual).OrderBy(x=>x).First();
        File.AppendAllText(second," ");
        blocked=false;
        try { restarted.RestoreCopy(history.Last().token,Path.Combine(baseDir,"invalid.json")); }
        catch(IOException) {blocked=true;}
        Check(blocked&&restarted.BackupHistory().Last().count==0,"revalidate modified backup before restore");
        restarted.Backup.AfterSave(data,DateTime.Today.AddDays(8));
        Check(File.Exists(second),"modified backup retained");
        var different=Path.Combine(baseDir,"other");
        Directory.CreateDirectory(different);
        restarted.SetBackup(different);
        Directory.Move(different,different+"_offline");
        restarted.Write(data+"  ");
        Check(File.ReadAllText(a)==data+"  " && restarted.Backup.Warning!=null,"failed backup cannot block primary");
        Directory.Move(different+"_offline",different);
        restarted.Write(data+"   ");
        Check(restarted.Backup.Warning==null && Directory.GetFiles(different).Length==1,"retry");
        Registry.failWrites=true;
        for (int i=0;i<4;i++) restarted.Backup.AfterSave(data,DateTime.Today.AddDays(1));
        Check(restarted.Backup.Warning!=null && Directory.GetFiles(different).Length==2,"metadata failure avoids repeated copies");
        Registry.failWrites=false;
        restarted.Backup.AfterSave(data,DateTime.Today.AddDays(1));
        Check(restarted.Backup.Warning==null && Directory.GetFiles(different).Length==2,"metadata recovers");
        restarted.SetBackup("");
        restarted.Backup.AfterSave(data,DateTime.Today.AddDays(2));
        Check(Directory.GetFiles(different).Length==2 && new MemoStore().Backup.DirectoryPath=="","disable persists");
        Check(new MemoStore().BackupHistory().Count==2,"turning off automatic backups keeps restore access");
        blocked=false;
        try { restarted.RecoverTo(a,data); }
        catch (IOException) { blocked=true; }
        Check(blocked&&File.ReadAllText(a)==data+"   ","recovery cannot overwrite the failed file");
        var rescue=Path.Combine(baseDir,"rescue.json");
        restarted.RecoverTo(rescue,data);
        Check(restarted.PathName==rescue&&File.ReadAllText(rescue)==data,"recovery uses a fresh destination");
        Console.WriteLine("Daily backup checks passed: "+count);
    }
}
