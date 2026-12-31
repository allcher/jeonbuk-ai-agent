"""초등 교과별 원문에서 학년군별 표와 해설을 뽑는다. 확인이 끝난 표만 앱에 등록한다."""

import json
import re
import sys
from datetime import date
from pathlib import Path

import fitz

from extract import HERE, ORIGINAL, compact, digest, paragraphs

BOOKS = {5: "국어", 6: "도덕", 7: "사회", 8: "수학", 9: "과학", 10: "실과",
         11: "체육", 12: "음악", 13: "미술", 14: "영어"}
REVISED = {7: 9005, 12: 9021, 14: 9023}
LIFE = {"바": "바른 생활", "슬": "슬기로운 생활", "즐": "즐거운 생활"}
MARKER = re.compile(r"^\[(?:초등학교|중학교)")
HEADING = re.compile(r"^\((\d+)\)\s*(.+)")
CODE = re.compile(r"^(\[[246][가-힣]+\d{2}[-–]\d{2}\]) (.+)$")


def pdf_key(text):
    symbols = str.maketrans({"\ue048": "+", "\ue046": "−", "\ue047": "=", "\ue056": ">", "\ue055": "<"})
    return compact(text).translate(symbols).replace("\U000f0854", "\uf000").replace("\U000f0855", "\uf000")


def page_map(pdf, codes):
    pages = {}
    with fitz.open(pdf) as document:
        for i in range(6, min(len(document), 88)):
            text = document[i].get_text()
            if codes[-1] in "".join(pages.values()) and i - 5 > max(
                n for n, page in pages.items() if codes[-1] in page
            ) + 2:
                break
            fields = text.split("\n", 2)
            if len(fields) != 3 or not fields[1].strip().isdigit():
                continue
            printed = int(fields[1])
            if printed != i - 5:
                raise ValueError(f"{pdf.name} 파일 {i+1}쪽의 인쇄 쪽 확인 필요")
            pages[printed] = pdf_key(fields[2])
    lo = next(n for n, page in pages.items() if codes[0] in page)
    hi = max(n for n, page in pages.items() if codes[-1] in page) + 2
    return {n: p for n, p in pages.items() if lo <= n <= hi}


def locate(pages, sentence, following=""):
    if re.search(r"[\x00-\x1f\ufffc\ufffd]", sentence):
        raise ValueError(f"문단 개체 확인 필요 {sentence!r}")
    target = pdf_key(sentence)
    matches = [n for n, text in pages.items() if target in text]
    if len(matches) > 1 and following:
        matches = [n for n in matches if pdf_key(following)[:20] in pages[n]]
    if len(matches) == 1:
        return {"page": matches[0]}
    if not matches:
        # 표가 끼어 PDF의 글 순서가 달라도 연속 두 쪽에 원문 전체가 있어야 한다.
        pairs = [n for n, text in pages.items() if n + 1 in pages and any(
            target[:cut] in text and target[cut:] in pages[n + 1]
            for cut in range(1, len(target))
        )]
        if len(pairs) == 1:
            return {"page": pairs[0], "endPage": pairs[0] + 1}
    raise ValueError(f"인쇄 쪽 확인 필요 {matches} {sentence[:68]!r}")


def scope(lines, number, band):
    first = next(i for i, t in enumerate(lines) if t.startswith(f"[{band}{BOOKS[number][0]}"))
    start = next(i for i in range(first, -1, -1) if lines[i].startswith("[초등학교"))
    end = next(i for i in range(first + 1, len(lines)) if MARKER.match(lines[i]) or lines[i].startswith("<표 "))
    return lines[start + 1:end]


def entries(lines, number, band):
    areas = []
    part, topic = None, None
    for line in lines:
        title = HEADING.match(line)
        if title:
            area = {"area": title[2], "standards": [], "explanations": [], "considerations": []}
            areas.append(area)
            part, topic = "standards", title[2]
        elif line.startswith("(가) 성취기준 해설"):
            part = "explanations"
        elif line.replace(" ", "") == "(나)성취기준적용시고려사항":
            part = "considerations"
        elif number == 8 and part == "standards" and line in ("무게", "각도"):
            topic = line
        elif number == 9 and line == "<탐구 활동>":
            part = "activities"
        elif number == 8 and re.match(r"[\U000f02b1-\U000f02ca]", line):
            topic = line[1:].strip()
        elif number == 6 and line.startswith("[") and line[1] != str(band):
            continue
        elif part == "standards":
            found = CODE.fullmatch(line)
            if not found or not found[1].startswith(f"[{band}"):
                raise ValueError(line)
            area[part].append({"code": found[1], "topic": topic, "text": found[2]})
        elif part:
            area.setdefault(part, []).append({"text": line})
        else:
            raise ValueError(line)
    return areas


def metadata(number, hwp, pages):
    source = {
        "notice": "교육부 고시 제2022-33호", "published": "2022-12-22",
        "book": hwp.stem, "url": ORIGINAL,
        "announcement": "https://ncic.re.kr/bbs/ncicnotice/view/845.do",
        "file": hwp.name, "sha256": digest(hwp),
        "pdfSha256": digest(hwp.with_suffix(".pdf")), "pages": [min(pages), max(pages)],
        "extracted": date.today().isoformat()
    }
    if number in REVISED:
        idx = REVISED[number]
        source.update({
            "amendment": "국가교육위원회 고시 제2024-3호", "amended": "2024-08-16",
            "url": f"https://ncic.re.kr/book/hwpDownload.do?bookIdx={idx}",
            "pdfUrl": f"https://ncic.re.kr/book/pdfDownload.do?bookIdx={idx}",
            "announcement": "https://ncic.re.kr/bbs/ncicnotice/view/856.do"
        })
    if number == 15:
        source["url"] = "https://ncic.re.kr/bbs/download.do?articleIdx=845&fileName=1675646586839.zip"
    return source


def finish(hwp, number, band, subject, areas):
    codes = [s["code"] for area in areas for s in area["standards"]]
    if not codes or len(set(codes)) != len(codes) or any(not a["standards"] for a in areas):
        raise ValueError(f"{subject} 학년군과 영역 확인 필요")
    pages = page_map(hwp.with_suffix(".pdf"), codes)
    used = []
    for area in areas:
        for key in ["standards", "explanations", "considerations", "activities"]:
            items = area.get(key, [])
            for i, item in enumerate(items):
                sentence = item["text"]
                if "code" in item:
                    sentence = item["code"] + " " + sentence
                item.update(locate(pages, sentence, items[i+1]["text"] if i+1 < len(items) else ""))
                used.extend([item["page"], item.get("endPage", item["page"])])
    return {"subject": subject, "grades": [band - 1, band],
            "source": metadata(number, hwp, used), "areas": areas}


def extract_books(originals, band):
    result = []
    for number, subject in BOOKS.items():
        if (band == 6 and number == 8) or (band < 6 and number == 10) or (band == 2 and number not in (5, 8)):
            continue
        folder = originals if number == 8 else originals / "교과별"
        file = next(folder.glob(f"[[]별책{number}[]]*.hwp"))
        lines = scope(list(paragraphs(file)), number, band)
        result.append(finish(file, number, band, subject, entries(lines, number, band)))
    if band == 2:
        file = next((originals / "교과별").glob("[[]별책15[]]*.hwp"))
        lines = list(paragraphs(file))
        for code, subject in LIFE.items():
            first = next(i for i, t in enumerate(lines) if t.startswith(f"[2{code}01-01]"))
            end = next(i for i in range(first, len(lines)) if lines[i].startswith("3. 교수"))
            result.append(finish(file, 15, band, subject, entries(lines[first - 1:end], 15, band)))
    return result


if __name__ == "__main__":
    grade = int(sys.argv[2])
    tables = extract_books(Path(sys.argv[1]), grade)
    for table in tables:
        print(table["subject"], table["source"]["pages"],
              *(sum(len(a[k]) for a in table["areas"]) for k in ("standards", "explanations", "considerations")))
    data = json.dumps(tables, ensure_ascii=False, indent=2) + "\n"
    (HERE / f"books-{grade-1}{grade}.json").write_bytes(data.encode("utf-8"))
