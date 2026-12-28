"""Книги для стойки: общий поиск по каталогу и КАБИС, перенос книги КАБИС в каталог."""
import re

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api.catalog_common import _ensure_authors
from app.models.book import Author, Book
from app.models.circulation import BookCopy
from app.models.kabis import KabisBook, KabisLink
from app.services.circulation import books_by_isbn, isbn_variants, refuse

_INITIALS = re.compile(r"(?:[^\W\d_]{1,2}\.[\s-]*)+")


def author_names(raw: str | None) -> list[str]:
    """«Алиева, К.Т., Огус, Т.К.» -> «Алиева К.Т.», «Огус Т.К.»"""
    names: list[str] = []
    for part in (p.strip() for p in re.split(r"[,;]", raw or "")):
        if names and _INITIALS.fullmatch(part) and "." not in names[-1]:
            names[-1] += f" {part}"
        elif part:
            names.append(part)
    return [n[:256] for n in names]


def _same_title(a: str, b: str) -> bool:
    return re.sub(r"[\W_]+", "", a).lower() == re.sub(r"[\W_]+", "", b).lower()


def linked_book(db: Session, source: KabisBook) -> Book | None:
    """Книга каталога для записи КАБИС. Один ISBN бывает у разных томов, поэтому сверяется и название."""
    link = db.get(KabisLink, source.id)
    book = db.get(Book, link.book_id) if link else None
    if book or not source.isbn:
        return book
    return next((b for b in books_by_isbn(db, source.isbn) if _same_title(b.title, source.title)), None)


def book_from_kabis(db: Session, kabis_id: int, *, count: int) -> Book:
    """Найти или создать книгу каталога. Не делает commit."""
    source = db.query(KabisBook).filter(KabisBook.id == kabis_id).with_for_update().first()
    if not source:
        refuse("book_not_found", 404)
    book = linked_book(db, source)
    if not book:
        taken = source.isbn and books_by_isbn(db, source.isbn)  # ISBN в каталоге не повторяется
        book = Book(title=source.title[:512], year=source.year, isbn=None if taken else source.isbn, lang=source.lang,
                    pub_info=(source.published or "")[:512] or None, page_count=source.pages, source="KABIS",
                    formats="HARDCOPY", is_public=True, available_copies=count)
        book.authors = _ensure_authors(db, author_names(source.authors))
        db.add(book)
        db.flush()
    db.merge(KabisLink(kabis_id=source.id, book_id=book.id))
    return book


def _option(db: Session, book: Book | None, source: KabisBook | None) -> dict:
    row = book or source
    return {
        "book_id": book.id if book else None, "kabis_id": source.id if source else None,
        "title": row.title, "authors": [a.name for a in book.authors] if book else author_names(source.authors),
        "year": row.year, "isbn": row.isbn, "published": book.pub_info if book else source.published,
        "places": [c["place"] for c in source.copies] if source else [],
        "copies": db.query(BookCopy).filter(BookCopy.book_id == book.id).count() if book else 0,
    }


def find_books(db: Session, q: str, limit: int = 8) -> list[dict]:
    """Сначала книги каталога, затем книги КАБИС, которых среди них нет."""
    isbns = isbn_variants(q) if re.fullmatch(r"[\d\s\-–]+[XxХх]?", q.strip()) else set()
    books, sources = db.query(Book), db.query(KabisBook)
    if isbns:
        books = books.filter(func.upper(func.replace(func.replace(Book.isbn, "-", ""), " ", "")).in_(isbns))
        # В КАБИС встречаются 10-значные ISBN с ошибкой в последней, контрольной цифре: сравниваем и без неё
        short = [KabisBook.isbn.like(f"{i[:9]}_") for i in isbns if len(i) == 10]
        sources = sources.filter(or_(KabisBook.isbn.in_(isbns), *short))
    else:
        for word in q.split():
            books = books.filter(or_(Book.title.icontains(word, autoescape=True), Book.authors.any(Author.name.icontains(word, autoescape=True))))
            sources = sources.filter(KabisBook.search.contains(word.lower(), autoescape=True))
    found = [_option(db, b, None) for b in books.order_by(Book.id.desc()).limit(limit)]
    seen = {x["book_id"] for x in found}
    for source in sources.order_by(KabisBook.id.desc()).limit(limit):
        book = linked_book(db, source)
        if book and book.id in seen:
            continue
        if book:
            seen.add(book.id)
        found.append(_option(db, book, source))
    return found
