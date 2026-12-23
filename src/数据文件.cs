// .NET Framework 4.8，引用 System.Web.Extensions.dll
using System;
using System.Collections.Generic;
using System.IO;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

internal sealed class MemoStore
{
    const string SettingsKey = @"HKEY_CURRENT_USER\Software\" + Program.StorageId;
    const string Conflict = "数据文件已被其他程序修改或移动。请先另存当前内容，再重新打开原文件。";
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly Regex Identifier = new Regex(@"\A[A-Za-z0-9_-]{1,120}\z", RegexOptions.CultureInvariant);
    // JS trim() 包括 U+FEFF，不包括 U+0085。两端在去重前必须得到相同的名称。
    static readonly char[] GroupTrim = ("\t\n\v\f\r \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005" +
        "\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF").ToCharArray();
    static readonly char[] GroupBreaks = { '\r', '\n', '\u0085', '\u2028', '\u2029' };
    static readonly Regex Literal = new Regex(
        @"\G(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)(?=[,}\] \r\n\t]|\z)",
        RegexOptions.CultureInvariant);
    readonly object gate = new object();
    readonly string defaultPath = JsonPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data.json"));
    string revision;
    string pendingPath, pendingStamp;
    bool loaded, expected;

    public string PathName { get; private set; }
    public DailyBackup Backup { get; private set; }

    public MemoStore()
    {
        string chosen = Registry.GetValue(SettingsKey, "DataFile", null) as string;
        expected = !String.IsNullOrWhiteSpace(chosen);
        PathName = expected ? JsonPath(chosen) : defaultPath;
        Backup = new DailyBackup(PathName);
    }

    public void SetBackup(string directory)
    {
        lock (gate) Backup.SetDirectory(directory);
    }

    public List<DailyBackup.Snapshot> BackupHistory()
    {
        lock (gate) return Backup.History();
    }

    // 恢复始终生成新文件。等界面也确认能读取该副本，才通过 FinishOpen 切换。
    public string RestoreCopy(string token, string destination)
    {
        lock (gate) {
            pendingPath = pendingStamp = null;
            string name = NewDestination(destination);
            string raw = Backup.ReadSnapshot(token);
            pendingStamp = Save(name, raw);
            pendingPath = name;
            return raw;
        }
    }

    static string JsonPath(string name)
    {
        if (String.IsNullOrWhiteSpace(name) || !String.Equals(Path.GetExtension(name), ".json", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("请选择 .json 数据文件。");
        return Path.GetFullPath(name);
    }

    bool CurrentFile(string file)
    {
        return String.Equals(PathName, file, StringComparison.OrdinalIgnoreCase);
    }

    string NewDestination(string destination)
    {
        string name = JsonPath(destination);
        if (CurrentFile(name) || File.Exists(name))
            throw new IOException("请为恢复副本选择新文件名，避免覆盖原文件。");
        return name;
    }

    // 保存失败时只允许创建新副本，不能把尚未成功读取的数据写回原路径。
    public void RecoverTo(string destination, string json)
    {
        lock (gate) {
            string name = NewDestination(destination);
            Use(name, Save(name, json));
        }
    }

    public string Read()
    {
        lock (gate) {
            loaded = false;
            string raw = Load(PathName, !expected, out revision);
            expected = raw != null;
            loaded = true;
            return raw;
        }
    }

    public void Write(string json)
    {
        lock (gate) {
            if (!loaded) throw new InvalidOperationException("原数据尚未成功读取，请先打开数据文件或另存。");
            bool pending;
            revision = Commit(PathName, json, revision, false, out pending);
            expected = true;
            // 编辑中的崩溃恢复快照只写在当前文件。正常保存或放弃修改后再生成当日备份。
            if (!pending) Backup.AfterSave(json, DateTime.Today);
        }
    }

    // 打开与导入先读候选文件。两端都能解析后，才允许切换自动保存目标。
    public string ReadCandidate(string file, bool switching)
    {
        lock (gate) {
            pendingPath = pendingStamp = null;
            string name = JsonPath(file), stamp;
            string raw = Load(name, false, out stamp);
            if (switching) {
                pendingPath = name;
                pendingStamp = stamp;
            }
            return raw;
        }
    }

    public void FinishOpen(bool accept)
    {
        lock (gate) {
            string name = pendingPath, stamp = pendingStamp;
            pendingPath = pendingStamp = null;
            if (!accept) return;
            if (name == null) throw new InvalidOperationException("请重新选择数据文件。");
            Use(name, stamp);
        }
    }

    // 另存和导出的目标均由保存对话框选定，并由对话框确认覆盖。
    public void MoveTo(string file, string json)
    {
        lock (gate) {
            string name = JsonPath(file);
            if (CurrentFile(name)) { Write(json); return; }
            bool pending;
            Use(name, Commit(name, json, null, true, out pending));
            if (!pending) Backup.AfterSave(json, DateTime.Today);
        }
    }

    public void Export(string file, string json)
    {
        lock (gate) {
            string name = JsonPath(file);
            if (CurrentFile(name)) throw new InvalidOperationException("请另选文件保存备份，以免覆盖正在使用的数据。");
            Save(name, json, overwrite: true);
        }
    }

    void Use(string file, string stamp)
    {
        try {
            // 空值表示跟随 EXE，整目录移动后仍能读到同目录的 JSON。
            string choice = String.Equals(file, defaultPath, StringComparison.OrdinalIgnoreCase) ? "" : file;
            Registry.SetValue(SettingsKey, "DataFile", choice, RegistryValueKind.String);
        } catch (Exception e) {
            if (!IsFileError(e)) throw;
            throw new IOException("无法记住新位置，仍使用原数据文件。", e);
        }
        PathName = file;
        Backup = new DailyBackup(file);
        revision = stamp;
        loaded = expected = true;
    }

    static bool IsFileError(Exception e)
    {
        return e is IOException || e is SecurityException || e is UnauthorizedAccessException;
    }

    static bool IsMissing(Exception e)
    {
        return e is FileNotFoundException || e is DirectoryNotFoundException;
    }

    // 只缓存内容指纹，即使同一秒内发生同长度修改，也可识别。
    internal static string Stamp(Stream input)
    {
        using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(input));
    }

    static string Stamp(byte[] bytes)
    {
        using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(bytes));
    }

    // 分块编码并计算实际写出字节的指纹，避免每次保存都分配整个文件大小的数组。
    // Encoder 会保留跨块的代理对，最后一块仍按严格 UTF-8 校验。
    static string WriteJson(Stream stream, string json)
    {
        var encoder = Utf8.GetEncoder();
        var chars = new char[1024];
        var bytes = new byte[Utf8.GetMaxByteCount(chars.Length)];
        using (var sha = SHA256.Create()) {
            int offset = 0;
            while (offset < json.Length) {
                int count = Math.Min(chars.Length, json.Length - offset);
                json.CopyTo(offset, chars, 0, count);
                offset += count;
                int length = encoder.GetBytes(chars, 0, count, bytes, 0, offset == json.Length);
                stream.Write(bytes, 0, length);
                sha.TransformBlock(bytes, 0, length, bytes, 0);
            }
            sha.TransformFinalBlock(bytes, 0, 0);
            return Convert.ToBase64String(sha.Hash);
        }
    }

    static string Load(string file, bool allowNew, out string stamp)
    {
        int count;
        return Load(file, allowNew, out stamp, out count);
    }

    internal static string Load(string file, bool allowNew, out string stamp, out int count)
    {
        stamp = null;
        count = 0;
        byte[] bytes;
        try {
            bytes = File.ReadAllBytes(file);
        } catch (Exception e) {
            if (IsMissing(e)) {
                if (allowNew) return null;
                throw new FileNotFoundException("未找到数据文件，请检查存储位置或重新选择 JSON 文件。", file, e);
            }
            if (!IsFileError(e)) throw;
            throw new IOException("无法读取数据文件，请检查文件权限或是否被占用。", e);
        }
        string raw;
        try { raw = Utf8.GetString(bytes).TrimStart('\uFEFF'); }
        catch (DecoderFallbackException e) { throw new InvalidDataException("请使用 UTF-8 编码的 JSON 文件。", e); }
        stamp = Stamp(bytes);
        bool pending;
        count = Validate(raw, out pending);
        return raw;
    }

    // 自动保存已有文件必须匹配读取时的指纹。只有用户选定的另存或导出目标允许覆盖。
    internal static string Save(string file, string json, string stamp = null, bool overwrite = false)
    {
        bool pending;
        return Commit(file, json, stamp, overwrite, out pending);
    }

    static string Commit(string file, string json, string stamp, bool overwrite, out bool pending)
    {
        Validate(json, out pending);
        string next;
        string directory = Path.GetDirectoryName(file);
        string temp = Path.Combine(directory, ".memo-" + Guid.NewGuid().ToString("N") + ".tmp");
        bool created = false;
        try {
            if (stamp == null) Directory.CreateDirectory(directory);
            // 临时文件与目标文件同目录，写入磁盘完成后才切换，绝不直接截断原文件。
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                created = true;
                next = WriteJson(stream, json);
                stream.Flush(true);
            }
            if (stamp != null) {
                using (var current = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) {
                    if (Stamp(current) != stamp) throw new InvalidOperationException(Conflict);
                    File.Replace(temp, file, null);
                }
            } else if (File.Exists(file)) {
                if (!overwrite) throw new InvalidOperationException(Conflict);
                File.Replace(temp, file, null);
            } else {
                // 首次创建时若其他程序抢先创建了同名文件，Move 会失败，不覆盖它。
                File.Move(temp, file);
            }
            created = false;
            return next;
        } catch (Exception e) {
            if (stamp != null && IsMissing(e))
                throw new InvalidOperationException(Conflict, e);
            if (!IsFileError(e)) throw;
            throw new IOException("无法保存，请检查目录权限、文件占用和可用空间，或另选位置。", e);
        } finally {
            if (created) {
                try { File.Delete(temp); } catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
        }
    }

    // 和前端 parse() 保持相同的格式、状态、优先级和全局 ID 约束。保存原文，不重新序列化。
    static object Field(object obj, string key)
    {
        var map = obj as Dictionary<string, object>;
        object value;
        return map != null && map.TryGetValue(key, out value) ? value : null;
    }

    static bool NumberedLevel(string s)
    {
        return s != null && s.Length == 2 && s[0] == 'P' && s[1] >= '0' && s[1] <= '9';
    }

    static bool Level(object value, HashSet<string> groupIds)
    {
        string s = value as string;
        return s == "inbox" || NumberedLevel(s) || groupIds.Contains(s);
    }

    static bool Integer(object value)
    {
        if (!(value is int || value is long || value is decimal || value is double)) return false;
        double n = Convert.ToDouble(value);
        return Math.Abs(n) <= 9007199254740991d && Math.Truncate(n) == n;
    }

    static void Check(bool ok)
    {
        if (!ok) throw new InvalidDataException("数据文件格式不正确，请选择" + Program.Name + "的 JSON 数据或备份。");
    }

    static string CheckId(object entry, HashSet<string> ids)
    {
        string id = Field(entry, "id") as string;
        Check(id != null && Identifier.IsMatch(id) && ids.Add(id));
        return id;
    }

    static void CheckContent(object entry, HashSet<string> ids)
    {
        CheckId(entry, ids);
        Check(!String.IsNullOrWhiteSpace(Field(entry, "text") as string) &&
              Integer(Field(entry, "createdAt")) && Integer(Field(entry, "updatedAt")));
    }

    static void CheckItem(object item, HashSet<string> ids, HashSet<string> groupIds)
    {
        CheckContent(item, ids);
        string state = Field(item, "state") as string;
        Check(Level(Field(item, "priority"), groupIds) && (state == "open" || state == "done" || state == "archive"));
    }

    // 分组 ID 和输入前缀都只在各自的项目内唯一。未分组固定在末尾，不写入数组。
    static HashSet<string> CheckTaskGroups(Dictionary<string, object> project)
    {
        var groupIds = new HashSet<string>(StringComparer.Ordinal);
        if (!project.ContainsKey("taskGroups")) return groupIds;
        var groups = project["taskGroups"] as object[];
        Check(groups != null);
        if (groups.Length == 0) return groupIds;
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "未分组", "P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9"
        };
        char previous = '\0';
        foreach (var group in groups) {
            string id = CheckId(group, groupIds);
            if (NumberedLevel(id)) {
                Check(id[1] > previous);
                previous = id[1];
                continue;
            }
            Check(id.Length > 2 && id.StartsWith("g-", StringComparison.Ordinal) &&
                  NumberedLevel(Field(group, "color") as string));
            var fields = (Dictionary<string, object>)group;
            string name = Field(group, "name") as string;
            string prefix = fields.ContainsKey("prefix") ? fields["prefix"] as string : "";
            Check(name != null && prefix != null);
            name = name.Trim(GroupTrim);
            prefix = prefix.Trim(GroupTrim);
            Check(name.Length > 0 && name.Length <= 32 && name.IndexOfAny(GroupBreaks) < 0 &&
                  names.Add(name));
            if (prefix.Length != 0) {
                Check(prefix.Length <= 16 && !Regex.IsMatch(prefix, @"[\s\uFEFF]") &&
                      (names.Comparer.Equals(name, prefix) || names.Add(prefix)));
            }
        }
        return groupIds;
    }

    static HashSet<string> CheckTextGroups(Dictionary<string, object> data, HashSet<string> ids)
    {
        var groupIds = new HashSet<string>(StringComparer.Ordinal);
        if (!data.ContainsKey("textGroups")) return groupIds;
        var groups = data["textGroups"] as object[];
        Check(groups != null);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "未分类" };
        foreach (var group in groups) {
            string name = Field(group, "name") as string;
            Check(!String.IsNullOrWhiteSpace(name) && !name.Contains("\r") && !name.Contains("\n") &&
                  names.Add(name.Trim()));
            groupIds.Add(CheckId(group, ids));
        }
        return groupIds;
    }

    static void CheckFolded(Dictionary<string, object> data, string key, HashSet<string> groupIds)
    {
        if (!data.ContainsKey(key)) return;
        var folded = data[key] as object[];
        Check(folded != null && (groupIds.Count > 0 || folded.Length == 0));
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var value in folded) {
            string id = value as string;
            // 空串仅用于表示“未分类”分组的折叠状态。
            Check(id != null && (id == "" || groupIds.Contains(id)) && seen.Add(id));
        }
    }

    static void CheckPrompt(object prompt, HashSet<string> ids, HashSet<string> textGroupIds)
    {
        CheckContent(prompt, ids);
        string title = Field(prompt, "title") as string;
        Check(!String.IsNullOrWhiteSpace(title) && !title.Contains("\r") && !title.Contains("\n"));
        object groupId;
        if (((Dictionary<string, object>)prompt).TryGetValue("groupId", out groupId))
            Check(groupId is string && textGroupIds.Contains((string)groupId));
    }

    // 外部文件的密文可能来自其他 Windows 账户，不在读写整个文件时解密。
    static string CheckCredentialGroup(object entry, HashSet<string> ids)
    {
        string id = CheckId(entry, ids);
        var fields = entry as Dictionary<string, object>;
        Check(fields != null && fields.Count == 2 && CredentialVault.IsGroupBox(Field(entry, "box") as string));
        return id;
    }

    static void CheckCredential(object entry, HashSet<string> ids, HashSet<string> groupIds, bool locked)
    {
        CheckId(entry, ids);
        var fields = entry as Dictionary<string, object>;
        string box=Field(entry, "box") as string;
        Check(fields != null && CredentialVault.IsBox(box) && box.StartsWith(locked?"dpapi2:":"dpapi1:",StringComparison.Ordinal));
        object groupId;
        if (fields.TryGetValue("groupId", out groupId))
            Check(fields.Count == 3 && groupId is string && groupIds.Contains((string)groupId));
        else
            Check(fields.Count == 2);
    }

    static void CheckProject(object project, HashSet<string> ids, Dictionary<string, HashSet<string>> taskGroups)
    {
        string id = CheckId(project, ids);
        var groupIds = CheckTaskGroups((Dictionary<string, object>)project);
        taskGroups.Add(id, groupIds);
        var items = Field(project, "items") as object[];
        var documentDraft = Field(project, "documentDraft");
        Check(documentDraft == null || documentDraft is string);
        Check(items != null && !String.IsNullOrWhiteSpace(Field(project, "name") as string) &&
              Field(project, "draft") is string && Level(Field(project, "target"), groupIds));
        foreach (var item in items) CheckItem(item, ids, groupIds);
    }

    static void CheckTrash(object[] trash, HashSet<string> ids, Dictionary<string, HashSet<string>> taskGroups,
                           HashSet<string> textGroupIds, HashSet<string> credentialGroupIds, bool locked)
    {
        Check(trash != null);
        // 已删除项目可能排在其任务后面，先登记全部项目及其分组。
        foreach (var entry in trash) {
            if ((Field(entry, "kind") as string) == "project")
                CheckProject(Field(entry, "value"), ids, taskGroups);
        }
        foreach (var entry in trash) {
            object index = Field(entry, "index"), removedAt = Field(entry, "removedAt");
            Check(Integer(index) && Convert.ToDouble(index) >= 0 &&
                  Integer(removedAt) && Convert.ToDouble(removedAt) >= 0);
            object value = Field(entry, "value");
            switch (Field(entry, "kind") as string) {
                case "item":
                    string projectId = Field(entry, "projectId") as string;
                    Check(projectId != null && taskGroups.ContainsKey(projectId));
                    CheckItem(value, ids, taskGroups[projectId]);
                    break;
                case "prompt":
                    CheckPrompt(value, ids, textGroupIds);
                    break;
                case "credential":
                    CheckCredential(value, ids, credentialGroupIds, locked);
                    break;
                case "project":
                    break;
                default:
                    Check(false);
                    break;
            }
        }
    }

    // JavaScriptSerializer 接受单引号、无引号的键和某些非 JSON 数字。
    // 先校验词法，防止切换到前端 JSON.parse 无法打开的文件。
    static void CheckTokens(string raw)
    {
        bool quoted = false;
        for (int i = 0; i < raw.Length;) {
            char c = raw[i++];
            if (c == ' ' || c == '\r' || c == '\n' || c == '\t') continue;
            if (c == '"') {
                while (i < raw.Length) {
                    char value = raw[i++];
                    if (value == '"') break;
                    Check(value >= 32);
                    if (value == '\\') Check(i < raw.Length && "\"\\/bfnrtu".IndexOf(raw[i++]) >= 0);
                }
                quoted = true;
                continue;
            }
            if (c == ':') Check(quoted);
            else if ("{}[],".IndexOf(c) < 0) {
                Match literal = Literal.Match(raw, i-1);
                Check(literal.Success);
                i = literal.Index + literal.Length;
            }
            quoted = false;
        }
    }

    static int Validate(string raw, out bool pending)
    {
        Check(!String.IsNullOrWhiteSpace(raw));
        CheckTokens(raw);
        Dictionary<string, object> data;
        try {
            var parser = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue, RecursionLimit = 32 };
            // 避免 JavaScriptSerializer 将提示词中的 \/Date(...)\/ 转成日期对象。
            data = parser.DeserializeObject(raw.Replace("\"\\/Date(", "\"/Date(")) as Dictionary<string, object>;
        } catch (Exception e) {
            if (!(e is ArgumentException || e is InvalidOperationException || e is FormatException || e is OverflowException)) throw;
            throw new InvalidDataException("无法解析 JSON，请检查文件是否完整。", e);
        }
        var projects = Field(data, "projects") as object[];
        var documentDraft = Field(data, "documentDraft");
        Check(documentDraft == null || documentDraft is string);
        object version = Field(data, "version");
        string active = Field(data, "activeId") as string;
        Check((Field(data, "format") as string) == "shinian" && Integer(version) && Convert.ToDouble(version) == 1 &&
              projects != null && projects.Length > 0 && active != null);
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var taskGroups = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var project in projects) CheckProject(project, ids, taskGroups);
        Check(taskGroups.ContainsKey(active));

        var textGroupIds = CheckTextGroups(data, ids);
        CheckFolded(data, "foldedTextGroups", textGroupIds);
        var prompts = Field(data, "prompts") as object[];
        Check(prompts != null);
        foreach (var prompt in prompts) CheckPrompt(prompt, ids, textGroupIds);
        // 账密列表与回收站中的账密均只能引用当前存在的分类。
        var groupIds = new HashSet<string>(StringComparer.Ordinal);
        if (data.ContainsKey("credentialGroups")) {
            var groups = data["credentialGroups"] as object[];
            Check(groups != null);
            foreach (var group in groups) groupIds.Add(CheckCredentialGroup(group, ids));
        }
        CheckFolded(data, "foldedCredentialGroups", groupIds);
        bool locked=data.ContainsKey("vaultLock");
        if (locked) {
            string config=data["vaultLock"] as string;
            Check(config!=null && config.StartsWith("lock1:",StringComparison.Ordinal) && config.Length>6);
        }
        if (data.ContainsKey("credentials")) {
            var credentials = data["credentials"] as object[];
            Check(credentials != null);
            foreach (var entry in credentials) CheckCredential(entry, ids, groupIds, locked);
        }
        CheckTrash(Field(data, "trash") as object[], ids, taskGroups, textGroupIds, groupIds, locked);
        pending=data.ContainsKey("pendingEdit");
        return projects.Length;
    }
}
