"""Windows용 설치 전후 비교. 바깥 파일은 열지 않고 메타데이터만 수집한다."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import time

if sys.platform != "win32":
    sys.exit("Windows에서 실행해 주세요.")

import psutil
import winreg

GUID = "2b325ec9-0ed1-575f-ad70-e08307aee879"
HKCU = winreg.HKEY_CURRENT_USER
REAL_DATA = "실제 저장 자리"


def timestamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat(timespec="milliseconds")


def digest(text):
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def registry(root, name, value=None, view=winreg.KEY_WOW64_64KEY):
    try:
        with winreg.OpenKey(root, name, 0, winreg.KEY_READ | view) as key:
            if value is None:
                count, values, updated = winreg.QueryInfoKey(key)
                return dict(subkeys=count, values=values, modified=timestamp(updated / 1e7 - 11644473600))
            data, kind = winreg.QueryValueEx(key, value)
            return dict(type=kind, length=len(data), fingerprint=digest(data))
    except FileNotFoundError:
        return None


def folder(root, names=None):
    private = root.name == "JeonbukClassroom02"
    files = 0
    size = 0
    latest = 0
    skipped = 0
    fingerprint = hashlib.sha256()
    try:
        resolved = root.resolve(strict=True)
        if resolved.name.lower() != root.name.lower() or resolved.drive.startswith("\\\\"):
            raise ValueError("비교할 폴더의 연결 대상이 달라졌습니다.")
        if root.name in ("JeonbukAgent", "JeonbukClassroom02") and resolved != root:
            raise ValueError("확인할 폴더가 다른 곳에 연결돼 있습니다.")
        root = resolved
        modified = root.lstat().st_mtime
    except FileNotFoundError:
        return None
    stack = [str(root)]
    while stack:
        path = stack.pop()
        try:
            with os.scandir(path) as entries:
                for entry in sorted(entries, key=lambda e: e.name):
                    info = entry.stat(follow_symlinks=False)
                    if private or stat.S_ISREG(info.st_mode):
                        fingerprint.update(json.dumps((entry.path, info.st_size, info.st_mtime_ns)).encode())
                    if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                        skipped += 1
                    elif stat.S_ISDIR(info.st_mode):
                        stack.append(entry.path)
                    elif stat.S_ISREG(info.st_mode):
                        files += 1
                        size += info.st_size
                        latest = max(latest, info.st_mtime)
                        if names is not None:
                            names[entry.path[len(str(root)) + 1:]] = (info.st_size, info.st_mtime_ns)
        except FileNotFoundError:
            skipped += 1
    return dict(files=files, size=size, folderModified=timestamp(modified),
                latest=timestamp(latest) if latest else None, skipped=skipped, fingerprint=fingerprint.hexdigest())


def real_data_fingerprint(local):
    try:
        metadata = folder(local / "JeonbukClassroom02")
    except OSError:
        sys.exit("실제 저장 자리를 확인하지 못했습니다. 시험을 멈춰 주세요.")
    return digest(json.dumps(metadata, sort_keys=True))


def snapshot(names):
    started = time.time()
    roaming = Path(os.environ["APPDATA"])
    local = Path(os.environ["LOCALAPPDATA"])
    desktop_key = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
    with winreg.OpenKey(HKCU, desktop_key) as key:
        desktop = Path(os.path.expandvars(winreg.QueryValueEx(key, "Desktop")[0]))
    links = {}
    legacy_links = {}
    for root in [desktop, roaming / "Microsoft/Windows/Start Menu/Programs",
                 roaming / "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar",
                 Path(os.environ["PUBLIC"]) / "Desktop",
                 Path(os.environ["ProgramData"]) / "Microsoft/Windows/Start Menu/Programs"]:
        if not root.exists() or root.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            continue
        for link in root.glob("Orca*.lnk"):
            info = link.lstat()
            links[str(link)] = [info.st_size, timestamp(info.st_mtime)]
        for link in root.glob("전북AI 에이전트.lnk"):
            info = link.lstat()
            legacy_links[str(link)] = [info.st_size, timestamp(info.st_mtime)]
    processes = {p.pid: p.info for p in psutil.process_iter(["name", "create_time", "ppid", "exe"])
                 if (p.info["name"] or "").lower() == "orca.exe" and p.info["create_time"]}
    program = local / "Programs/Orca/Orca.exe"
    data = {
        "프로세스": {str(pid): timestamp(row["create_time"]) for pid, row in processes.items()},
        "본체": {str(pid): timestamp(row["create_time"]) for pid, row in processes.items()
               if row["exe"] and Path(row["exe"]) == program and row["ppid"] not in processes},
        "Programs": folder(local / "Programs/Orca"),
        "Roaming": folder(roaming / "Orca", names),
        "사용자 PATH": registry(HKCU, "Environment", "Path"),
        "orca://": registry(winreg.HKEY_CLASSES_ROOT, r"orca\shell\open\command", ""),
        "바로가기": links,
        "첫 판 설치 폴더": folder(local / "Programs/JeonbukAgent"),
        "첫 판 바로가기": legacy_links,
        REAL_DATA: real_data_fingerprint(local),
    }
    for hive, handle in [("HKCU", HKCU), ("HKLM", winreg.HKEY_LOCAL_MACHINE)]:
        for key in [r"Software", r"Software\Microsoft\Windows\CurrentVersion\Uninstall"]:
            name = key + "\\" + GUID
            data[hive + "\\" + name] = registry(handle, name)
        legacy = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\JeonbukAgent"
        for bits, view in [(64, winreg.KEY_WOW64_64KEY), (32, winreg.KEY_WOW64_32KEY)]:
            data[f"{hive}({bits})\\{legacy}"] = registry(handle, legacy, view=view)
    return {"started": started, "at": time.time(), "data": data}


def compare(before, after):
    a, b = before["data"], after["data"]
    return {k: {"before": v, "after": b[k]} for k, v in a.items() if v != b[k]}


def changes(before, after):
    return {
        "added": sorted(after.keys() - before.keys()),
        "modified": sorted(k for k in before.keys() & after.keys() if before[k] != after[k]),
        "removed": sorted(before.keys() - after.keys()),
    }


def index(names):
    # Only changed names leave memory. A missing file is reported by count.
    return {digest(k): digest(str(v)) for k, v in names.items()}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--baseline", type=int, help="설치 없이 비교할 간격(초)")
    group.add_argument("--before", type=Path, help="설치 전에 이 도구로 저장한 기록")
    parser.add_argument("--rounds", type=int, default=1, help="평소 변화를 잴 횟수")
    args = parser.parse_args()
    if args.output.suffix.lower() != ".json" or args.output.exists():
        parser.error("새 JSON 기록 경로를 지정해 주세요.")
    if not 1 <= args.rounds <= 10 or (args.rounds != 1 and not args.baseline):
        parser.error("--rounds는 --baseline과 함께 1부터 10까지 지정해 주세요.")
    result = {"format": "jbai-orca-4"}
    names = {}
    if args.before:
        if args.before.suffix.lower() != ".json":
            parser.error("앞서 만든 JSON 기록을 지정해 주세요.")
        before = json.loads(args.before.read_text(encoding="utf-8"))
        if before.get("format") != result["format"] or "roamingIndex" not in before:
            parser.error("설치 직전에 옵션 없이 만든 기록을 지정해 주세요.")
        after = snapshot(names)
        elapsed = after["started"] - before["sample"]["at"]
        if elapsed < 0 or elapsed > 3600:
            parser.error("한 시간 안에 잰 앞뒤 기록만 견줄 수 있습니다.")
        result["change"] = compare(before["sample"], after)
        diff = changes(before["roamingIndex"], index(names))
        current = {digest(k): k for k in names}
        result["roamingChange"] = {
            "added": sorted(current[k] for k in diff["added"]),
            "modified": sorted(current[k] for k in diff["modified"]),
            "removedCount": len(diff["removed"]),
        }
        result["sample"] = after
        seconds = elapsed
    elif args.baseline is not None:
        if not 1 <= args.baseline <= 3600:
            parser.error("1초부터 3600초까지 지정해 주세요.")
        seconds = args.baseline
    else:
        result["sample"] = snapshot(names)
        result["roamingIndex"] = index(names)
        seconds = None
    if seconds is not None:
        start = result.get("sample") or snapshot(names)
        result["reference"] = [start]
        result["normal"] = {}
        result["roamingIdle"] = []
        for _ in range(args.rounds):
            if REAL_DATA in result.get("change", {}) or REAL_DATA in result["normal"]:
                break
            time.sleep(seconds)
            following = {}
            finish = snapshot(following)
            result["reference"].append(finish)
            result["normal"].update(compare(start, finish))
            result["roamingIdle"].append(changes(names, following))
            start, names = finish, following
        result["intervalSeconds"] = round(seconds, 2)
        if args.before:
            result["onlyDuringChange"] = sorted(result["change"].keys() - result["normal"].keys())
            result["alsoChangedWhileIdle"] = sorted(result["change"].keys() & result["normal"].keys())
            print("앞뒤에만 달라짐", result["onlyDuringChange"])
            print("가만히 둬도 달라짐(개별 확인 필요)", result["alsoChangedWhileIdle"])
            print("Roaming 변경", result["roamingChange"])
        else:
            print("설치 없이 바뀐 항목", sorted(result["normal"]))
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, indent=2)
    if REAL_DATA in result.get("change", {}) or REAL_DATA in result.get("normal", {}):
        sys.exit("실제 저장 자리가 바뀌었습니다. 시험을 멈춰 주세요.")


if __name__ == "__main__":
    main()
