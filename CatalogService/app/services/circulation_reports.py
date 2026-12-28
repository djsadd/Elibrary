"""Аналитика книговыдачи и выгрузка в Excel."""
import io
from collections import Counter
from datetime import date, timedelta

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.models.book import Book
from app.models.circulation import BookCopy, LibraryCard, Loan
from app.services.circulation import day_start_utc, local_day, today

HEADERS = {
    "ru": ["Читатель", "№ билета", "Факультет", "Группа", "Книга", "Штрихкод", "Выдана", "Вернуть до", "Закрыта", "Итог", "Дней просрочки"],
    "kk": ["Оқырман", "Билет №", "Факультет", "Топ", "Кітап", "Штрихкод", "Берілді", "Қайтару мерзімі", "Жабылды", "Нәтиже", "Кешіккен күн"],
    "en": ["Reader", "Card no.", "Faculty", "Group", "Book", "Barcode", "Issued", "Due", "Closed", "Outcome", "Days overdue"],
}
OUTCOMES = {
    "ru": {"returned": "Возвращена", "lost": "Утеряна", None: "На руках"},
    "kk": {"returned": "Қайтарылды", "lost": "Жоғалды", None: "Қолда"},
    "en": {"returned": "Returned", "lost": "Lost", None: "On loan"},
}


def days_overdue(loan: Loan) -> int:
    end = local_day(loan.closed_at) if loan.closed_at else today()
    return max(0, (end - loan.due_date).days)


def stats(db: Session, start: date, end: date) -> dict:
    lo, hi = day_start_utc(start), day_start_utc(end + timedelta(days=1))
    issued_in = (Loan.issued_at >= lo, Loan.issued_at < hi)
    returned_in = (Loan.outcome == "returned", Loan.closed_at >= lo, Loan.closed_at < hi)
    is_open = Loan.closed_at.is_(None)

    issued = Counter(local_day(v) for (v,) in db.query(Loan.issued_at).filter(*issued_in))
    returned = Counter(local_day(v) for (v,) in db.query(Loan.closed_at).filter(*returned_in))

    def count(column, *where) -> int:
        return int(db.query(func.count(column)).filter(*where).scalar() or 0)

    def by(column) -> list[dict]:
        rows = (db.query(column, func.count(Loan.id)).select_from(Loan).join(LibraryCard, Loan.card_id == LibraryCard.id)
                .filter(*issued_in).group_by(column).order_by(func.count(Loan.id).desc()).limit(30))
        return [{"key": key or "", "count": int(n)} for key, n in rows]

    n = func.count(Loan.id)
    books = (db.query(Book.id, Book.title, n).join(Loan, Loan.book_id == Book.id).filter(*issued_in)
             .group_by(Book.id, Book.title).order_by(n.desc(), Book.id).limit(10))
    readers = (db.query(LibraryCard.user_id, LibraryCard.full_name, LibraryCard.group_name, n)
               .join(Loan, Loan.card_id == LibraryCard.id).filter(*issued_in)
               .group_by(LibraryCard.user_id, LibraryCard.full_name, LibraryCard.group_name)
               .order_by(n.desc(), LibraryCard.user_id).limit(10))
    days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    return {
        "totals": {
            "issued": sum(issued.values()), "returned": sum(returned.values()),
            "active": count(Loan.id, is_open), "overdue": count(Loan.id, is_open, Loan.due_date < today()),
            "lost": count(Loan.id, Loan.outcome == "lost", Loan.closed_at >= lo, Loan.closed_at < hi),
            "cards": count(LibraryCard.id), "copies": count(BookCopy.id, BookCopy.status == "available"),
        },
        "daily": [{"day": d.isoformat(), "issued": issued[d], "returned": returned[d]} for d in days],
        "top_books": [{"book_id": i, "title": title, "count": int(c)} for i, title, c in books],
        "top_readers": [{"user_id": u, "full_name": name, "group_name": g, "count": int(c)} for u, name, g, c in readers],
        "by_faculty": by(LibraryCard.faculty),
        "by_group": by(LibraryCard.group_name),
    }


def export_xlsx(db: Session, *, kind: str, start: date | None, end: date | None, lang: str) -> bytes:
    query = db.query(Loan).options(selectinload(Loan.copy), selectinload(Loan.book), selectinload(Loan.card))
    if kind == "debtors":
        query = query.filter(Loan.closed_at.is_(None), Loan.due_date < today()).order_by(Loan.due_date, Loan.id)
    else:
        query = query.filter(Loan.issued_at >= day_start_utc(start),
                             Loan.issued_at < day_start_utc(end + timedelta(days=1))).order_by(Loan.issued_at, Loan.id)
    book = Workbook()
    sheet = book.active
    sheet.append(HEADERS[lang])
    for cell in sheet[1]:
        cell.font = Font(bold=True)
    for row, loan in enumerate(query, start=2):
        values = [loan.card.full_name, loan.card.number, loan.card.faculty, loan.card.group_name, loan.book.title,
                  loan.copy.barcode, local_day(loan.issued_at), loan.due_date,
                  local_day(loan.closed_at) if loan.closed_at else None, OUTCOMES[lang][loan.outcome], days_overdue(loan)]
        for col, value in enumerate(values, start=1):
            cell = sheet.cell(row=row, column=col)
            if isinstance(value, str):
                cell.value = ILLEGAL_CHARACTERS_RE.sub("", value)
                cell.data_type = "s"  # название вида «=…» не должно стать формулой
            else:
                cell.value = value
    for letter, width in zip("ABCDEFGHIJK", (32, 14, 26, 14, 48, 16, 12, 12, 12, 14, 10)):
        sheet.column_dimensions[letter].width = width
    sheet.freeze_panes = "A2"
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
