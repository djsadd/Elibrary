"""Загрузка каталога и файлов из КАБИС.Web. В КАБИС ничего не пишется."""
import hashlib
import hmac
import logging
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import requests
from sqlalchemy import delete, or_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.kabis import KabisBook, KabisSync
from app.services.kabis_parser import parse_page

log = logging.getLogger(__name__)
PAGE = 300  # наибольший размер страницы в КАБИС.Web
STALE = timedelta(minutes=5)  # дольше страница не грузится: значит, загрузка оборвалась вместе с сервисом
LINK_TTL = 2 * 60 * 60
LINK_KEY = secrets.token_bytes(32)  # свой у каждого запуска: сервис работает одним процессом, после перезапуска ссылку берут заново


class KabisError(Exception):
    """Код ошибки для интерфейса."""


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def base_url() -> str:
    url = settings.KABIS_URL.strip().rstrip("/")
    if not url:
        raise KabisError("kabis_off")
    return url


def _session() -> requests.Session:
    session = requests.Session()
    session.trust_env = False
    return session


# --- каталог ---

def fetch_pages():
    """Отдаёт (всего записей, книги страницы). Пустой запрос в КАБИС означает «все книги»."""
    url = base_url() + "/Default.asp"
    with _session() as session:
        def get(params: dict) -> str:
            try:
                response = session.get(url, params={"sign": 1, "dbid": "BOOKS", "view": 2, "RowCnt": PAGE, **params},
                                       timeout=(10, 120), allow_redirects=False)
            except requests.RequestException as exc:
                raise KabisError("kabis_unavailable") from exc
            if response.status_code != 200:
                raise KabisError("kabis_unavailable")
            return response.content.decode("cp1251", "replace")

        first = get({"C_All": 0, "txtFind": ""})
        total = re.search(r"Отобрано по запросу:.*?size=3>(\d+)<", first, re.S)
        query = re.search(r"fndcount=(\d+)&qnum=(\d+)", first)
        if not total or (int(total[1]) > PAGE and not query):
            raise KabisError("kabis_changed")
        yield int(total[1]), parse_page(first)
        for start in range(PAGE + 1, int(total[1]) + 1, PAGE):
            yield int(total[1]), parse_page(get({"fndcount": query[1], "qnum": query[2], "startnum": start}))


def _search_text(book: dict) -> str:
    return " ".join(str(x) for x in (book["description"], book["isbn"], book["bbk"], *book["subjects"], *book["keywords"]) if x).lower()


def _save(db: Session, books: list[dict]) -> None:
    known = {b.id: b for b in db.query(KabisBook).filter(KabisBook.id.in_([b["id"] for b in books]))}
    for data in books:
        row = known.get(data["id"])
        if not row:
            row = known[data["id"]] = KabisBook(id=data["id"])
            db.add(row)
        for field, value in {**data, "has_files": bool(data["files"]), "search": _search_text(data)}.items():
            setattr(row, field, value)


def status(db: Session) -> dict:
    row = db.get(KabisSync, 1)
    running = bool(row and row.state == "running" and row.heartbeat > _now() - STALE)
    state = "idle" if not row else "failed" if row.state == "running" and not running else row.state
    return {
        "enabled": bool(settings.KABIS_URL.strip()), "state": state,
        "done": row.done if row else 0, "total": row.total if row else 0,
        "error": "kabis_interrupted" if row and row.state == "running" and not running else row.error if row else None,
        "finished_at": row.finished_at.isoformat() + "Z" if row and row.finished_at else None,
        "books": db.query(KabisBook).count(), "with_files": db.query(KabisBook).filter(KabisBook.has_files).count(),
    }


def claim(db: Session) -> bool:
    """Занять загрузку: одновременно идёт только одна."""
    base_url()
    if not db.get(KabisSync, 1):
        db.add(KabisSync(id=1, state="idle", done=0, total=0))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    taken = db.execute(
        update(KabisSync).where(KabisSync.id == 1, or_(KabisSync.state != "running", KabisSync.heartbeat <= _now() - STALE))
        .values(state="running", done=0, total=0, error=None, heartbeat=_now()).execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    return taken == 1


def run_sync() -> None:
    """Вызывать после claim(). Книги, которых в КАБИС больше нет, удаляются только после полной загрузки."""
    with SessionLocal() as db:
        def progress(**values) -> None:
            db.execute(update(KabisSync).where(KabisSync.id == 1).values(heartbeat=_now(), **values))
            db.commit()
        try:
            seen: set[int] = set()
            total = 0
            for total, books in fetch_pages():
                if not books:
                    raise KabisError("kabis_changed")
                _save(db, books)
                seen.update(b["id"] for b in books)
                progress(done=len(seen), total=total)
            if len(seen) != total:
                raise KabisError("kabis_incomplete")
            gone = {i for (i,) in db.query(KabisBook.id)} - seen
            for chunk in (list(gone)[i:i + 500] for i in range(0, len(gone), 500)):
                db.execute(delete(KabisBook).where(KabisBook.id.in_(chunk)).execution_options(synchronize_session=False))
            progress(state="done", finished_at=_now())
        except Exception as exc:
            db.rollback()
            log.exception("KABIS sync failed")
            progress(state="failed", error=str(exc) if isinstance(exc, KabisError) else "kabis_failed")


# --- файлы ---

def file_url(file: dict) -> str:
    return f"{base_url()}/res/{quote(file['path'])}"


def file_exists(file: dict) -> bool:
    try:
        with _session() as session:
            return session.head(file_url(file), timeout=(5, 20), allow_redirects=False).status_code == 200
    except requests.RequestException as exc:
        raise KabisError("kabis_unavailable") from exc


def open_file(file: dict, range_header: str | None) -> requests.Response:
    headers = {"Accept-Encoding": "identity", **({"Range": range_header} if range_header else {})}
    try:
        session = _session()
        return session.get(file_url(file), headers=headers, stream=True, timeout=(5, 60), allow_redirects=False)
    except requests.RequestException as exc:
        raise KabisError("kabis_unavailable") from exc


def _signature(book_id: int, number: int, expires: int) -> str:
    return hmac.new(LINK_KEY, f"kabis-file:{book_id}:{number}:{expires}".encode(), hashlib.sha256).hexdigest()


def sign_file(book_id: int, number: int) -> dict:
    """Ссылка без токена входа: её открывает сам браузер, поэтому она короткоживущая и только на один файл."""
    expires = int(time.time()) + LINK_TTL
    return {"expires": expires, "signature": _signature(book_id, number, expires)}


def signature_ok(book_id: int, number: int, expires: int, signature: str) -> bool:
    return expires >= time.time() and hmac.compare_digest(_signature(book_id, number, expires).encode(), signature.encode())
