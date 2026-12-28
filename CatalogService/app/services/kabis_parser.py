"""Разбор страниц КАБИС.Web (вид «полный») в записи каталога. Без сети и базы."""
import re
from html import unescape

_CARD_START = re.compile(r"(?=<table class='lit)")
_ID = re.compile(r"name='IDBk' value=(\d+)")
_SHELF = re.compile(r"<td COLSPAN=2><b>(.*?)</b></td>", re.S)
_LABEL = re.compile(r"<td align='right'>(.*?)</td>", re.S)
_SIGN = re.compile(r"width='8%'><b>(.*?)</b>", re.S)
_BODY = re.compile(r"<td colspan=2>(.*?)(?:<p class='bak'>|<tr><td colspan=4|\Z)", re.S)
_HEAD = re.compile(r"<b>(.*?)<br>(.*?)</b>(.*)", re.S)
_COPIES = re.compile(r"\*\s*([^,<]*),\s*(\d+)\s*экз", re.S)
_FILE = re.compile(r"<a title='Скачать' href='([^']*)'")
_YEAR = re.compile(r"(?<!\d)(1[5-9]\d\d|20\d\d)(?!\d)")
_ISBN = re.compile(r"ISBN\s*:?\s*((?:\d[\s\-–]*){9,12}[\dXxХх])(?!\d)")
_PAGES = re.compile(r"^\W*(\d{1,4})\s*(?:с|c|б|p|стр|бет|pages)\b", re.I)
_LANGS = {"рус": "ru", "каз": "kk", "eng": "en"}


def text(fragment: str | None) -> str:
    plain = unescape(re.sub(r"<[^>]*>", "", re.sub(r"<br\s*/?>", " ", fragment or "")))
    return re.sub(r"\s+", " ", plain.replace("\xa0", " ")).strip()


def _file(href: str) -> dict | None:
    """Файл лежит в /res/ Кабиса; путь вида C:\\... остался от чужого компьютера, от него годится только имя."""
    link = text(href)
    if re.match(r"https?://", link, re.I):
        return {"name": link, "url": link}
    path = re.sub(r"^/?res/", "", link.replace("\\", "/"), flags=re.I)
    if re.match(r"[a-z]:/|/", path, re.I):
        path = path.rsplit("/", 1)[-1]
    parts = [p for p in path.split("/") if p]
    if not parts or any(p in (".", "..") for p in parts):
        return None
    return {"name": parts[-1], "path": "/".join(parts)}


def parse_card(card: str) -> dict | None:
    number, body = _ID.search(card), _BODY.search(card)
    if not number or not body:
        return None
    main, _, resources = body[1].partition("<div class='desc79'>")
    main, _, holdings = main.partition("<div class=10pt>")
    head = _HEAD.search(main)
    author, title, rest = head.groups() if head else ("", main, "")
    # Описание, пустая строка, ISBN и цена, рубрики и ключевые слова
    imprint, _, notes = rest.partition("<br> <br>")
    imprint = text(imprint)
    areas = [a.strip(" .") for a in re.split(r"\.\s?[-–—]\s?(?=\S)", imprint)]
    # Год бывает и в примечаниях, поэтому сначала ищем обычный вид выходных данных: «Город: Издательство, 2011»
    dated = [a for a in areas[1:] if _YEAR.search(a)]
    published = next((a for a in dated if re.search(r",\s*\d{4}$", a)), dated[0] if dated else None)
    years = _YEAR.findall(published or "")
    pages = next((m for m in map(_PAGES.match, areas[1:]) if m), None)
    isbn = _ISBN.search(text(notes))
    rubrics = notes.split("<br>", 1)[1] if "<br>" in notes else ("" if isbn or "ISBN" in notes else notes)
    subjects, _, keywords = rubrics.partition("<br>- -")
    label = [p for p in (text(x) for x in (_LABEL.search(card) or [""] * 2)[1].split("&nbsp;")) if p]
    lang = next((_LANGS[p.lower()] for p in label if p.lower() in _LANGS), None)
    sign, shelf = _SIGN.search(card), _SHELF.search(card)
    copies = [{"place": text(place), "count": int(n)} for place, n in _COPIES.findall(holdings.replace("&nbsp;", " "))]
    return {
        "id": int(number[1]),
        "title": text(title) or "Без названия",
        "authors": text(author).rstrip(",") or None,
        "year": years[-1] if years else None,
        "published": published or None,
        "pages": int(pages[1]) if pages else None,
        "lang": lang,
        "kind": next((p for p in label if p.lower() not in _LANGS), None),
        "isbn": re.sub(r"[\s–-]", "", isbn[1]).upper().replace("Х", "X") if isbn else None,
        "bbk": text(shelf[1]) or None if shelf else None,
        "author_sign": text(sign[1]) or None if sign else None,
        "subjects": [s for s in (x.strip(" .") for x in re.split(r"(?:^|\s)\d{1,2}\.\s+", text(subjects))) if s],
        "keywords": [k for k in (x.strip(" .") for x in re.split(r"\s[-–]\s", text(keywords))) if k],
        "description": " ".join(x for x in (text(author), text(title), imprint) if x),
        "copies": copies,
        "files": [f for f in map(_file, _FILE.findall(resources)) if f],
    }


def parse_page(page: str) -> list[dict]:
    return [book for book in map(parse_card, _CARD_START.split(page)[1:]) if book]
