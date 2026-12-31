"""Restrict unattended classroom scripts. Loaded only for a checked Python invocation."""
import json
import os
import sys

_msg = "작업실 밖이라 막았습니다. 필요하면 파일을 이 폴더에 넣어 달라고 부탁하세요."


def _canonical(value):
    return os.path.normcase(os.path.realpath(os.fsdecode(value)))


def _inside(path, roots):
    return any(path == root or path.startswith(root + os.sep) for root in roots)


def _allow(path, write=False):
    if isinstance(path, int):
        return
    if path is None:
        path = os.getcwd()
    if os.fsdecode(path).startswith(("\\\\", "//")):
        raise PermissionError(_msg)
    absolute = _canonical(path)
    if _inside(absolute, _roots) or (not write and _inside(absolute, _library)):
        return
    raise PermissionError(_msg)


def _audit(event, args):
    if event == "open":
        path, mode, flags = args
        write = flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND)
        _allow(path, write or any(ch in (mode or "") for ch in "wax+"))
    elif event in ("os.listdir", "os.scandir", "os.chdir", "os.walk", "glob.glob"):
        _allow(args[0])
    elif event in ("os.mkdir", "os.utime", "os.chmod"):
        _allow(args[0], True)
    elif event in ("shutil.copyfile", "shutil.copymode", "shutil.copystat", "shutil.copytree"):
        _allow(args[0])
        _allow(args[1], True)
    elif event in ("os.remove", "os.rmdir", "os.rename", "os.truncate", "os.symlink",
                   "os.link", "shutil.rmtree", "shutil.move"):
        raise PermissionError("파일을 지우거나 옮기려면 먼저 허락을 받아 주세요.")
    elif event.startswith(("subprocess.", "os.exec", "os.spawn", "os.startfile", "winreg.")) or event in (
        "os.system", "os.posix_spawn", "os.fork", "os.forkpty", "pty.spawn"
    ):
        raise PermissionError(_msg)
    elif _teacher and event.startswith("socket."):
        raise PermissionError("인터넷으로 자료를 보내려면 먼저 허락을 받아 주세요.")


if os.environ.get("JBAI_SCRIPT_ROOTS"):
    try:
        _roots = tuple(_canonical(p) for p in json.loads(os.environ["JBAI_SCRIPT_ROOTS"]))
        _library = tuple(_canonical(p) for p in (sys.base_prefix, sys.prefix))
        _teacher = os.environ.get("JBAI_SCRIPT_TEACHER") == "1"
        if not _roots:
            raise ValueError()
        sys.addaudithook(_audit)
    except Exception:
        sys.exit("작업 폴더를 확인할 수 없어 파이썬을 멈췄습니다.")
