"""API книговыдачи: /catalog/circulation/*. Стойкой управляют admin и librarian, читатель видит только своё."""
from datetime import date
from typing import Literal, Optional

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.catalog_common import _ensure_authors, _to_out, get_db
from app.models.book import Book
from app.models.circulation import BookCopy, LibraryCard, Loan, LoanNotice
from app.schemas.circulation import (
    CardUpdate, CopyCreate, CopyUpdate, LoanCreate, NoticesRead, ReturnCreate, Rules,
)
from app.services import circulation as svc
from app.services import circulation_books as shelf
from app.services import circulation_reports as reports
from app.services.search_sync import index_book_in_search
from app.utils.authz import AuthUser, get_current_user, introspection_url, is_staff, require_roles

router = APIRouter(prefix="/circulation", tags=["circulation"])
staff_only = require_roles("admin", "librarian")


# --- Данные пользователей хранит AuthService; запрос идёт с токеном того, кто обратился ---

async def _auth_get(user: AuthUser, path: str, params: dict | None = None) -> dict:
    url = introspection_url().removesuffix("/introspect") + path
    try:
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=False, trust_env=False) as client:
            response = await client.get(url, params=params, headers={"Authorization": f"Bearer {user.token}"})
        if response.status_code == 404:
            svc.refuse("reader_not_found", 404)
        if response.status_code != 200:
            raise HTTPException(503, "Authentication service unavailable")
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, "Authentication service unavailable") from exc


async def fetch_own_profile(user: AuthUser) -> dict:
    return await _auth_get(user, "/profile")


async def fetch_user(user: AuthUser, user_id: int) -> dict:
    return await _auth_get(user, f"/users/{user_id}")


async def search_users(user: AuthUser, q: str) -> list[dict]:
    return (await _auth_get(user, "/users", {"q": q, "limit": 20}))["items"]


# --- Представления ---

def _utc(value):
    return value.isoformat() + "Z" if value else None


def card_out(card: LibraryCard | None) -> dict | None:
    if not card:
        return None
    return {"number": card.number, "status": card.status, "block_reason": card.block_reason,
            "full_name": card.full_name, "role": card.role, "faculty": card.faculty,
            "group_name": card.group_name, "issued_at": _utc(card.issued_at)}


def book_out(book: Book) -> dict:
    return {"id": book.id, "title": book.title, "year": book.year, "isbn": book.isbn,
            "authors": [a.name for a in book.authors]}


def loan_out(loan: Loan, max_renewals: int) -> dict:
    overdue = reports.days_overdue(loan)
    return {
        "id": loan.id, "book": book_out(loan.book),
        "copy": {"id": loan.copy_id, "barcode": loan.copy.barcode, "inventory_number": loan.copy.inventory_number},
        "reader": {"user_id": loan.user_id, "full_name": loan.card.full_name, "group_name": loan.card.group_name,
                   "card_number": loan.card.number},
        "issued_at": _utc(loan.issued_at), "due_date": loan.due_date.isoformat(),
        "returned_at": _utc(loan.closed_at), "outcome": loan.outcome, "renewals": loan.renewals,
        "days_overdue": overdue, "renewals_left": max(0, max_renewals - loan.renewals) if not loan.closed_at else 0,
    }


def copy_out(db: Session, copy: BookCopy, loan: Loan | None) -> dict:
    return {
        "id": copy.id, "barcode": copy.barcode, "inventory_number": copy.inventory_number, "location": copy.location,
        "status": "on_loan" if loan else copy.status, "book": book_out(copy.book),
        "loan": loan_out(loan, svc.get_rules(db).max_renewals) if loan else None,
    }


def reader_out(profile: dict, card: LibraryCard | None) -> dict:
    return {"user_id": int(profile["id"]), "full_name": svc.profile_name(profile), "role": profile.get("role"),
            "faculty": profile.get("faculty"), "group_name": profile.get("group_name"),
            "iin_tail": (profile.get("iin") or "")[-4:] or None, "is_active": profile.get("is_active") is not False,
            "card": card_out(card)}


def _loans(db: Session):
    return db.query(Loan).options(selectinload(Loan.copy), selectinload(Loan.book), selectinload(Loan.card))


def user_loans(db: Session, user_id: int) -> dict:
    limit = svc.get_rules(db).max_renewals
    mine = _loans(db).filter(Loan.user_id == user_id)
    active = mine.filter(Loan.closed_at.is_(None)).order_by(Loan.due_date, Loan.id).all()
    history = mine.filter(Loan.closed_at.isnot(None)).order_by(Loan.closed_at.desc(), Loan.id.desc()).limit(50).all()
    return {"active": [loan_out(x, limit) for x in active], "history": [loan_out(x, limit) for x in history]}


# --- Читатель ---

@router.get("/me")
def my_library(user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"card": card_out(svc.get_card(db, user.user_id)), "rules": Rules.model_validate(svc.get_rules(db)),
            **user_loans(db, user.user_id)}


@router.post("/me/card")
async def form_my_card(user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Оформить билет; для уже оформленного — обновить ФИО, факультет и группу."""
    return {"card": card_out(svc.ensure_card(db, await fetch_own_profile(user)))}


@router.post("/me/loans/{loan_id}/renew")
def renew_my_loan(loan_id: int, user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    loan = svc.renew_loan(db, svc.lock_open_loan(db, loan_id, user_id=user.user_id), by_reader=True)
    return loan_out(loan, svc.get_rules(db).max_renewals)


def _visible_notices(db: Session, user_id: int):
    return db.query(LoanNotice).filter(LoanNotice.user_id == user_id, LoanNotice.hidden_at.is_(None))


@router.get("/me/notices")
def my_notices(user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    svc.create_due_notices(db, user.user_id)
    rows = (_visible_notices(db, user.user_id).options(selectinload(LoanNotice.loan).selectinload(Loan.book))
            .order_by(LoanNotice.created_at.desc(), LoanNotice.id.desc()).limit(50))
    return [{"id": n.id, "kind": n.kind, "book_title": n.loan.book.title, "due_date": n.due_date.isoformat(),
             "created_at": _utc(n.created_at), "read": n.read_at is not None} for n in rows]


@router.post("/me/notices/read")
def read_my_notices(payload: NoticesRead, user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    query = _visible_notices(db, user.user_id).filter(LoanNotice.read_at.is_(None))
    if payload.ids is not None:
        query = query.filter(LoanNotice.id.in_(payload.ids))
    query.update({LoanNotice.read_at: svc.utcnow()}, synchronize_session=False)
    db.commit()
    return {"ok": True}


@router.post("/me/notices/clear")
def clear_my_notices(user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _visible_notices(db, user.user_id).update({LoanNotice.hidden_at: svc.utcnow()}, synchronize_session=False)
    db.commit()
    return {"ok": True}


@router.get("/availability/{book_id}")
def book_availability(book_id: int, user: AuthUser = Depends(get_current_user), db: Session = Depends(get_db)):
    book = db.get(Book, book_id)
    if not book or (not book.is_public and not is_staff(user)):
        svc.refuse("book_not_found", 404)
    return svc.availability(db, book_id)


# --- Стойка ---

@router.get("/scan", dependencies=[Depends(staff_only)])
def scan(code: str = Query(min_length=1, max_length=128), db: Session = Depends(get_db)):
    """Одно поле для сканера: определить, что отсканировано."""
    code = svc.normalize_code(code)
    card = db.query(LibraryCard).filter(LibraryCard.number == code).first()
    if card:
        return {"type": "card", "code": code, "reader": {"user_id": card.user_id, "full_name": card.full_name}}
    copy = db.query(BookCopy).filter(BookCopy.barcode == code).first()
    if copy:
        return {"type": "copy", "code": code, "copy": copy_out(db, copy, svc.open_loan(db, copy.id))}
    if svc.is_isbn13(code):
        book = svc.find_book_by_isbn(db, code)
        return {"type": "isbn", "code": code, "book": book_out(book) if book else None, "options": shelf.find_books(db, code)}
    return {"type": "unknown", "code": code}


@router.get("/readers")
async def find_readers(q: str = Query(min_length=2, max_length=100), user: AuthUser = Depends(staff_only),
                       db: Session = Depends(get_db)):
    profiles = await search_users(user, q.strip())
    cards = {c.user_id: c for c in db.query(LibraryCard).filter(LibraryCard.user_id.in_([int(p["id"]) for p in profiles]))}
    return [reader_out(p, cards.get(int(p["id"]))) for p in profiles]


@router.get("/readers/{user_id}")
async def reader_details(user_id: int, user: AuthUser = Depends(staff_only), db: Session = Depends(get_db)):
    profile = await fetch_user(user, user_id)
    card = svc.get_card(db, user_id)
    if card:
        svc.sync_card(card, profile)
        db.commit()
    return {**reader_out(profile, card), **user_loans(db, user_id)}


@router.post("/readers/{user_id}/card")
async def form_reader_card(user_id: int, user: AuthUser = Depends(staff_only), db: Session = Depends(get_db)):
    return {"card": card_out(svc.ensure_card(db, await fetch_user(user, user_id)))}


@router.patch("/readers/{user_id}/card", dependencies=[Depends(staff_only)])
def update_reader_card(user_id: int, payload: CardUpdate, db: Session = Depends(get_db)):
    card = svc.get_card(db, user_id)
    if not card:
        svc.refuse("no_card", 404)
    card.status = payload.status
    card.block_reason = payload.block_reason if payload.status == "blocked" else None
    db.commit()
    return {"card": card_out(card)}


@router.get("/loans", dependencies=[Depends(staff_only)])
def list_loans(state: Literal["active", "overdue", "closed", "all"] = "active", q: Optional[str] = Query(None, max_length=100),
               limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    query = _loans(db)
    if state == "active":
        query = query.filter(Loan.closed_at.is_(None))
    elif state == "overdue":
        query = query.filter(Loan.closed_at.is_(None), Loan.due_date < svc.today())
    elif state == "closed":
        query = query.filter(Loan.closed_at.isnot(None))
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = (query.join(Loan.card).join(Loan.book).join(Loan.copy)
                 .filter(or_(LibraryCard.full_name.ilike(like), LibraryCard.group_name.ilike(like), Book.title.ilike(like),
                             BookCopy.barcode == svc.normalize_code(q), LibraryCard.number == svc.normalize_code(q))))
    order = (Loan.due_date, Loan.id) if state in ("active", "overdue") else (Loan.issued_at.desc(), Loan.id.desc())
    renewals = svc.get_rules(db).max_renewals
    return {"total": query.count(), "items": [loan_out(x, renewals) for x in query.order_by(*order).offset(offset).limit(limit)]}


@router.post("/loans", status_code=201)
def issue(payload: LoanCreate, user: AuthUser = Depends(staff_only), db: Session = Depends(get_db)):
    loan = svc.issue_loan(db, user_id=payload.user_id, barcode=payload.barcode, staff_id=user.user_id)
    return loan_out(loan, svc.get_rules(db).max_renewals)


@router.post("/returns")
def accept_return(payload: ReturnCreate, user: AuthUser = Depends(staff_only), db: Session = Depends(get_db)):
    loan = svc.open_loan(db, svc.find_copy(db, payload.barcode).id)
    if not loan:
        svc.refuse("copy_not_on_loan")
    loan = svc.close_loan(db, svc.lock_open_loan(db, loan.id), outcome="returned", staff_id=user.user_id)
    return loan_out(loan, 0)


@router.post("/loans/{loan_id}/renew", dependencies=[Depends(staff_only)])
def renew(loan_id: int, db: Session = Depends(get_db)):
    return loan_out(svc.renew_loan(db, svc.lock_open_loan(db, loan_id), by_reader=False), svc.get_rules(db).max_renewals)


@router.post("/loans/{loan_id}/lost")
def mark_lost(loan_id: int, user: AuthUser = Depends(staff_only), db: Session = Depends(get_db)):
    return loan_out(svc.close_loan(db, svc.lock_open_loan(db, loan_id), outcome="lost", staff_id=user.user_id), 0)


# --- Экземпляры ---

@router.get("/copies", dependencies=[Depends(staff_only)])
def list_copies(q: Optional[str] = Query(None, max_length=100), book_id: Optional[int] = None,
                status: Optional[Literal["available", "on_loan", "lost", "written_off"]] = None,
                limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    query = db.query(BookCopy).join(BookCopy.book).options(selectinload(BookCopy.book))
    on_loan = db.query(Loan.copy_id).filter(Loan.closed_at.is_(None))
    if book_id is not None:
        query = query.filter(BookCopy.book_id == book_id)
    if status == "on_loan":
        query = query.filter(BookCopy.id.in_(on_loan))
    elif status:
        query = query.filter(BookCopy.status == status, BookCopy.id.notin_(on_loan))
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(Book.title.ilike(like), BookCopy.inventory_number.ilike(like),
                                 BookCopy.barcode == svc.normalize_code(q)))
    total = query.count()
    copies = query.order_by(BookCopy.id.desc()).offset(offset).limit(limit).all()
    loans = {x.copy_id: x for x in _loans(db).filter(Loan.copy_id.in_([c.id for c in copies]), Loan.closed_at.is_(None))}
    return {"total": total, "items": [copy_out(db, c, loans.get(c.id)) for c in copies]}


@router.get("/books", dependencies=[Depends(staff_only)])
def find_books(q: str = Query(min_length=2, max_length=200), db: Session = Depends(get_db)):
    """Книги каталога и КАБИС, для которых можно создать экземпляр."""
    return shelf.find_books(db, q)


@router.post("/copies", status_code=201)
def create_copies(payload: CopyCreate, background_tasks: BackgroundTasks, user: AuthUser = Depends(staff_only),
                  db: Session = Depends(get_db)):
    barcode = svc.check_new_barcode(db, payload.barcode) if payload.barcode else None
    if payload.new_book:
        data = payload.new_book
        if data.isbn and svc.find_book_by_isbn(db, data.isbn):
            svc.refuse("isbn_exists")
        book = Book(title=data.title, year=data.year, isbn=data.isbn, lang=data.lang, source="LIBRARY",
                    formats="HARDCOPY", is_public=True, available_copies=payload.count)
        book.authors = _ensure_authors(db, data.authors)
        db.add(book)
        db.flush()
    elif payload.kabis_id is not None:
        book = shelf.book_from_kabis(db, payload.kabis_id, count=payload.count)
    else:
        book = db.get(Book, payload.book_id)
        if not book:
            svc.refuse("book_not_found", 404)
    try:
        copies = svc.add_copies(db, book, staff_id=user.user_id, count=payload.count, barcode=barcode,
                                inventory_number=payload.inventory_number, location=payload.location)
        db.commit()
    except IntegrityError:
        db.rollback()
        svc.refuse("barcode_taken")
    background_tasks.add_task(index_book_in_search, _to_out(book).model_dump())
    return [copy_out(db, c, None) for c in copies]


@router.patch("/copies/{copy_id}", dependencies=[Depends(staff_only)])
def update_copy(copy_id: int, payload: CopyUpdate, db: Session = Depends(get_db)):
    copy = db.query(BookCopy).filter(BookCopy.id == copy_id).with_for_update().first()
    if not copy:
        svc.refuse("copy_not_found", 404)
    loan = svc.open_loan(db, copy.id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("status") is None:
        data.pop("status", None)
    elif loan:
        svc.refuse("copy_on_loan")
    for field, value in data.items():
        setattr(copy, field, value.strip() or None if isinstance(value, str) else value)
    db.commit()
    return copy_out(db, copy, loan)


# --- Аналитика и правила ---

def _period(start: date | None, end: date | None) -> None:
    if not start or not end or end < start or (end - start).days > 365:
        svc.refuse("bad_period", 422)


@router.get("/stats", dependencies=[Depends(staff_only)])
def circulation_stats(start: date = Query(alias="from"), end: date = Query(alias="to"), db: Session = Depends(get_db)):
    _period(start, end)
    return reports.stats(db, start, end)


@router.get("/export", dependencies=[Depends(staff_only)])
def export(kind: Literal["debtors", "loans"], start: Optional[date] = Query(None, alias="from"),
           end: Optional[date] = Query(None, alias="to"), lang: Literal["ru", "kk", "en"] = "ru",
           db: Session = Depends(get_db)):
    if kind == "loans":
        _period(start, end)
    content = reports.export_xlsx(db, kind=kind, start=start, end=end, lang=lang)
    return Response(content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{kind}-{svc.today().isoformat()}.xlsx"',
                             "Cache-Control": "no-store"})


@router.get("/rules", response_model=Rules, dependencies=[Depends(staff_only)])
def read_rules(db: Session = Depends(get_db)):
    return svc.get_rules(db)


@router.put("/rules", response_model=Rules, dependencies=[Depends(staff_only)])
def save_rules(payload: Rules, db: Session = Depends(get_db)):
    rules = svc.get_rules(db)
    for field, value in payload.model_dump().items():
        setattr(rules, field, value)
    db.commit()
    return rules
