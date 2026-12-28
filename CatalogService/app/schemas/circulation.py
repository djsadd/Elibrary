from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class NewBook(BaseModel):
    title: str = Field(min_length=1, max_length=512)
    authors: List[str] = Field(default_factory=list, max_length=20)
    year: Optional[str] = Field(None, max_length=10)
    isbn: Optional[str] = Field(None, max_length=32)
    lang: Optional[str] = Field(None, max_length=16)

    @model_validator(mode="after")
    def clean(self):
        self.title = self.title.strip()
        if not self.title:
            raise ValueError("title is required")
        self.authors = [a.strip()[:256] for a in self.authors if a.strip()]
        self.isbn = (self.isbn or "").strip() or None
        self.year = (self.year or "").strip() or None
        return self


class CopyCreate(BaseModel):
    book_id: Optional[int] = None
    kabis_id: Optional[int] = None  # запись КАБИС: книга каталога создаётся по ней
    new_book: Optional[NewBook] = None
    barcode: Optional[str] = Field(None, max_length=64)  # пусто — система создаст код сама
    inventory_number: Optional[str] = Field(None, max_length=64)
    location: Optional[str] = Field(None, max_length=255)
    count: int = Field(1, ge=1, le=100)

    @model_validator(mode="after")
    def check(self):
        if sum(x is not None for x in (self.book_id, self.kabis_id, self.new_book)) != 1:
            raise ValueError("Specify one of book_id, kabis_id, new_book")
        if self.count > 1 and (self.barcode or self.inventory_number):
            raise ValueError("barcode and inventory_number describe a single copy")
        return self


class CopyUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Optional[Literal["available", "lost", "written_off"]] = None
    inventory_number: Optional[str] = Field(None, max_length=64)
    location: Optional[str] = Field(None, max_length=255)


class LoanCreate(BaseModel):
    user_id: int
    barcode: str = Field(min_length=1, max_length=64)


class ReturnCreate(BaseModel):
    barcode: str = Field(min_length=1, max_length=64)


class CardUpdate(BaseModel):
    status: Literal["active", "blocked"]
    block_reason: Optional[str] = Field(None, max_length=255)


class NoticesRead(BaseModel):
    ids: Optional[List[int]] = Field(None, max_length=200)  # пусто — все


class Rules(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    loan_days: int = Field(14, ge=1, le=365)
    max_loans: int = Field(5, ge=1, le=100)
    max_renewals: int = Field(1, ge=0, le=20)
    remind_days: int = Field(3, ge=1, le=30)
    block_on_overdue: bool = True
