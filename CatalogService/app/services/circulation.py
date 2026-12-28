"""Правила книговыдачи. Нарушение правила — HTTP 409 с кодом в detail, текст показывает фронтенд."""
import re
import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.book import Book
from app.models.circulation import BookCopy, CirculationRules, LibraryCard, Loan, LoanNotice

LIBRARY_TZ = timezone(timedelta(hours=5))  # единое время Казахстана
CARD_PREFIX, COPY_PREFIX = "10", "20"


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def today() -> date:
    return datetime.now(LIBRARY_TZ).date()


def local_day(value: datetime) -> date:
    return value.replace(tzinfo=timezone.utc).astimezone(LIBRARY_TZ).date()


def day_start_utc(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=LIBRARY_TZ).astimezone(timezone.utc).replace(tzinfo=None)


def refuse(code: str, status: int = 409):
    raise HTTPException(status_code=status, detail=code)


# --- Номера ---

def _luhn_sum(digits: str) -> int:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch)
        if i % 2:
            n = n * 2 - 9 if n > 4 else n * 2
        total += n
    return total


def luhn_ok(digits: str) -> bool:
    return _luhn_sum(digits) % 10 == 0


def with_check_digit(body: str) -> str:
    return body + str(-_luhn_sum(body + "0") % 10)


def is_own_number(code: str, prefix: str) -> bool:
    return bool(re.fullmatch(r"\d{10}", code)) and code.startswith(prefix) and luhn_ok(code)


# USB-сканер «печатает» код в текущей раскладке, поэтому русская и казахская раскладки исправляются здесь
_KK_DIGITS = dict(zip('"әіңғ,.үұқ', "1234567890"))
_RU_KEYS = dict(zip("ЙЦУКЕНГШЩЗФЫВАПРОЛДЯЧСМИТЬ", "QWERTYUIOPASDFGHJKLZXCVBNM"))


def normalize_code(raw: str) -> str:
    code = re.sub(r"\s+", "", raw or "")
    if any(ch in "әіңғүұқ" for ch in code.lower()):
        code = "".join(_KK_DIGITS.get(ch, ch) for ch in code.lower())
    code = "".join(_RU_KEYS.get(ch, ch) for ch in code.upper())
    printed = re.fullmatch(r"TAU-?(\d{10})", code)
    return printed.group(1) if printed else code


def is_isbn13(code: str) -> bool:
    if not re.fullmatch(r"97[89]\d{10}", code):
        return False
    return sum(int(ch) * (3 if i % 2 else 1) for i, ch in enumerate(code)) % 10 == 0


def isbn_variants(isbn: str) -> set[str]:
    """ISBN без дефисов в старой (10 знаков) и новой (13 знаков) записи."""
    plain = re.sub(r"[^0-9X]", "", isbn.upper().replace("Х", "X"))
    variants = {plain} if plain else set()
    if len(plain) == 13 and plain.startswith("978"):
        body = plain[3:12]
        check = -sum(int(ch) * (10 - i) for i, ch in enumerate(body)) % 11 if body.isdigit() else 0
        variants.add(body + ("X" if check == 10 else str(check)))
    elif len(plain) == 10 and plain[:9].isdigit():
        body = "978" + plain[:9]
        variants.add(body + str(-sum(int(ch) * (3 if i % 2 else 1) for i, ch in enumerate(body)) % 10))
    return variants


def books_by_isbn(db: Session, isbn: str) -> list[Book]:
    stored = func.upper(func.replace(func.replace(Book.isbn, "-", ""), " ", ""))
    return db.query(Book).filter(stored.in_(isbn_variants(isbn))).order_by(Book.id).all()


def find_book_by_isbn(db: Session, isbn: str) -> Book | None:
    return next(iter(books_by_isbn(db, isbn)), None)


# --- Правила ---

def get_rules(db: Session) -> CirculationRules:
    rules = db.get(CirculationRules, 1)
    if rules:
        return rules
    try:
        rules = CirculationRules(id=1)
        db.add(rules)
        db.commit()
    except IntegrityError:
        db.rollback()
    return db.get(CirculationRules, 1)


# --- Билеты ---

def profile_name(profile: dict) -> str:
    return " ".join(str(profile.get(k) or "").strip() for k in ("last_name", "first_name")).strip()


def sync_card(card: LibraryCard, profile: dict) -> None:
    card.full_name = profile_name(profile)[:512] or card.full_name
    for field in ("role", "faculty", "group_name"):
        setattr(card, field, profile.get(field) or None)


def get_card(db: Session, user_id: int) -> LibraryCard | None:
    return db.query(LibraryCard).filter(LibraryCard.user_id == user_id).first()


def ensure_card(db: Session, profile: dict) -> LibraryCard:
    user_id = int(profile["id"])
    card = get_card(db, user_id)
    if card:
        sync_card(card, profile)
        db.commit()
        return card
    if not profile_name(profile):
        refuse("name_required")
    for _ in range(10):
        # Номер случайный: по своему билету нельзя угадать чужой
        card = LibraryCard(user_id=user_id, status="active", issued_at=utcnow(),
                           number=with_check_digit(f"{CARD_PREFIX}{secrets.randbelow(10**7):07d}"))
        sync_card(card, profile)
        db.add(card)
        try:
            db.commit()
            return card
        except IntegrityError:
            db.rollback()
            existing = get_card(db, user_id)  # двойное нажатие кнопки
            if existing:
                return existing
    refuse("try_again", 503)


# --- Экземпляры ---

def check_new_barcode(db: Session, raw: str) -> str:
    code = normalize_code(raw)
    if not code:
        refuse("barcode_invalid")
    if is_isbn13(code):
        refuse("barcode_is_isbn")  # ISBN одинаков у всех экземпляров
    if is_own_number(code, CARD_PREFIX):
        refuse("barcode_is_card")
    if db.query(BookCopy.id).filter(BookCopy.barcode == code).first():
        refuse("barcode_taken")
    if is_own_number(code, COPY_PREFIX):
        refuse("barcode_reserved")  # этот диапазон выдаёт сама система
    return code


def add_copies(db: Session, book: Book, *, staff_id: int, count: int = 1, barcode: str | None = None,
               inventory_number: str | None = None, location: str | None = None) -> list[BookCopy]:
    """Не делает commit."""
    if "HARDCOPY" not in book.formats_list:
        book.formats_list = [*book.formats_list, "HARDCOPY"]
    copies = []
    for _ in range(count):
        copy = BookCopy(book_id=book.id, status="available", created_by=staff_id,
                        barcode=barcode or f"tmp-{secrets.token_hex(12)}",
                        inventory_number=(inventory_number or "").strip() or None,
                        location=(location or "").strip() or None)
        db.add(copy)
        db.flush()
        if not barcode:
            copy.barcode = with_check_digit(f"{COPY_PREFIX}{copy.id:07d}")
        copies.append(copy)
    db.flush()
    return copies


def find_copy(db: Session, raw: str, *, lock: bool = False) -> BookCopy:
    query = db.query(BookCopy).filter(BookCopy.barcode == normalize_code(raw))
    copy = (query.with_for_update() if lock else query).first()
    if not copy:
        refuse("copy_not_found", 404)
    return copy


def open_loan(db: Session, copy_id: int) -> Loan | None:
    return db.query(Loan).filter(Loan.copy_id == copy_id, Loan.closed_at.is_(None)).first()


def availability(db: Session, book_id: int) -> dict:
    total = db.query(func.count(BookCopy.id)).filter(BookCopy.book_id == book_id, BookCopy.status == "available").scalar()
    on_loan = db.query(func.count(Loan.id)).filter(Loan.book_id == book_id, Loan.closed_at.is_(None)).scalar()
    return {"total": int(total), "available": max(0, int(total) - int(on_loan))}


# --- Выдачи ---

def _notify(db: Session, loan: Loan, kind: str) -> None:
    db.add(LoanNotice(user_id=loan.user_id, loan_id=loan.id, kind=kind, due_date=loan.due_date, created_at=utcnow()))


def issue_loan(db: Session, *, user_id: int, barcode: str, staff_id: int) -> Loan:
    rules = get_rules(db)
    # Блокировка билета не даёт двум стойкам одновременно превысить лимит
    card = db.query(LibraryCard).filter(LibraryCard.user_id == user_id).with_for_update().first()
    if not card:
        refuse("no_card")
    if card.status != "active":
        refuse("card_blocked")
    copy = find_copy(db, barcode, lock=True)
    if open_loan(db, copy.id):
        refuse("copy_on_loan")
    if copy.status != "available":
        refuse("copy_unavailable")
    active = db.query(Loan).filter(Loan.user_id == user_id, Loan.closed_at.is_(None)).all()
    if rules.block_on_overdue and any(x.due_date < today() for x in active):
        refuse("has_overdue")
    if len(active) >= rules.max_loans:
        refuse("limit_reached")
    loan = Loan(copy_id=copy.id, book_id=copy.book_id, card_id=card.id, user_id=user_id, issued_at=utcnow(),
                due_date=today() + timedelta(days=rules.loan_days), renewals=0, issued_by=staff_id)
    db.add(loan)
    try:
        db.flush()
        _notify(db, loan, "issued")
        db.commit()
    except IntegrityError:
        db.rollback()
        refuse("copy_on_loan")
    return loan


def lock_open_loan(db: Session, loan_id: int, *, user_id: int | None = None) -> Loan:
    query = db.query(Loan).filter(Loan.id == loan_id)
    if user_id is not None:
        query = query.filter(Loan.user_id == user_id)
    loan = query.with_for_update().first()
    if not loan:
        refuse("loan_not_found", 404)
    if loan.closed_at:
        refuse("loan_closed")
    return loan


def close_loan(db: Session, loan: Loan, *, outcome: str, staff_id: int) -> Loan:
    loan.closed_at, loan.closed_by, loan.outcome = utcnow(), staff_id, outcome
    if outcome == "lost":
        loan.copy.status = "lost"
    _notify(db, loan, outcome)
    db.commit()
    return loan


def renew_loan(db: Session, loan: Loan, *, by_reader: bool) -> Loan:
    rules = get_rules(db)
    overdue = loan.due_date < today()
    if by_reader and overdue:
        refuse("loan_overdue")
    if by_reader and loan.card.status != "active":
        refuse("card_blocked")
    if loan.renewals >= rules.max_renewals:
        refuse("renewals_exhausted")
    loan.due_date = max(loan.due_date, today()) + timedelta(days=rules.loan_days)
    loan.renewals += 1
    _notify(db, loan, "renewed")
    db.commit()
    return loan


# --- Уведомления ---

def create_due_notices(db: Session, user_id: int) -> None:
    """Напоминание, актуальное на сегодня, для каждой книги на руках. Повторный вызов ничего не добавляет."""
    remind_days = get_rules(db).remind_days
    loans = db.query(Loan).filter(Loan.user_id == user_id, Loan.closed_at.is_(None),
                                  Loan.due_date <= today() + timedelta(days=remind_days)).all()
    if not loans:
        return
    known = {(n.loan_id, n.kind, n.due_date) for n in
             db.query(LoanNotice).filter(LoanNotice.loan_id.in_([x.id for x in loans]))}
    for loan in loans:
        left = (loan.due_date - today()).days
        kind = "overdue" if left < 0 else "due_today" if left == 0 else "due_soon"
        if (loan.id, kind, loan.due_date) not in known:
            _notify(db, loan, kind)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()  # то же самое только что создала соседняя вкладка
