"""Книговыдача: читательские билеты, экземпляры, выдачи, уведомления читателям, правила."""
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class LibraryCard(Base):
    __tablename__ = "library_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, unique=True, index=True)  # id из AuthService
    number: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(16), default="active")  # active | blocked
    block_reason: Mapped[str | None] = mapped_column(String(255))
    # Снимок данных AuthService для отчётов; обновляется при каждом обращении к билету
    full_name: Mapped[str] = mapped_column(String(512))
    role: Mapped[str | None] = mapped_column(String(50))
    faculty: Mapped[str | None] = mapped_column(String(255))
    group_name: Mapped[str | None] = mapped_column(String(255))
    issued_at: Mapped[datetime] = mapped_column(DateTime)


class BookCopy(Base):
    __tablename__ = "book_copies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id"), index=True)
    barcode: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    inventory_number: Mapped[str | None] = mapped_column(String(64), index=True)
    location: Mapped[str | None] = mapped_column(String(255))
    # «На руках» не хранится здесь: это открытая запись в loans
    status: Mapped[str] = mapped_column(String(16), default="available")  # available | lost | written_off
    created_by: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    book = relationship("Book")


class Loan(Base):
    __tablename__ = "loans"
    __table_args__ = (
        # Один экземпляр не может быть выдан дважды, даже при одновременных запросах
        Index("uq_loans_open_copy", "copy_id", unique=True,
              postgresql_where=text("closed_at IS NULL"), sqlite_where=text("closed_at IS NULL")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    copy_id: Mapped[int] = mapped_column(ForeignKey("book_copies.id"), index=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id"), index=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("library_cards.id"), index=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    due_date: Mapped[date] = mapped_column(Date, index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    outcome: Mapped[str | None] = mapped_column(String(16))  # returned | lost
    renewals: Mapped[int] = mapped_column(Integer, default=0)
    issued_by: Mapped[int] = mapped_column(Integer)
    closed_by: Mapped[int | None] = mapped_column(Integer)

    copy = relationship("BookCopy")
    book = relationship("Book")
    card = relationship("LibraryCard")


class LoanNotice(Base):
    __tablename__ = "loan_notices"
    __table_args__ = (UniqueConstraint("loan_id", "kind", "due_date", name="uq_loan_notice"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    loan_id: Mapped[int] = mapped_column(ForeignKey("loans.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # issued | renewed | returned | lost | due_soon | due_today | overdue
    due_date: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    read_at: Mapped[datetime | None] = mapped_column(DateTime)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime)

    loan = relationship("Loan")


class CirculationRules(Base):
    __tablename__ = "circulation_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)  # всегда 1
    loan_days: Mapped[int] = mapped_column(Integer, default=14)
    max_loans: Mapped[int] = mapped_column(Integer, default=5)
    max_renewals: Mapped[int] = mapped_column(Integer, default=1)
    remind_days: Mapped[int] = mapped_column(Integer, default=3)
    block_on_overdue: Mapped[bool] = mapped_column(Boolean, default=True)
