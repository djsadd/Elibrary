"""Копия каталога КАБИС. Хранится отдельно от books: это список чужой системы, он только читается."""
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class KabisBook(Base):
    __tablename__ = "kabis_books"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)  # номер записи в КАБИС
    title: Mapped[str] = mapped_column(Text)
    authors: Mapped[str | None] = mapped_column(Text)
    year: Mapped[str | None] = mapped_column(String(4), index=True)
    published: Mapped[str | None] = mapped_column(Text)
    pages: Mapped[int | None] = mapped_column(Integer)
    lang: Mapped[str | None] = mapped_column(String(8), index=True)
    kind: Mapped[str | None] = mapped_column(String(32))
    isbn: Mapped[str | None] = mapped_column(String(20), index=True)
    bbk: Mapped[str | None] = mapped_column(Text)
    author_sign: Mapped[str | None] = mapped_column(Text)
    subjects: Mapped[list] = mapped_column(JSON, default=list)
    keywords: Mapped[list] = mapped_column(JSON, default=list)
    description: Mapped[str] = mapped_column(Text)
    copies: Mapped[list] = mapped_column(JSON, default=list)  # [{place, count}]
    files: Mapped[list] = mapped_column(JSON, default=list)  # [{name, path}] в /res/ КАБИС или [{name, url}]
    has_files: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    search: Mapped[str] = mapped_column(Text)  # всё, по чему ищем, в нижнем регистре


class KabisLink(Base):
    """Книга каталога, созданная по записи КАБИС или совпавшая с ней. Переживает обновление списка КАБИС."""
    __tablename__ = "kabis_links"

    kabis_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)


class KabisSync(Base):
    """Одна строка: ход последней загрузки."""
    __tablename__ = "kabis_sync"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    state: Mapped[str] = mapped_column(String(16), default="idle")  # idle | running | done | failed
    done: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(64))
    heartbeat: Mapped[datetime | None] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)  # последняя успешная загрузка
