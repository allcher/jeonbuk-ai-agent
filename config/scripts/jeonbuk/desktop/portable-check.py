"""Check the launcher in synthetic Windows folders with a four-file archive."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid
from zipfile import ZipFile


fixture = r'''
internal static partial class Portable
{
    static long free = 100;
    static bool fail;
    static bool Refused(string dir)
    {
        try { Workroom(dir); return false; }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return true; }
    }
    static void CheckWorkroom()
    {
        string dir = Path.Combine(Environment.CurrentDirectory, "OneDrive - 지어낸 교실 (1)");
        Directory.CreateDirectory(dir);
        string room = Workroom(dir + "\\");
        Check(room == Path.Combine(dir, "작업실") && Directory.Exists(room), "new workroom");
        string keep = Path.Combine(room, "남길 글.txt");
        File.WriteAllText(keep, "그대로");
        Check(Workroom(dir) == room && File.ReadAllText(keep) == "그대로", "reuse workroom");
        string blocked = Directory.CreateDirectory(Path.Combine(dir, "쓰기 불가")).FullName;
        var info = new DirectoryInfo(blocked);
        var denied = info.GetAccessControl();
        var rule = new System.Security.AccessControl.FileSystemAccessRule(
            System.Security.Principal.WindowsIdentity.GetCurrent().User,
            System.Security.AccessControl.FileSystemRights.CreateFiles | System.Security.AccessControl.FileSystemRights.CreateDirectories,
            System.Security.AccessControl.AccessControlType.Deny);
        denied.AddAccessRule(rule);
        try { info.SetAccessControl(denied); Check(Refused(blocked), "read only"); }
        finally { denied.RemoveAccessRuleSpecific(rule); info.SetAccessControl(denied); }
        string another = Directory.CreateDirectory(Path.Combine(dir, "같은 이름")).FullName;
        File.WriteAllText(Path.Combine(another, "작업실"), "file");
        Check(Refused(another) && File.ReadAllText(Path.Combine(another,"작업실"))=="file", "file collision");
        Check(Refused(Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"Temp1_시험.zip")).FullName), "archive temporary folder");
        Environment.SetEnvironmentVariable("ProgramFiles", dir);
        Check(Refused(dir), "program folder");
        Environment.SetEnvironmentVariable("ProgramFiles", null);
    }
    static void Check(bool ok, string step)
    {
        if (!ok)
        {
            Console.Error.WriteLine("FAIL " + step);
            throw new Exception(step);
        }
        Console.WriteLine("OK " + step);
    }
    static string Copy(string cache, char tag)
    {
        string id = new String(tag, 24);
        string dir = Path.Combine(cache, id);
        Directory.CreateDirectory(dir);
        string app = Path.Combine(dir, ProgramFile);
        File.Copy(Assembly.GetExecutingAssembly().Location, app);
        Directory.CreateDirectory(Path.Combine(dir, "resources", "app"));
        Directory.CreateDirectory(Path.Combine(dir, "resources", "school-bin"));
        File.WriteAllText(Path.Combine(dir, "release.id"), id);
        File.WriteAllText(Path.Combine(dir, "resources", "app", "entry.cjs"), "test");
        File.WriteAllText(Path.Combine(dir, "resources", "school-bin", "opencode.exe"), "test");
        using (var writer = new StreamWriter(dir + ".times"))
            foreach (var file in Files(new DirectoryInfo(dir)))
                writer.WriteLine(file.LastWriteTimeUtc.Ticks + " " + Key(file.FullName.Substring(dir.Length+1)));
        return dir;
    }
    internal static void Exercise()
    {
        string baseDir = Path.Combine(Environment.CurrentDirectory, "JeonbukClassroom02");
        Check(Environment.GetEnvironmentVariable("LOCALAPPDATA") == Environment.CurrentDirectory, "test root");
        CheckWorkroom();
        string cache = Path.Combine(baseDir, "runtime");
        string pending = Path.Combine(cache, Edition + ".unpacking");
        Console.WriteLine(SpaceMessage(988581447, 420000000));
        Check(Main() == 2 && !Directory.Exists(pending), "low space");
        free = 4000000000L;
        fail = true;
        try { CachedProgram(); throw new Exception("write fault not raised"); }
        catch (IOException) { }
        Check(Directory.Exists(pending) && !File.Exists(pending + ".times") &&
              !Directory.Exists(Path.Combine(cache, Edition)), "incomplete");
        fail = false;
        string active = CachedProgram();
        Check(Verified(active) && !Directory.Exists(pending) && CachedProgram() == active, "recovered");
        string old = Copy(cache, 'a'), previous = Copy(cache, 'b'), locked = Copy(cache, 'c');
        string extra = Copy(cache, 'd'), linked = Copy(cache, 'e'), foreign = Copy(cache, 'f');
        string running = Copy(cache, '1');
        File.Delete(foreign + ".times");
        File.WriteAllText(Path.Combine(extra, "자료.txt"), "save");
        string outside = Path.Combine(baseDir, "profile");
        Directory.CreateDirectory(Path.Combine(outside, "school-originals"));
        foreach (var name in new [] {"jeonbuk-key.bin","agent-session-domain.db",@"school-originals\sample.bak"})
            File.WriteAllText(Path.Combine(outside,name), "sample");
        string junction = Path.Combine(linked, "연결");
        var make = new ProcessStartInfo("powershell.exe", "-NoProfile -NonInteractive -Command \"New-Item -ItemType Junction -Path 'JeonbukClassroom02/runtime/" + Path.GetFileName(linked) + "/연결' -Target 'JeonbukClassroom02/profile' -ErrorAction Stop | Out-Null\"")
            { UseShellExecute=false, CreateNoWindow=true };
        using (var p = Process.Start(make)) { Check(p.WaitForExit(10000) && p.ExitCode==0 && Directory.Exists(junction),"junction"); }
        Directory.Move(junction, Path.Combine(linked,"작업실"));
        Check(Refused(linked), "workroom junction");
        Directory.Move(Path.Combine(linked,"작업실"), junction);
        File.WriteAllText(Path.Combine(cache,"recent-ready"),Path.GetFileName(previous)+"\n"+Path.GetFileName(old));
        Check(Directory.Exists(old), "retained until ready");
        using(var held = File.Open(Path.Combine(locked,ProgramFile),FileMode.Open,FileAccess.Read,FileShare.Read))
        using(var self=Process.GetCurrentProcess())
        using(var other=Process.Start(new ProcessStartInfo(Path.Combine(running,ProgramFile),"hold"){UseShellExecute=false,CreateNoWindow=true}))
        {
            try
            {
                string nonce=Guid.NewGuid().ToString("N");
                string file=Path.Combine(cache,".started-"+nonce);
                File.WriteAllText(file,"0");
                AfterStart(self,active,nonce);
                Check(Directory.Exists(old),"wrong receipt");
                File.WriteAllText(file,self.Id.ToString());
                AfterStart(self,active,nonce);
                Check(!Directory.Exists(old) && !File.Exists(old+".times"), "expired");
                Check(Directory.Exists(active) && Directory.Exists(previous), "current and previous");
                Check(File.Exists(Path.Combine(locked,ProgramFile)), "locked");
                Check(File.Exists(Path.Combine(running,"release.id")), "running");
                Check(File.Exists(Path.Combine(extra,"자료.txt")) && File.Exists(Path.Combine(extra,ProgramFile)), "unlisted");
                Check(Directory.Exists(foreign) && Directory.Exists(junction),"unmarked and linked");
                foreach(var name in new [] {"jeonbuk-key.bin","agent-session-domain.db",@"school-originals\sample.bak"})
                    Check(File.ReadAllText(Path.Combine(outside,name))=="sample","profile");
            }
            finally
            {
                if (!other.HasExited) other.Kill();
                Check(other.WaitForExit(3000), "test process exited");
            }
        }
        Directory.Delete(junction,false);
        // Windows can still hold a mapped executable briefly after the process exits.
        for (int attempt = 0; ; attempt++)
        {
            Collect(active);
            bool held = Directory.Exists(locked), live = Directory.Exists(running);
            bool kept = Directory.Exists(previous);
            if (!held && !live && kept) break;
            if (attempt == 0 || attempt == 20)
                Console.Error.WriteLine("retry {0}: locked={1}, running={2}, previous={3}", attempt, held, live, kept);
            if (!kept || attempt == 20) break;
            Thread.Sleep(50);
        }
        Check(!Directory.Exists(locked) && !Directory.Exists(running) && Directory.Exists(previous), "retry");
        Console.WriteLine("PASS: low space, broken write, extraction and warm start, startup receipt, two editions, lock, running, unknown, junction, profile and retry");
    }
}
class Probe {
    [STAThread]
    static void Main(string[] args) {
        Console.OutputEncoding=Encoding.UTF8;
        if(args.Length>0){ Thread.Sleep(20000); return; }
        Portable.Exercise();
    }
}
'''


def test(root):
    edition = "0" * 24
    files = {"Test.exe": b"sample", "release.id": edition.encode(),
             "resources/app/entry.cjs": b"sample", "resources/school-bin/opencode.exe": b"engine"}
    with ZipFile(root / "tiny.zip", "x") as archive:
        for name, value in files.items():
            archive.writestr(name, value)
    (root / "files").write_text("\n".join(f"{len(value)} {name}" for name, value in files.items()))
    (root / "verify").write_text("\n".join(
        f"{hashlib.sha256(value).hexdigest().upper()} {name}" for name, value in files.items()))
    code = Path(__file__).with_name("Portable.cs").read_text(encoding="utf8")
    for token, value in {
        "@PRODUCT@": "시험용", "@SHORT@": "Test", "@EDITION@": edition, "@VERSION@": "0.0.1",
        "internal static class Portable": "internal static partial class Portable",
        "JeonbukClassroom02-runtime": uuid.uuid4().hex,
        "return new DriveInfo(Path.GetPathRoot(cache)).AvailableFreeSpace;": "return free;",
        "output.Write(buffer, 0, size);": 'output.Write(buffer, 0, size); if(fail) throw new IOException();',
    }.items():
        assert token in code, token
        code = code.replace(token, value)
    (root / "probe.cs").write_text(code + fixture, encoding="utf-8-sig")
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    scratch = root / "시험 임시"
    scratch.mkdir()
    env = dict(os.environ, LOCALAPPDATA=str(root), ORCA_BACKGROUND_LAUNCH="1",
               TEMP=str(scratch), TMP=str(scratch))
    env.pop("JBAI_DESKTOP_PROFILE", None)
    opts = dict(cwd=root, creationflags=subprocess.CREATE_NO_WINDOW, env=env, check=True, timeout=40)
    subprocess.run([str(compiler), "/nologo", "/target:exe", "/main:Probe", "/platform:x64",
                    "/reference:System.IO.Compression.dll", "/define:SINGLE", "/resource:files,files",
                    "/resource:verify,verify", "/resource:tiny.zip,classroom", "probe.cs"], **opts)
    result = subprocess.run([str(root / "probe.exe")], stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, **dict(opts, check=False))
    text = result.stdout.decode("utf-8-sig")
    assert not result.returncode and "PASS:" in text and "1GB" in text and "0.4GB" in text, text
    print(text)


if __name__ == "__main__":
    if os.name != "nt" or len(sys.argv) != 2:
        raise SystemExit("Windows 시험용 폴더를 지정해 주세요.")
    with tempfile.TemporaryDirectory(dir=Path(sys.argv[1]).resolve(strict=True)) as folder:
        test(Path(folder))
