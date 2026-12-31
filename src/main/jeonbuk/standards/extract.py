"""고시 한글 문단을 뽑고 같은 첨부의 PDF에서 인쇄 쪽을 찾는다."""

import hashlib
import json
import re
import struct
import sys
import zlib
from datetime import date
from pathlib import Path

import fitz
import olefile

HERE = Path(__file__).resolve().parent
ORIGINAL = "https://ncic.re.kr/bbs/download.do?articleIdx=845&fileName=1675646584402.zip"
MATH = "[별책8] 수학과 교육과정"
MATH_HASH = "aab8eed59ecf244223d04afad75f4cf5ac5085fadcfc3cf52c2f6d54ddfc7856"
EQUATIONS = {"div": "÷", "{1} over {2}": "1/2", "times": "×", "+": "+", "-": "−", "=": "=", "<": "<", ">": ">"}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def records(data):
    pos = 0
    while pos < len(data):
        head = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        length = head >> 20
        if length == 4095:
            length = struct.unpack_from("<I", data, pos)[0]
            pos += 4
        if pos + length > len(data):
            raise ValueError("한글 문서 레코드가 중간에 끊겼습니다.")
        yield head & 1023, data[pos:pos + length]
        pos += length


def paragraphs(path):
    with olefile.OleFileIO(str(path)) as book:
        compressed = book.openstream("FileHeader").read()[36] & 1
        sections = [p for p in book.listdir() if p[0] == "BodyText"]
        for part in sorted(sections, key=lambda p: int(p[1][7:])):
            raw = book.openstream(part).read()
            text = ""
            for tag, data in records(zlib.decompress(raw, -15) if compressed else raw):
                if tag == 67:
                    if text:
                        yield text
                    text = data.decode("utf-16-le").replace("\x0b敤敱\0\0\0\0\x0b", "\ufffc")
                    text = re.sub(r"([\x01-\x09\x0b\x0c\x0e-\x17]).{6}\1", "", text, flags=re.S)
                    text = text.strip()
                elif tag == 88:
                    size = struct.unpack_from("<H", data, 4)[0]
                    equation = data[6:6 + size * 2].decode("utf-16-le")
                    text = text.replace("\ufffc", EQUATIONS.get(equation, "\ufffd"), 1)
            if text:
                yield text


def compact(value):
    return re.sub(r"\s+", "", value).replace("\ue06d\ue035\ue034", "1/2")


def numbered_pages(pdf, start, end):
    pages = {}
    with fitz.open(pdf) as doc:
        for number in range(start, end + 1):
            header, printed, body = doc[number + 5].get_text().split("\n", 2)
            if printed.strip() != str(number) or "교육과정" not in header:
                raise ValueError(f"{number}쪽 머리글 확인 필요")
            pages[number] = compact(body)
    return pages


def locate(pages, text):
    if re.search(r"[\x00-\x1f\ufffc\ufffd]", text):
        raise ValueError(f"문단 안 개체 확인 필요 {text!r}")
    key = compact(text)
    found = [number for number, body in pages.items() if key in body]
    if len(found) != 1:
        raise ValueError(f"인쇄 쪽 확인 필요 {found} {text!r}")
    return found[0]


def math_table(folder):
    hwp, pdf = (folder / (MATH + suffix) for suffix in (".hwp", ".pdf"))
    if digest(hwp) != MATH_HASH:
        raise ValueError("교육부 고시 제2022-33호 붙임 2의 별책 8을 다시 확인하세요.")
    pages = numbered_pages(pdf, 25, 32)
    sections = []
    lines = iter(paragraphs(hwp))
    next(t for t in lines if t == "[초등학교 5∼6학년]")
    for line in lines:
        if line == "[중학교 1∼3학년]":
            break
        if title := re.fullmatch(r"\(\d\) (.+)", line):
            section = {"area": title[1], "standards": [], "explanations": [], "considerations": []}
            sections.append(section)
            part, topic = "standards", None
        elif re.match(r"[\U000f02b1-\U000f02ca]", line):
            topic = line[1:].strip()
        elif line == "(가) 성취기준 해설":
            part = "explanations"
        elif line == "(나) 성취기준 적용 시 고려 사항":
            part = "considerations"
        else:
            page = locate(pages, line)
            item = {"text": line, "page": page}
            if part == "standards":
                match = re.fullmatch(r"(\[6수\d\d-\d\d\]) (.+)", line)
                if not match or not topic:
                    raise ValueError(line)
                item = {"code": match[1], "topic": topic, "text": match[2], "page": page}
            section[part].append(item)
    else:
        raise ValueError("다음 학년군의 시작점을 찾지 못했습니다.")
    return {
        "subject": "수학", "grades": [5, 6],
        "source": {
            "notice": "교육부 고시 제2022-33호", "published": "2022-12-22",
            "book": MATH, "url": ORIGINAL,
            "announcement": "https://ncic.re.kr/bbs/ncicnotice/view/845.do",
            "file": hwp.name, "sha256": digest(hwp),
            "pdfUrl": "https://ncic.re.kr/book/pdfDownload.do?bookIdx=9006",
            "pdfSha256": digest(pdf), "pages": [25, 32], "extracted": date.today().isoformat()
        },
        "areas": sections
    }


if __name__ == "__main__":
    result = math_table(Path(sys.argv[1]))
    for area in result["areas"]:
        print(area["area"], *(len(area[k]) for k in ("standards", "explanations", "considerations")))
    data = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    (HERE / "math-56.json").write_bytes(data.encode("utf-8"))
