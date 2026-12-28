"""Каталог КАБИС для сотрудников: список, загрузка, файлы."""
from typing import Literal, Optional
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.catalog_common import get_db
from app.models.kabis import KabisBook
from app.services import kabis as svc
from app.utils.authz import require_roles

router = APIRouter(prefix="/kabis", tags=["kabis"])
staff_only = require_roles("admin", "librarian")


def _fail(exc: svc.KabisError):
    raise HTTPException(503, str(exc)) from exc


def book_out(b: KabisBook) -> dict:
    return {
        "id": b.id, "title": b.title, "authors": b.authors, "year": b.year, "published": b.published, "pages": b.pages,
        "lang": b.lang, "kind": b.kind, "isbn": b.isbn, "bbk": b.bbk, "author_sign": b.author_sign,
        "subjects": b.subjects, "keywords": b.keywords, "description": b.description, "copies": b.copies,
        "files": [{"name": f["name"], "url": f.get("url")} for f in b.files],
    }


@router.get("/status", dependencies=[Depends(staff_only)])
def sync_status(db: Session = Depends(get_db)):
    return svc.status(db)


@router.post("/sync", status_code=202, dependencies=[Depends(staff_only)])
def start_sync(tasks: BackgroundTasks, db: Session = Depends(get_db)):
    try:
        if not svc.claim(db):
            raise HTTPException(409, "kabis_running")
    except svc.KabisError as exc:
        _fail(exc)
    tasks.add_task(svc.run_sync)
    return svc.status(db)


@router.get("/books", dependencies=[Depends(staff_only)])
def list_books(q: Optional[str] = Query(None, max_length=200), files: bool = False,
               lang: Optional[Literal["ru", "kk", "en"]] = None,
               limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    query = db.query(KabisBook)
    for word in (q or "").lower().split():
        query = query.filter(KabisBook.search.contains(word, autoescape=True))
    if files:
        query = query.filter(KabisBook.has_files)
    if lang:
        query = query.filter(KabisBook.lang == lang)
    return {"total": query.count(), "items": [book_out(b) for b in query.order_by(KabisBook.id.desc()).offset(offset).limit(limit)]}


def _file(db: Session, book_id: int, number: int) -> dict:
    book = db.get(KabisBook, book_id)
    if not book or number >= len(book.files) or "path" not in book.files[number]:
        raise HTTPException(404, "kabis_file_missing")
    return book.files[number]


@router.post("/books/{book_id}/files/{number}/link", dependencies=[Depends(staff_only)])
def file_link(book_id: int, number: int, db: Session = Depends(get_db)):
    file = _file(db, book_id, number)
    try:
        if not svc.file_exists(file):
            raise HTTPException(404, "kabis_file_missing")
        signed = svc.sign_file(book_id, number)
    except svc.KabisError as exc:
        _fail(exc)
    return {"url": f"/api/catalog/kabis/books/{book_id}/files/{number}?expires={signed['expires']}&signature={signed['signature']}"}


@router.get("/books/{book_id}/files/{number}")
def read_file(request: Request, book_id: int, number: int, expires: int, signature: str = Query(max_length=128),
              db: Session = Depends(get_db)):
    try:
        if not svc.signature_ok(book_id, number, expires, signature):
            raise HTTPException(403, "kabis_link_expired")
        file = _file(db, book_id, number)
        db.close()  # файл может качаться долго: соединение с базой на это время не нужно
        source = svc.open_file(file, request.headers.get("range"))
    except svc.KabisError as exc:
        _fail(exc)
    if source.status_code not in (200, 206, 416):
        source.close()
        raise HTTPException(404, "kabis_file_missing")
    pdf = file["name"].lower().endswith(".pdf")
    headers = {k: source.headers[k] for k in ("Content-Length", "Content-Range", "Accept-Ranges") if k in source.headers}
    # Страница из чужой системы не должна открываться как страница Elib, поэтому в браузере показываем только PDF
    headers["Content-Disposition"] = f"{'inline' if pdf else 'attachment'}; filename*=UTF-8''{quote(file['name'], safe='')}"
    headers["X-Content-Type-Options"] = "nosniff"
    headers["Cache-Control"] = "private, no-store"

    def chunks():
        try:
            yield from source.iter_content(256 * 1024)
        finally:
            source.close()
    return StreamingResponse(chunks(), status_code=source.status_code, headers=headers,
                             media_type="application/pdf" if pdf else "application/octet-stream")
