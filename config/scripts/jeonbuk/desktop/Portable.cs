using System;
using System.IO;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("@PRODUCT@")]
[assembly: AssemblyProduct("@PRODUCT@")]
[assembly: AssemblyFileVersion("@VERSION@.0")]
[assembly: AssemblyVersion("@VERSION@.0")]

internal static class Portable
{
    const string Title = "@PRODUCT@";
    const string Edition = "@EDITION@";
    const string ProgramFile = "@SHORT@.exe";
    const string ExtractNotice = "압축을 먼저 풀어 주세요. 압축을 푼 폴더에서 실행 파일을 다시 열어 주세요.";
    const string MoveNotice = "이 파일을 바탕 화면이나 쓰기 가능한 새 폴더로 옮긴 뒤 다시 켜 주세요.";

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security,
                                            uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder result, uint size, uint flags);

    static bool Within(string dir, string parent)
    {
        if (String.IsNullOrEmpty(parent)) return false;
        return (dir.TrimEnd('\\') + "\\").StartsWith(
            Path.GetFullPath(parent).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
    }

    static void WritableDirectory(string path)
    {
        // FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY on the directory itself, without writing a probe.
        using (var handle = CreateFile(path, 0x6, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero))
        {
            if (handle.IsInvalid) throw new UnauthorizedAccessException();
            var actual = new StringBuilder(32768);
            uint length = GetFinalPathNameByHandle(handle, actual, (uint)actual.Capacity, 0);
            if (length == 0 || length >= actual.Capacity ||
                !String.Equals(actual.ToString(), @"\\?\" + path, StringComparison.OrdinalIgnoreCase))
                throw new IOException();
        }
    }

    static string Workroom(string directory)
    {
        var folder = new DirectoryInfo(directory);
        var parent = folder.Parent == null ? folder.FullName : folder.FullName.TrimEnd('\\');
        if (parent.StartsWith(@"\\", StringComparison.Ordinal)) throw new IOException();
        var type = new DriveInfo(Path.GetPathRoot(parent)).DriveType;
        if (type != DriveType.Fixed && type != DriveType.Removable) throw new IOException();
        foreach (string field in new [] { "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "WINDIR", "TEMP", "TMP" })
            if (Within(parent, Environment.GetEnvironmentVariable(field))) throw new IOException();
        if (Within(parent, Path.GetTempPath())) throw new IOException();
        WritableDirectory(parent);
        string room = Path.Combine(parent, "작업실");
        if (File.Exists(room) || File.Exists(room + ".lnk")) throw new IOException();
        if (!Directory.Exists(room)) Directory.CreateDirectory(room);
        WritableDirectory(room);
        return room;
    }

    static bool Ready(string dir)
    {
        return File.Exists(Path.Combine(dir, ProgramFile))
            && File.Exists(Path.Combine(dir, "resources", "app", "entry.cjs"))
            && File.Exists(Path.Combine(dir, "resources", "school-bin", "opencode.exe"))
            && File.Exists(Path.Combine(dir, "release.id"))
            && File.ReadAllText(Path.Combine(dir, "release.id")) == Edition;
    }

#if SINGLE
    static readonly bool Quiet = Environment.GetEnvironmentVariable("ORCA_BACKGROUND_LAUNCH") == "1";
    static volatile bool cancelled;
    static int percent;
    const string ChangeChannel = @"Local\JeonbukClassroom02-changing";
    static bool changing;

    static bool UpdatingElsewhere()
    {
        string ticket = Environment.GetEnvironmentVariable("JBAI_UPDATE_TICKET");
        Environment.SetEnvironmentVariable("JBAI_UPDATE_TICKET", null);
        EventWaitHandle attention;
        if (!EventWaitHandle.TryOpenExisting(ChangeChannel, out attention)) return false;
        using (attention)
        {
            EventWaitHandle permit;
            Guid id;
            if (Guid.TryParseExact(ticket, "N", out id) &&
                EventWaitHandle.TryOpenExisting(ChangeChannel + id.ToString("N"), out permit))
            {
                permit.Dispose();
                changing = true;
                return false;
            }
            attention.Set();
            return true;
        }
    }

    static void CheckDirectory(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException();
    }

    static void DirectoryForApp(string path)
    {
        Directory.CreateDirectory(path);
        CheckDirectory(path);
    }

    static string Key(string path)
    {
        return path.Replace(Path.DirectorySeparatorChar, '/');
    }

    static IEnumerable<FileInfo> Files(DirectoryInfo directory)
    {
        foreach (var entry in directory.EnumerateFileSystemInfos())
        {
            if ((entry.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException();
            if (entry is DirectoryInfo)
            {
                foreach (var child in Files((DirectoryInfo)entry)) yield return child;
            }
            else yield return (FileInfo)entry;
        }
    }

    static Dictionary<string, long> Manifest()
    {
        var remaining = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        using (var manifest = Assembly.GetExecutingAssembly().GetManifestResourceStream("files"))
        using (var reader = new StreamReader(manifest, Encoding.UTF8))
        {
            string line;
            while ((line = reader.ReadLine()) != null)
            {
                int space = line.IndexOf(' ');
                remaining.Add(line.Substring(space + 1), Int64.Parse(line.Substring(0, space)));
            }
        }
        return remaining;
    }

    static bool Verified(string path, bool first = false)
    {
        if (!Directory.Exists(path)) return false;
        CheckDirectory(path);
        var remaining = Manifest();
        var times = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        var stamps = path + ".times";
        if (!first)
        {
            if (!File.Exists(stamps)) return false;
            CheckDirectory(stamps);
            foreach (var line in File.ReadLines(stamps))
            {
                int space = line.IndexOf(' ');
                long ticks;
                if (space < 1 || !Int64.TryParse(line.Substring(0, space), out ticks)) return false;
                times[line.Substring(space + 1)] = ticks;
            }
        }
        foreach (var file in Files(new DirectoryInfo(path)))
        {
            string key = Key(file.FullName.Substring(path.Length + 1));
            long size, ticks;
            if (!remaining.TryGetValue(key, out size) || size != file.Length) return false;
            if (first) times[key] = file.LastWriteTimeUtc.Ticks;
            else if (!times.TryGetValue(key, out ticks) || ticks != file.LastWriteTimeUtc.Ticks)
                return false;
            remaining.Remove(key);
        }
        if (remaining.Count != 0 || !Ready(path)) return false;
        if (first)
        {
            using (var output = new FileStream(stamps, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var writer = new StreamWriter(output))
                foreach (var entry in times) writer.WriteLine(entry.Value + " " + entry.Key);
        }
        return true;
    }

    static bool VerifyCode(string dir)
    {
        var buffer = new byte[262144];
        using (var list = Assembly.GetExecutingAssembly().GetManifestResourceStream("verify"))
        using (var reader = new StreamReader(list, Encoding.UTF8))
        using (var sha = new SHA256CryptoServiceProvider())
        {
            string line;
            while ((line = reader.ReadLine()) != null)
            {
                if (cancelled) throw new OperationCanceledException();
                using (var file = File.OpenRead(Path.Combine(dir, line.Substring(65))))
                {
                    int size;
                    while ((size = file.Read(buffer, 0, buffer.Length)) > 0)
                        sha.TransformBlock(buffer, 0, size, null, 0);
                    sha.TransformFinalBlock(buffer, 0, 0);
                    if (BitConverter.ToString(sha.Hash).Replace("-", "") != line.Substring(0, 64))
                        return false;
                    sha.Initialize();
                }
            }
        }
        return true;
    }

    static long NeededSpace()
    {
        long needed = 64L * 1024 * 1024;
        foreach (long size in Manifest().Values) needed = checked(needed + size + 4096);
        return needed;
    }

    static string SpaceMessage(long needed, long available)
    {
        const decimal gb = 1000000000m;
        string need = (Math.Ceiling(needed / gb * 10) / 10).ToString("0.#");
        string have = (Math.Floor(available / gb * 10) / 10).ToString("0.#");
        return "이 컴퓨터에 빈 자리가 약 " + need + "GB 필요합니다. 지금은 " + have
            + "GB가 남아 있습니다. 공간을 비운 뒤 다시 열어 주세요.";
    }

    sealed class SpaceError : IOException
    {
        internal SpaceError(string message) : base(message) { }
    }

    static long Available(string cache)
    {
        return new DriveInfo(Path.GetPathRoot(cache)).AvailableFreeSpace;
    }

    static void CheckSpace(string cache)
    {
        long needed = NeededSpace(), available = Available(cache);
        if (available < needed) throw new SpaceError(SpaceMessage(needed, available));
    }

    static bool Owned(DirectoryInfo folder)
    {
        string name = folder.Name;
        if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"\A[0-9a-f]{24}(-[0-9a-f]{32})?\z"))
            return false;
        CheckDirectory(folder.FullName);
        string id = Path.Combine(folder.FullName, "release.id");
        string stamps = folder.FullName + ".times";
        if (!File.Exists(id) || !File.Exists(stamps)) return false;
        CheckDirectory(id);
        CheckDirectory(stamps);
        return new FileInfo(id).Length == 24 && File.ReadAllText(id) == name.Substring(0, 24);
    }

    static void Retire(DirectoryInfo folder)
    {
        if (!Owned(folder)) return;
        string stamps = folder.FullName + ".times";
        var expected = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        foreach (string line in File.ReadLines(stamps))
        {
            int space = line.IndexOf(' ');
            long ticks;
            if (space < 1 || !Int64.TryParse(line.Substring(0, space), out ticks)) return;
            expected.Add(line.Substring(space + 1), ticks);
        }
        if (!expected.ContainsKey("release.id") || !expected.ContainsKey("resources/app/entry.cjs")
            || !expected.ContainsKey("resources/school-bin/opencode.exe")) return;
        var files = new List<FileInfo>();
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        bool hasApp = false;
        foreach (FileInfo file in Files(folder))
        {
            string key = Key(file.FullName.Substring(folder.FullName.Length + 1));
            long ticks;
            if (!expected.TryGetValue(key, out ticks) || file.LastWriteTimeUtc.Ticks != ticks) return;
            expected.Remove(key);
            if (file.Extension.Equals(".exe", StringComparison.OrdinalIgnoreCase))
            {
                if (file.DirectoryName == folder.FullName) hasApp = true;
                // An image mapped by Windows cannot be opened for exclusive writing.
                using (File.Open(file.FullName, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
            }
            files.Add(file);
            for (var parent = file.Directory; parent.FullName != folder.FullName; parent = parent.Parent)
                dirs.Add(parent.FullName);
        }
        if (!hasApp || expected.Count != 0) return;
        foreach (string dir in dirs) CheckDirectory(dir);
        foreach (var file in files)
        {
            CheckDirectory(file.FullName);
            file.Delete();
        }
        var ordered = new List<string>(dirs);
        ordered.Sort((a,b) => b.Length.CompareTo(a.Length));
        foreach (string dir in ordered) Directory.Delete(dir, false);
        Directory.Delete(folder.FullName, false);
        File.Delete(stamps);
    }

    static void Collect(string active)
    {
        string cache = Path.GetDirectoryName(active);
        string home = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"), "JeonbukClassroom02");
        if (!String.Equals(cache, Path.Combine(home, "runtime"), StringComparison.OrdinalIgnoreCase)) return;
        CheckDirectory(home);
        CheckDirectory(cache);
        var current = new DirectoryInfo(active);
        if (!Owned(current)) return;
        string recent = Path.Combine(cache, "recent-ready");
        string[] history = new string[0];
        if (File.Exists(recent))
        {
            CheckDirectory(recent);
            history = File.ReadAllLines(recent);
        }
        var copies = new List<DirectoryInfo>();
        foreach (var folder in new DirectoryInfo(cache).EnumerateDirectories())
        {
            if (folder.Name == current.Name) continue;
            try { if (Owned(folder)) copies.Add(folder); } catch (Exception) { }
        }
        // For a cache predating the ready receipt, use its most recent completed extraction.
        copies.Sort((a,b) => File.GetLastWriteTimeUtc(b.FullName + ".times").CompareTo(File.GetLastWriteTimeUtc(a.FullName + ".times")));
        var previous = copies.Find(f => Array.IndexOf(history, f.Name) >= 0);
        if (history.Length > 0 && history[0] != current.Name)
            previous = copies.Find(f => f.Name == history[0]) ?? previous;
        if (previous == null && copies.Count > 0) previous = copies[0];
        string record = current.Name + (previous == null ? "" : "\n" + previous.Name);
        if (String.Join("\n", history) != record) MarkRelease(recent, record);
        foreach (var folder in copies)
        {
            if (folder == previous) continue;
            try { Retire(folder); } catch (Exception) { }
        }
    }

    static bool AfterStart(Process child, string active, string nonce)
    {
        try
        {
            string ack = Path.Combine(Path.GetDirectoryName(active), ".started-" + nonce);
            for (int attempt = 0; attempt < 300 && child != null && !child.HasExited; ++attempt)
            {
                if (File.Exists(ack))
                {
                    CheckDirectory(ack);
                    if (File.ReadAllText(ack) != child.Id.ToString()) return false;
                    File.Delete(ack);
                    using (var guard = new Mutex(false, @"Local\JeonbukClassroom02-runtime"))
                    {
                        try { if (!guard.WaitOne(0)) return true; } catch (AbandonedMutexException) { }
                        try { if (!child.HasExited) Collect(active); }
                        finally { guard.ReleaseMutex(); }
                    }
                    return true;
                }
                Thread.Sleep(100);
            }
        }
        catch (Exception) { }
        return child != null && !child.HasExited;
    }

    static void Unpack(string dest)
    {
        DirectoryForApp(dest);
        string prefix = Path.GetFullPath(dest) + Path.DirectorySeparatorChar;
        using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream("classroom"))
        using (var zip = new ZipArchive(data, ZipArchiveMode.Read, false, Encoding.UTF8))
        {
            long total = 0, done = 0;
            foreach (var entry in zip.Entries) total += entry.Length + 65536;
            var parents = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var buffer = new byte[131072];
            foreach (ZipArchiveEntry file in zip.Entries)
            {
                if (cancelled) throw new OperationCanceledException();
                string path = Path.GetFullPath(Path.Combine(dest, file.FullName));
                if (!path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException();
                if (parents.Add(Path.GetDirectoryName(path)))
                {
                    string parent = dest;
                    foreach (string part in file.FullName.Split('/'))
                    {
                        parent = Path.Combine(parent, part);
                        if (parent == path) break;
                        DirectoryForApp(parent);
                    }
                }
                using (var input = file.Open())
                using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    int size;
                    while ((size = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        if (cancelled) throw new OperationCanceledException();
                        output.Write(buffer, 0, size);
                        done += size;
                        Volatile.Write(ref percent, (int)(done * 97 / total));
                    }
                    if (output.Length != file.Length) throw new InvalidDataException();
                    done += 65536;
                }
            }
        }
        if (!Verified(dest, true) || !VerifyCode(dest)) throw new InvalidDataException();
        Volatile.Write(ref percent, 100);
    }

    static System.Drawing.Icon LaunchIcon()
    {
        try { return System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
        catch (ArgumentException) { return null; }
        catch (System.ComponentModel.Win32Exception) { return null; }
    }

    static void Prepare(string pending, EventWaitHandle attention)
    {
        bool updating = pending == null;
        Action prepare = delegate {
            if (!updating) { Unpack(pending); return; }
            Console.WriteLine("ready");
            Console.Out.Flush();
            Console.ReadLine();
        };
        using (var icon = LaunchIcon())
        using (var mark = icon == null ? null : icon.ToBitmap())
        using (var form = new Form())
        using (var timer = new System.Windows.Forms.Timer())
        {
            form.Text = Title;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.MinimizeBox = false;
            form.MaximizeBox = false;
            form.AutoScaleMode = AutoScaleMode.Dpi;
            form.Font = System.Drawing.SystemFonts.MessageBoxFont;
            form.ClientSize = new System.Drawing.Size(380, 128);
            var label = new Label { Left = 22, Top = 20, Width = 338, Height = 56,
                Text = updating
                    ? "새 판으로 바꾸는 중입니다.\r\n2분쯤 걸립니다."
                    : "처음 한 번만 준비하고 있어요.\r\n1분쯤 걸릴 수 있어요." };
            var bar = new ProgressBar { Left = 22, Top = 86, Width = 336, Height = 18 };
            if (updating)
            {
                bar.Style = ProgressBarStyle.Marquee;
                form.ControlBox = false;
            }
            if (mark != null)
            {
                form.Icon = icon;
                form.Controls.Add(new PictureBox { Left = 22, Top = 20, Width = 32, Height = 32,
                    Image = mark, SizeMode = PictureBoxSizeMode.Zoom });
                label.Left += 44;
                label.Width -= 44;
            }
            form.Controls.Add(label);
            form.Controls.Add(bar);
            if (Quiet)
            {
                var handle = form.Handle;
                Console.Error.WriteLine("preparing");
                prepare();
                return;
            }
            var worker = new System.ComponentModel.BackgroundWorker();
            Exception error = null;
            bool finished = false;
            worker.DoWork += delegate { prepare(); };
            worker.RunWorkerCompleted += delegate(object sender, System.ComponentModel.RunWorkerCompletedEventArgs e)
            {
                error = e.Error;
                finished = true;
                form.Close();
            };
            form.FormClosing += delegate(object sender, FormClosingEventArgs e)
            {
                if (!finished)
                {
                    e.Cancel = true;
                    if (updating) return;
                    cancelled = true;
                    label.Text = "준비를 멈추고 있어요.";
                }
            };
            timer.Interval = 100;
            timer.Tick += delegate
            {
                if (!updating) bar.Value = Volatile.Read(ref percent);
                if (attention.WaitOne(0)) form.Activate();
            };
            form.Shown += delegate { timer.Start(); worker.RunWorkerAsync(); };
            Application.Run(form);
            if (error != null) throw error;
            if (!finished || cancelled) throw new OperationCanceledException();
        }
    }

    static string CachedProgram()
    {
        var local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (String.IsNullOrEmpty(local) || !Path.IsPathRooted(local)) throw new IOException();
        var home = Path.Combine(local, "JeonbukClassroom02");
        var cache = Path.Combine(home, "runtime");
        var initial = Path.Combine(cache, Edition);
        var pointer = initial + ".current";
        var last = Path.Combine(cache, "last-release");
        var channel = @"Local\JeonbukClassroom02-runtime";
        using (var attention = new EventWaitHandle(false, EventResetMode.AutoReset, channel + "-bring"))
        using (var guard = new Mutex(false, channel))
        {
            try
            {
                if (!guard.WaitOne(0))
                {
                    attention.Set();
                    return null;
                }
            }
            catch (AbandonedMutexException) { }
            try
            {
                DirectoryForApp(home);
                DirectoryForApp(cache);
                var target = initial;
                if (File.Exists(pointer))
                {
                    CheckDirectory(pointer);
                    Guid suffix;
                    if (!Guid.TryParseExact(File.ReadAllText(pointer), "N", out suffix)) throw new IOException();
                    target += "-" + suffix.ToString("N");
                }
                if (File.Exists(last)) CheckDirectory(last);
                if (Verified(target))
                {
                    if (File.Exists(last) && File.ReadAllText(last) == Edition) return target;
                    if (VerifyCode(target))
                    {
                        MarkRelease(last, Edition);
                        return target;
                    }
                }
                var pending = initial + ".unpacking";
                var owner = pending + ".owner";
                if (Directory.Exists(pending) && !File.Exists(owner))
                {
                    pending += "-" + Guid.NewGuid().ToString("N");
                    owner = pending + ".owner";
                }
                if (File.Exists(owner))
                {
                    CheckDirectory(owner);
                    if (File.ReadAllText(owner) != Edition) throw new IOException();
                }
                if (Directory.Exists(pending))
                {
                    CheckDirectory(pending);
                    var ours = Manifest();
                    var partial = new List<FileInfo>();
                    foreach (var file in Files(new DirectoryInfo(pending)))
                    {
                        var name = Key(file.FullName.Substring(pending.Length + 1));
                        if (!ours.ContainsKey(name)) throw new IOException();
                        partial.Add(file);
                    }
                    foreach (var file in partial) file.Delete();
                }
                CheckSpace(cache);
                if (!File.Exists(owner)) MarkRelease(owner, Edition);
                if (File.Exists(pending + ".times")) CheckDirectory(pending + ".times");
                File.Delete(pending + ".times");
                if (changing) Unpack(pending);
                else Prepare(pending, attention);
                string next = null;
                if (Directory.Exists(target) || File.Exists(pointer))
                {
                    next = Guid.NewGuid().ToString("N");
                    target = initial + "-" + next;
                }
                File.Delete(target + ".times");
                File.Move(pending + ".times", target + ".times");
                Directory.Move(pending, target);
                if (next != null) MarkRelease(pointer, next);
                MarkRelease(last, Edition);
                try { File.Delete(owner); } catch (IOException) { }
                return target;
            }
            finally { guard.ReleaseMutex(); }
        }
    }

    static void MarkRelease(string path, string value)
    {
        var pending = path + "." + Guid.NewGuid().ToString("N");
        File.WriteAllText(pending, value);
        if (File.Exists(path)) File.Replace(pending, path, null);
        else File.Move(pending, path);
    }
#endif

    static int Fail(string message)
    {
        Notify(message);
        return 2;
    }

    static void Notify(string message)
    {
        if (Environment.GetEnvironmentVariable("ORCA_BACKGROUND_LAUNCH") == "1")
            Console.Error.WriteLine(message);
        else
            MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

#if UPDATE_WAIT
    [STAThread]
    static int Main(string[] args)
    {
        Guid id;
        if (args.Length != 1 || !Guid.TryParseExact(args[0], "N", out id)) return 2;
        try
        {
            bool created;
            using (var attention = new EventWaitHandle(false, EventResetMode.AutoReset, ChangeChannel, out created))
            using (var permit = new EventWaitHandle(false, EventResetMode.ManualReset, ChangeChannel + id.ToString("N")))
            {
                if (!created) { attention.Set(); return 2; }
                Prepare(null, attention);
            }
            return 0;
        }
        catch (Exception) { return 2; }
    }
#else
    [STAThread]
    static int Main()
    {
        try
        {
#if !SINGLE
            string dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "프로그램");
            if (!Ready(dir)) return Fail(ExtractNotice);
#else
            if (UpdatingElsewhere()) return 0;
#endif
            string workroom;
            try { workroom = Workroom(AppDomain.CurrentDomain.BaseDirectory); }
            catch (Exception) { return Fail("이 위치에서는 작업실 폴더를 만들거나 쓸 수 없습니다. " + MoveNotice); }
#if SINGLE
            int previous;
            bool recovery = Int32.TryParse(Environment.GetEnvironmentVariable("JBAI_RECOVER_AFTER"), out previous);
            Environment.SetEnvironmentVariable("JBAI_RECOVER_AFTER", null);
            if (recovery && previous > 0)
            {
                try
                {
                    using (var process = Process.GetProcessById(previous))
                        if (!process.WaitForExit(60000)) return Fail("쓰던 판을 닫은 뒤 다시 열어 주세요.");
                }
                catch (ArgumentException) { } // The previous app has already closed.
            }
            Application.EnableVisualStyles();
            string dir = CachedProgram();
            if (dir == null) return 2;
#endif
            var start = new ProcessStartInfo(Path.Combine(dir, ProgramFile));
            start.WorkingDirectory = dir;
            start.UseShellExecute = false;
            start.EnvironmentVariables["JBAI_WORKROOM"] = workroom;
            if (Environment.GetEnvironmentVariable("ORCA_BACKGROUND_LAUNCH") == "1")
            {
                start.WindowStyle = ProcessWindowStyle.Hidden;
                start.Arguments = "--remote-debugging-port=0";
            }
#if SINGLE
            start.EnvironmentVariables["JBAI_PORTABLE"] = Assembly.GetExecutingAssembly().Location;
            string nonce = Guid.NewGuid().ToString("N");
            start.Arguments = (start.Arguments + " --jbai-launch=" + nonce).TrimStart();
            using (var child = Process.Start(start))
            {
                if (!AfterStart(child, dir, nonce)) return 2;
            }
            if (recovery) Notify("새 판으로 바꾸지 못해 쓰던 판을 다시 열었습니다. 파일을 닫고 쓰기 가능한 폴더에서 다시 시도해 주세요.");
            return 0;
#else
            Process.Start(start);
            return 0;
#endif
        }
        catch (OperationCanceledException) { return 2; }
#if SINGLE
        catch (SpaceError e) { return Fail(e.Message); }
#endif
        catch (IOException e)
        {
            if ((e.HResult & 0xffff) == 112 || (e.HResult & 0xffff) == 39)
            {
#if SINGLE
                try { return Fail(SpaceMessage(NeededSpace(), Available(Environment.GetEnvironmentVariable("LOCALAPPDATA")))); }
                catch (Exception) { }
#endif
                return Fail("저장 공간이 부족합니다. 공간을 비운 뒤 다시 열어 주세요.");
            }
            return Fail("준비를 마치지 못했습니다. 저장 공간과 폴더 쓰기 권한을 확인하고 다시 열어 주세요.");
        }
        catch (Exception)
        {
            return Fail("프로그램을 열지 못했습니다. 저장 공간과 프로그램 파일을 확인해 주세요.");
        }
    }
#endif
}
