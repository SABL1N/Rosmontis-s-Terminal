using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

// 仅本机记录每个数据文件的备份目录与清理清单，设置不会随 JSON 导入或导出。
internal sealed class DailyBackup
{
    const string Settings = @"HKEY_CURRENT_USER\Software\" + Program.StorageId + @"\DailyBackup";
    const int Keep = 7;
    static readonly Regex Record = new Regex(@"\A([0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{12})\|([A-Za-z0-9+/]{43}=)\z");
    readonly string source, key, prefix;
    string pendingHistory;
    DateTime savedDay;

    public string DirectoryPath { get; private set; }
    public string HistoryDirectory { get; private set; }
    public string Warning { get; private set; }

    public DailyBackup(string file)
    {
        source = file;
        string name = Path.GetFileNameWithoutExtension(file);
        prefix = (name.Length > 32 ? Program.Name : name) + "_";
        DirectoryPath = "";
        try {
            key = Id(file);
            DirectoryPath = Read(key);
            HistoryDirectory = DirectoryPath == "" ? Read(key + "_last") : DirectoryPath;
        } catch (Exception) { Warning = "无法读取自动备份设置"; }
    }

    static string Read(string name)
    {
        return Registry.GetValue(Settings, name, null) as string ?? "";
    }

    static void Write(string name, string value)
    {
        Registry.SetValue(Settings, name, value, RegistryValueKind.String);
    }

    static string Id(string path)
    {
        using (var stream = new MemoryStream(Encoding.UTF8.GetBytes(path.ToUpperInvariant())))
            return MemoStore.Stamp(stream);
    }

    public void SetDirectory(string directory)
    {
        string path = String.IsNullOrEmpty(directory) ? "" : Path.GetFullPath(directory);
        if (path != "" && !Directory.Exists(path)) throw new IOException("备份目录不可用");
        try {
            if (path == "" && DirectoryPath != "") Write(key + "_last", DirectoryPath);
            Write(key, path);
        }
        catch (Exception e) { throw new IOException("无法保存自动备份设置", e); }
        DirectoryPath = path;
        if (path != "") HistoryDirectory = path;
        pendingHistory = null;
        savedDay = default(DateTime);
        Warning = null;
    }

    // 仅在主文件提交成功后调用。直接保存同一份 JSON，不解密或重新序列化账密。
    public void AfterSave(string json, DateTime today)
    {
        if (DirectoryPath == "" || savedDay == today) return;
        try {
            if (!Directory.Exists(DirectoryPath)) throw new DirectoryNotFoundException();
            string historyKey = Id(source + "\0" + DirectoryPath);
            string date = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            // 已写文件但未记入清单时，先重试上次提交，避免每次保存都生成新副本。
            if (pendingHistory != null) {
                Write(historyKey, pendingHistory);
                pendingHistory = null;
            }
            var entries = new List<string>();
            bool exists = false;
            foreach (string line in Read(historyKey).Split('\n')) {
                if (!Record.IsMatch(line)) continue;
                entries.Add(line);
                if (line.StartsWith(date + "_", StringComparison.Ordinal)) exists = true;
            }
            if (!exists) {
                string token = date + "_" + Guid.NewGuid().ToString("N").Substring(0, 12);
                string stamp = MemoStore.Save(FileName(token), json);
                entries.Add(token + "|" + stamp);
                pendingHistory = String.Join("\n", entries);
                Write(historyKey, pendingHistory);
                pendingHistory = null;
            }
            // 先记录新文件，再尝试清理。权限不足时保留清单，下次保存只重试清理。
            if (entries.Count > Keep) {
                int remove = entries.Count - Keep;
                for (int i = 0; i < remove; i++) RemoveOwned(entries[i]);
                entries.RemoveRange(0, remove);
                Write(historyKey, String.Join("\n", entries));
            }
            savedDay = today;
            Warning = null;
        } catch (Exception) {
            Warning = "自动备份或清理失败，下次保存时重试";
        }
    }

    string FileName(string token)
    {
        return Path.Combine(DirectoryPath, prefix + token + ".json");
    }

    internal sealed class Snapshot
    {
        public string token;
        public string time;
        public int count;
    }

    // 只接受当前数据文件清单内的标识，拒绝输入路径、符号链接和已被替换的快照。
    IEnumerable<Match> Entries()
    {
        if (String.IsNullOrEmpty(HistoryDirectory)) yield break;
        if (!Directory.Exists(HistoryDirectory)) throw new IOException("备份目录不可用");
        string history = pendingHistory ?? Read(Id(source + "\0" + HistoryDirectory));
        var entries = history.Split('\n');
        for (int i = entries.Length - 1; i >= 0; --i) {
            var match = Record.Match(entries[i]);
            if (match.Success) yield return match;
        }
    }

    string ReadVerified(Match row, out Snapshot info)
    {
        string token = row.Groups[1].Value;
        string file = Path.Combine(HistoryDirectory, prefix + token + ".json");
        var metadata = new FileInfo(file);
        if (!metadata.Exists || (metadata.Attributes & FileAttributes.ReparsePoint) != 0)
            throw new IOException("备份文件已移动或不可用。");
        int count;
        string stamp;
        string raw = MemoStore.Load(file, false, out stamp, out count);
        if (stamp != row.Groups[2].Value) throw new IOException("备份已被修改，无法恢复。");
        info = new Snapshot {token=token, count=count,
            time=metadata.LastWriteTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)};
        return raw;
    }

    public List<Snapshot> History()
    {
        var list = new List<Snapshot>();
        foreach (var row in Entries()) {
            Snapshot info;
            try { ReadVerified(row, out info); }
            catch (Exception e) {
                if (!(e is IOException || e is InvalidDataException || e is UnauthorizedAccessException)) throw;
                info = new Snapshot {token=row.Groups[1].Value, time=row.Groups[1].Value.Substring(0,10), count=0};
            }
            list.Add(info);
        }
        return list;
    }

    public string ReadSnapshot(string token)
    {
        foreach (var row in Entries()) {
            Snapshot info;
            if (row.Groups[1].Value == token) return ReadVerified(row, out info);
        }
        throw new IOException("未找到这份备份，请重新选择。");
    }

    // 不扫描目录。只删除本机清单内、未改动且不是链接的备份。
    void RemoveOwned(string entry)
    {
        var record = Record.Match(entry);
        string file = FileName(record.Groups[1].Value);
        if (String.Equals(file, source, StringComparison.OrdinalIgnoreCase)) return;
        try {
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) return;
            using (var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Delete))
                if (MemoStore.Stamp(stream) == record.Groups[2].Value) File.Delete(file);
        } catch (FileNotFoundException) { }
    }
}
