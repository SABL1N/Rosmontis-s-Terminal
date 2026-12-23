using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

// 账密内容与分类名分别加密。ID 和归属关系不参与加密，导入或移动时无需重新加密。
internal static class CredentialVault
{
    const string Prefix = "dpapi1:";
    const string LockedPrefix = "dpapi2:";
    const string LockPrefix = "lock1:";
    const string SecretPrefix = "secret1:";
    const string GroupPrefix = "group1:";
    const string OpenError = "无法解密，请在原电脑使用原 Windows 账户。";
    const string WrongPassword = "二级密码不正确。";
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly byte[] Entropy = Utf8.GetBytes("Memo.Credential.v1");
    static readonly byte[] SummaryEntropy = Utf8.GetBytes("Memo.Credential.Summary.v2");
    static readonly byte[] LockEntropy = Utf8.GetBytes("Memo.Credential.Lock.v1");
    static readonly byte[] GroupEntropy = Utf8.GetBytes("Memo.CredentialGroup.v1");
    static readonly char[] LineBreaks = { '\r', '\n', '\u0085', '\u2028', '\u2029' };
    static readonly object Sync = new object();
    static string sessionBox;
    static byte[] sessionKey;

    // 只将明确写给用户的消息传给前端。解析、序列化和加解密异常均可能包含敏感内容。
    sealed class VaultError : InvalidOperationException
    {
        internal VaultError(string message) : base(message) {}
    }

    static JavaScriptSerializer Json()
    {
        return new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue, RecursionLimit = 8 };
    }

    static bool HasPrefix(string box, string prefix)
    {
        return box != null && box.Length > prefix.Length && box.StartsWith(prefix, StringComparison.Ordinal);
    }

    internal static bool IsBox(string box)
    {
        return HasPrefix(box, Prefix) || HasPrefix(box, LockedPrefix);
    }

    internal static bool IsGroupBox(string box)
    {
        return HasPrefix(box, GroupPrefix);
    }

    static Dictionary<string, object> Parse(string raw)
    {
        var fields = Json().DeserializeObject(raw.Replace("\"\\/Date(", "\"/Date(")) as Dictionary<string, object>;
        if (fields == null) throw new FormatException();
        // 已保存的四字段账密沿用原来的账号可见设置。
        if (!fields.ContainsKey("hideAccount")) fields.Add("hideAccount", false);
        if (fields.Count != 5 || !(fields["hideAccount"] is bool) ||
            String.IsNullOrWhiteSpace(fields["title"] as string) ||
            !(fields["account"] is string) || !(fields["password"] is string) || !(fields["url"] is string))
            throw new FormatException();
        if (String.IsNullOrWhiteSpace((string)fields["account"]) && String.IsNullOrEmpty((string)fields["password"])) {
            Uri site;
            if (!Uri.TryCreate((string)fields["url"], UriKind.Absolute, out site) ||
                (site.Scheme != Uri.UriSchemeHttp && site.Scheme != Uri.UriSchemeHttps) ||
                site.Host.Length == 0 || site.UserInfo.Length != 0) throw new FormatException();
        }
        return fields;
    }

    static string Protect(string raw, string prefix, byte[] entropy)
    {
        byte[] clear = Utf8.GetBytes(raw);
        try {
            var encrypted = ProtectedData.Protect(clear, entropy, DataProtectionScope.CurrentUser);
            return prefix + Convert.ToBase64String(encrypted);
        } finally {
            Array.Clear(clear, 0, clear.Length);
        }
    }

    static string Unprotect(string box, string prefix, byte[] entropy)
    {
        if (!HasPrefix(box, prefix)) throw new FormatException();
        var encrypted = Convert.FromBase64String(box.Substring(prefix.Length));
        byte[] clear = ProtectedData.Unprotect(encrypted, entropy, DataProtectionScope.CurrentUser);
        try {
            return Utf8.GetString(clear);
        } finally {
            Array.Clear(clear, 0, clear.Length);
        }
    }

    sealed class Summary
    {
        public string title { get; set; }
        public string url { get; set; }
        public string account { get; set; }
        public bool hideAccount { get; set; }
        public bool hasPassword { get; set; }
        public string secret { get; set; }
    }

    sealed class Secret
    {
        public string account { get; set; }
        public string password { get; set; }
    }

    static Summary PublicFields(Dictionary<string, object> fields)
    {
        string account = (string)fields["account"];
        bool hidden = account.Length > 0 && (bool)fields["hideAccount"];
        return new Summary {
            title = (string)fields["title"], url = (string)fields["url"],
            account = hidden ? "" : account, hideAccount = hidden,
            hasPassword = ((string)fields["password"]).Length > 0
        };
    }

    static Summary ReadSummary(string box)
    {
        var info = Json().Deserialize<Summary>(Unprotect(box, LockedPrefix, SummaryEntropy));
        if (info == null || String.IsNullOrWhiteSpace(info.title) || info.url == null || info.account == null ||
            (info.hideAccount && info.account.Length != 0) || !HasPrefix(info.secret, SecretPrefix))
            throw new FormatException();
        return info;
    }

    static string Pack(Dictionary<string, object> fields, byte[] key)
    {
        var json = Json();
        if (key == null) return Protect(json.Serialize(fields), Prefix, Entropy);
        var info = PublicFields(fields);
        var secret = new Secret {
            account = info.hideAccount ? (string)fields["account"] : "",
            password = (string)fields["password"]
        };
        info.secret = Protect(json.Serialize(secret), SecretPrefix, key);
        return Protect(json.Serialize(info), LockedPrefix, SummaryEntropy);
    }

    static Dictionary<string, object> Open(string box, byte[] key)
    {
        if (key == null) return Parse(Unprotect(box, Prefix, Entropy));
        var info = ReadSummary(box);
        var secret = Json().Deserialize<Secret>(Unprotect(info.secret, SecretPrefix, key));
        if (secret == null || secret.account == null || secret.password == null ||
            info.hideAccount != (secret.account.Length > 0) || info.hasPassword != (secret.password.Length > 0))
            throw new FormatException();
        return new Dictionary<string, object> {
            { "title", info.title }, { "url", info.url }, { "hideAccount", info.hideAccount },
            { "account", info.hideAccount ? secret.account : info.account }, { "password", secret.password }
        };
    }

    internal static string Seal(string raw, string lockBox)
    {
        try {
            var fields = Parse(raw);
            lock (Sync) return Pack(fields, Session(lockBox));
        } catch (VaultError) { throw; }
        catch (Exception) {
            throw new InvalidOperationException("无法保存账密，请检查填写内容。");
        }
    }

    // 一次只处理一小批列表摘要，逐项隔离损坏的记录，不返回密码、隐藏账号或内层密文。
    internal static string DescribeBatch(string raw)
    {
        var json = Json();
        string[] boxes;
        try { boxes = json.Deserialize<string[]>(raw); }
        catch (Exception) { throw new InvalidOperationException(OpenError); }
        if (boxes == null || boxes.Length > 32) throw new InvalidOperationException(OpenError);
        var result = new object[boxes.Length];
        for (int i = 0; i < boxes.Length; i++) {
            string box = boxes[i];
            try {
                if (IsGroupBox(box)) {
                    result[i] = new { title = CheckGroupName(Unprotect(box, GroupPrefix, GroupEntropy)) };
                } else {
                    var info = HasPrefix(box, LockedPrefix) ? ReadSummary(box) : PublicFields(Open(box, null));
                    result[i] = new { info.title, info.url, info.account, info.hideAccount, info.hasPassword };
                }
            } catch (Exception) { result[i] = null; }
        }
        return json.Serialize(result);
    }

    internal static string Reveal(string box, bool account, string lockBox)
    {
        try {
            lock (Sync) return (string)Open(box, Session(lockBox))[account ? "account" : "password"];
        } catch (VaultError) { throw; }
        catch (Exception) { throw new InvalidOperationException(OpenError); }
    }

    static string CheckGroupName(string name)
    {
        if (String.IsNullOrWhiteSpace(name) || name.IndexOfAny(LineBreaks) >= 0) throw new FormatException();
        return name;
    }

    internal static string SealGroupName(string name)
    {
        try {
            return Protect(CheckGroupName(name), GroupPrefix, GroupEntropy);
        } catch (Exception) {
            throw new InvalidOperationException("无法保存分类，请检查分类名称。");
        }
    }

    // 密码和找回答案分别派生 DPAPI 额外熵，各自独立包裹同一把随机库密钥。
    sealed class WrappedKey
    {
        public string salt { get; set; }
        public string box { get; set; }
    }

    sealed class Config
    {
        public WrappedKey password { get; set; }
        public string question { get; set; }
        public WrappedKey recovery { get; set; }
    }

    static Config ReadConfig(string box)
    {
        var config = Json().Deserialize<Config>(Unprotect(box, LockPrefix, LockEntropy));
        if (config == null || config.password == null || config.question == null ||
            (String.IsNullOrWhiteSpace(config.question) != (config.recovery == null))) throw new FormatException();
        return config;
    }

    static void Wipe(byte[] bytes)
    {
        if (bytes != null) Array.Clear(bytes, 0, bytes.Length);
    }

    static byte[] RandomBytes(int length)
    {
        var bytes = new byte[length];
        using (var provider = RandomNumberGenerator.Create()) provider.GetBytes(bytes);
        return bytes;
    }

    [DllImport("bcrypt.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    static extern int BCryptOpenAlgorithmProvider(out IntPtr handle, string algorithm, string implementation, int flags);
    [DllImport("bcrypt.dll")]
    static extern int BCryptDeriveKeyPBKDF2(IntPtr handle, byte[] password, int passwordSize, byte[] salt, int saltSize,
        ulong iterations, [Out] byte[] result, int resultSize, int flags);
    [DllImport("bcrypt.dll")]
    static extern int BCryptCloseAlgorithmProvider(IntPtr handle, int flags);

    static byte[] Derive(string value, byte[] salt)
    {
        const int HmacFlag = 8; // BCRYPT_ALG_HANDLE_HMAC_FLAG
        var input = Utf8.GetBytes(value);
        var entropy = new byte[32];
        IntPtr handle = IntPtr.Zero;
        try {
            if (salt.Length != 16 || BCryptOpenAlgorithmProvider(out handle, "SHA256", null, HmacFlag) != 0 ||
                BCryptDeriveKeyPBKDF2(handle, input, input.Length, salt, salt.Length, 600000, entropy, entropy.Length, 0) != 0)
                throw new CryptographicException();
            return entropy;
        } catch {
            Wipe(entropy);
            throw;
        } finally {
            Wipe(input);
            if (handle != IntPtr.Zero) BCryptCloseAlgorithmProvider(handle, 0);
        }
    }

    static WrappedKey Wrap(byte[] key, string value)
    {
        var salt = RandomBytes(16);
        var entropy = Derive(value, salt);
        try {
            var box = ProtectedData.Protect(key, entropy, DataProtectionScope.CurrentUser);
            return new WrappedKey { salt = Convert.ToBase64String(salt), box = Convert.ToBase64String(box) };
        } finally { Wipe(entropy); }
    }

    static byte[] Unwrap(WrappedKey wrapped, string value, string error)
    {
        if (wrapped == null || String.IsNullOrWhiteSpace(value)) throw new VaultError(error);
        var entropy = Derive(value, Convert.FromBase64String(wrapped.salt));
        try {
            var key = ProtectedData.Unprotect(Convert.FromBase64String(wrapped.box), entropy, DataProtectionScope.CurrentUser);
            if (key.Length == 32) return key;
            Wipe(key);
            throw new FormatException();
        } catch (CryptographicException) { throw new VaultError(error); }
        finally { Wipe(entropy); }
    }

    internal static bool ClearSession()
    {
        lock (Sync) {
            bool hadKey = sessionKey != null;
            Wipe(sessionKey);
            sessionBox = null;
            sessionKey = null;
            return hadKey;
        }
    }

    // 所有密钥引用均在 Sync 内使用，界面只得到解锁状态。
    static bool Unlocked(string box)
    {
        return String.IsNullOrEmpty(box) || (sessionKey != null && String.Equals(box, sessionBox, StringComparison.Ordinal));
    }

    static byte[] Session(string box)
    {
        if (!Unlocked(box)) throw new VaultError("请先解锁账密。");
        return String.IsNullOrEmpty(box) ? null : sessionKey;
    }

    sealed class Request
    {
        public string op { get; set; }
        public string lockBox { get; set; }
        public string password { get; set; }
        public string current { get; set; }
        public string question { get; set; }
        public string answer { get; set; }
        public string[] boxes { get; set; }
        public string sourceLock { get; set; }
        public string sourcePassword { get; set; }
    }

    // 请求中的数组是反序列化产生的私有副本，失败时不会交还部分转换的结果。
    static void ConvertBoxes(string[] boxes, byte[] source, byte[] target)
    {
        for (int i = 0; i < boxes.Length; i++) {
            if (!HasPrefix(boxes[i], source == null ? Prefix : LockedPrefix)) throw new FormatException();
            if (source != target) boxes[i] = Pack(Open(boxes[i], source), target);
        }
    }

    static string Import(Request request)
    {
        var target = Session(request.lockBox);
        byte[] other = null;
        try {
            bool same = String.Equals(request.sourceLock ?? "", request.lockBox ?? "", StringComparison.Ordinal);
            if (!same && !String.IsNullOrEmpty(request.sourceLock))
                other = Unwrap(ReadConfig(request.sourceLock).password, request.sourcePassword, "源文件的二级密码不正确。");
            ConvertBoxes(request.boxes, same ? target : other, target);
            return Json().Serialize(new { request.lockBox, request.boxes });
        } finally { Wipe(other); }
    }

    static string Execute(Request request)
    {
        if (request.boxes == null) request.boxes = new string[0];
        if (request.op == "import") return Import(request);
        string box = request.lockBox;
        Config config = String.IsNullOrEmpty(box) ? null : ReadConfig(box);
        if (request.op == "status")
            return Json().Serialize(new { question = config == null ? "" : config.question, unlocked = Unlocked(box) });
        bool enable = request.op == "enable";
        bool disable = request.op == "disable";
        bool unlock = request.op == "unlock";
        bool recover = request.op == "recover";
        if (!enable && !disable && !unlock && !recover && request.op != "change") throw new FormatException();
        if (enable && config != null) throw new VaultError("已启用二级密码。");
        if (!enable && config == null) throw new VaultError("尚未启用二级密码。");
        if (!unlock && !disable && String.IsNullOrWhiteSpace(request.password)) throw new VaultError("请输入新密码。");

        byte[] key = null;
        try {
            if (enable) {
                bool hasQuestion = !String.IsNullOrWhiteSpace(request.question);
                if (hasQuestion == String.IsNullOrWhiteSpace(request.answer)) throw new VaultError("请同时填写问题和答案。");
                key = RandomBytes(32);
                config = new Config { question = hasQuestion ? request.question.Trim() : "" };
                if (hasQuestion) config.recovery = Wrap(key, request.answer);
            } else if (recover) {
                if (config.recovery == null) throw new VaultError("未设置找回问题。");
                key = Unwrap(config.recovery, request.answer, "答案不正确。");
            } else {
                key = Unwrap(config.password, unlock ? request.password : request.current, WrongPassword);
            }
            string result = "{}";
            if (!unlock) {
                ConvertBoxes(request.boxes, enable ? null : key, disable ? null : key);
                if (disable) box = null;
                else {
                    config.password = Wrap(key, request.password);
                    box = Protect(Json().Serialize(config), LockPrefix, LockEntropy);
                }
                result = Json().Serialize(new { lockBox = box, request.boxes });
            }
            // 全部成功才替换当前会话。失败时保留先前的解锁状态。
            ClearSession();
            if (!disable) {
                sessionBox = box;
                sessionKey = key;
                key = null;
            }
            return result;
        } finally { Wipe(key); }
    }

    internal static string Command(string raw)
    {
        try {
            var request = Json().Deserialize<Request>(raw.Replace("\"\\/Date(", "\"/Date("));
            lock (Sync) return Execute(request);
        } catch (VaultError) { throw; }
        catch (Exception) {
            throw new InvalidOperationException("无法处理账密，请检查数据和 Windows 账户。");
        }
    }
}
