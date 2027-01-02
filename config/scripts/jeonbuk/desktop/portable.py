"""Build both Windows launchers from the same staged app without running either."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile


def build(stage, output, *, single_only=False):
    desktop = Path(__file__).resolve().parent
    info = json.loads((stage / "resources/app/package.json").read_text(encoding="utf8"))
    title = info["productName"]
    file_name = info.get("fileName", title)
    version = info["version"]
    short_name = info["shortName"]
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    output.mkdir(parents=True, exist_ok=False)
    src = (desktop / "Portable.cs").read_text(encoding="utf8")
    code = src.replace("@PRODUCT@", title).replace("@VERSION@", version).replace("@SHORT@", short_name)
    source = output / "Launcher.cs"
    def compile_launcher(exe, flags):
        subprocess.run(
            [str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
             "/debug-", "/reference:System.IO.Compression.dll", "/win32icon:" + str(stage / "classroom.ico"),
             "/out:" + exe.name] + flags + [source.name],
            cwd=output, check=True, timeout=180, creationflags=subprocess.CREATE_NO_WINDOW
        )

    # The visible progress window must not keep the executable being replaced open.
    progress = output / "UpdateWait.exe"
    source.write_text(code.replace("@EDITION@", "wait"), encoding="utf-8-sig")
    compile_launcher(progress, ["/define:SINGLE,UPDATE_WAIT"])
    payload = output / "classroom.zip"
    manifest = []
    hashes = []
    with ZipFile(payload, "x", ZIP_DEFLATED, compresslevel=4) as zipfile:
        digest = hashlib.sha256()
        for item in [*sorted(stage.rglob("*")), progress]:
            if item == stage / "resources/school-bin/UpdateWait.exe":
                continue
            if item.is_symlink():
                raise ValueError("연결 파일은 배포하지 않습니다.")
            if not item.is_file():
                continue
            name = "resources/school-bin/UpdateWait.exe" if item == progress else item.relative_to(stage).as_posix()
            data = item.read_bytes()
            file_hash = hashlib.sha256(data)
            manifest.append(str(len(data)) + " " + name)
            if name.lower().endswith(".exe") or name.startswith(("resources/app/", "resources/src/")):
                hashes.append(file_hash.hexdigest().upper() + " " + name)
            digest.update(name.encode("utf8") + b"\0" + file_hash.digest())
            zipfile.writestr(name, data)
        edition = digest.hexdigest()[:24]
        zipfile.writestr("release.id", edition)
    manifest.append(str(len(edition)) + " release.id")
    (output / "manifest.txt").write_text("\n".join(manifest), encoding="utf8")
    (output / "verify.txt").write_text("\n".join(hashes), encoding="utf8")
    source.write_text(code.replace("@EDITION@", edition), encoding="utf-8-sig")
    launcher = output / "launcher.exe"
    single = output / (file_name + ".exe")
    zipped = output / (file_name + ".zip")
    resources = ["/define:SINGLE", "/resource:classroom.zip,classroom",
                 "/resource:manifest.txt,files", "/resource:verify.txt,verify"]
    targets = [(single, resources)] if single_only else [(launcher, []), (single, resources)]
    for exe, flags in targets:
        compile_launcher(exe, flags)
    if not single_only:
        with ZipFile(zipped, "x", ZIP_DEFLATED, compresslevel=4) as dest, ZipFile(payload) as original:
            dest.write(launcher, file_name + ".exe")
            for name in original.namelist():
                dest.writestr("프로그램/" + name, original.read(name))
    result = dict(name=title, version=version, edition=edition, files=len(manifest),
                  download={p.name: dict(bytes=p.stat().st_size, sha256=hashlib.sha256(p.read_bytes()).hexdigest())
                            for p in ([single] if single_only else [single, zipped])})
    (output / "portable.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(),
          single_only="--single-only" in sys.argv[3:])
