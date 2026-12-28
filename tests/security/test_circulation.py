"""Circulation: cards, copies, loans, notices, stats. Each probe runs in its own process and database."""

SETUP = '''
from datetime import date, timedelta
from fastapi import HTTPException, Request
from fastapi.testclient import TestClient
from app.main import app
from app.utils.authz import get_current_user, AuthUser
from app.api import circulation as api
from app.services import circulation as svc
from app.core.db import SessionLocal
from app.models.book import Book
from app.models.circulation import BookCopy, LibraryCard, Loan, LoanNotice
from app.api import catalog_books
api.index_book_in_search = catalog_books.index_book_in_search = lambda *a: None
USERS = {
    1: dict(id=1, email="1@x.kz", iin="010101500123", first_name="Айгерим", last_name="Серікова", role="student", faculty="IT", group_name="IT-21", is_active=True),
    2: dict(id=2, email="2@x.kz", iin="020202500456", first_name="Иван", last_name="Петров", role="student", faculty="Право", group_name="P-1", is_active=True),
    3: dict(id=3, email="3@x.kz", iin="030303500789", first_name=None, last_name=None, role="student", faculty=None, group_name=None, is_active=True),
    9: dict(id=9, email="9@x.kz", iin=None, first_name="Lib", last_name="Rarian", role="librarian", faculty=None, group_name=None, is_active=True),
}
async def identity(request: Request):
    uid = request.headers.get("authorization", "")
    if not uid: raise HTTPException(401, "Unauthorized")
    return AuthUser(user_id=int(uid), roles=[USERS[int(uid)]["role"]])
app.dependency_overrides[get_current_user] = identity
async def own(user): return USERS[user.user_id]
async def by_id(user, uid):
    if uid not in USERS: raise HTTPException(404, "reader_not_found")
    return USERS[uid]
async def search(user, q):
    return [u for u in USERS.values() if q.lower() in " ".join(str(v) for v in u.values()).lower()]
api.fetch_own_profile, api.fetch_user, api.search_users = own, by_id, search
c = TestClient(app)
P = "/catalog/circulation"
S, A, B, N = ({"Authorization": x} for x in ("9", "1", "2", "3"))
def book(title="Book", **kw):
    r = c.post("/catalog/books", headers=S, json={"title": title, "formats": ["HARDCOPY"], **kw})
    assert r.status_code == 201, r.text
    return r.json()["id"]
def copy(book_id, **kw):
    r = c.post(P + "/copies", headers=S, json={"book_id": book_id, **kw})
    assert r.status_code == 201, r.text
    return r.json()[0]
def card(h):
    r = c.post(P + "/me/card", headers=h); assert r.status_code == 200, r.text
    return r.json()["card"]
def issue(user_id, barcode): return c.post(P + "/loans", headers=S, json={"user_id": user_id, "barcode": barcode})
def ok(r): assert r.status_code < 300, r.text; return r.json()
def refused(r, code, status=409): assert (r.status_code, r.json()["detail"]) == (status, code), r.text
def move_due(loan_id, days):
    with SessionLocal() as db:
        db.get(Loan, loan_id).due_date = svc.today() + timedelta(days=days); db.commit()
'''


def test_only_staff_can_operate_the_desk(probe):
    probe("CatalogService", SETUP + '''
bid = book(); cp = copy(bid); card(A)
for method, path, body in [
    ("get", "/scan?code=1", None), ("get", "/readers?q=a", None), ("get", "/readers/1", None),
    ("post", "/readers/1/card", None), ("patch", "/readers/1/card", {"status": "blocked"}),
    ("get", "/copies", None), ("post", "/copies", {"book_id": bid}), ("patch", "/copies/1", {"status": "lost"}),
    ("get", "/loans", None), ("post", "/loans", {"user_id": 1, "barcode": cp["barcode"]}),
    ("post", "/returns", {"barcode": cp["barcode"]}), ("post", "/loans/1/renew", None), ("post", "/loans/1/lost", None),
    ("get", "/stats?from=2026-01-01&to=2026-01-31", None), ("get", "/export?kind=debtors", None),
    ("put", "/rules", {"loan_days": 1}),
]:
    kw = {"json": body} if body is not None else {}
    assert getattr(c, method)(P + path, **kw).status_code == 401, path
    assert getattr(c, method)(P + path, headers=A, **kw).status_code == 403, path
assert c.get(P + "/me").status_code == 401
''')


def test_reader_forms_card_once_with_unguessable_checked_number(probe):
    probe("CatalogService", SETUP + '''
assert ok(c.get(P + "/me", headers=A))["card"] is None
a = card(A); assert card(A)["number"] == a["number"]
assert a["full_name"] == "Серікова Айгерим" and a["faculty"] == "IT" and a["status"] == "active"
assert "iin" not in str(a).lower() and "010101500123" not in str(a)
n = a["number"]; assert len(n) == 10 and n.isdigit() and n.startswith("10") and svc.luhn_ok(n)
assert not svc.luhn_ok(n[:-1] + str((int(n[-1]) + 1) % 10))
assert card(B)["number"] != n
refused(c.post(P + "/me/card", headers=N), "name_required")
found = ok(c.get(P + "/readers?q=Петров", headers=S))
assert [r["user_id"] for r in found] == [2] and found[0]["iin_tail"] == "0456" and found[0]["card"]
assert "020202500456" not in str(found)
none = ok(c.get(P + "/readers?q=librarian", headers=S)); assert none[0]["card"] is None
''')


def test_scan_recognises_card_copy_isbn_unknown_and_wrong_layout(probe):
    probe("CatalogService", SETUP + '''
bid = book("ISBN book", isbn="978-601-04-1234-7"); mine = card(A)["number"]
own = copy(bid)["barcode"]; assert own.startswith("20") and svc.luhn_ok(own)
old = copy(bid, barcode="lib-77")["barcode"]; assert old == "LIB-77"
scan = lambda code: ok(c.get(P + "/scan", headers=S, params={"code": code}))
assert scan(mine)["type"] == "card" and scan(mine)["reader"]["user_id"] == 1
assert scan("TAU " + mine[:4] + " " + mine[4:])["type"] == "card"
assert scan(own)["type"] == "copy" and scan(own)["copy"]["book"]["title"] == "ISBN book"
kk = dict(zip("1234567890", '"әіңғ,.үұқ')); ru = {"L": "Д", "I": "Ш", "B": "И", "-": "-", "7": "7"}
assert scan("".join(kk[d] for d in own))["type"] == "copy"
assert scan("".join(ru[d] for d in old))["type"] == "copy"
s = scan("9786010412347"); assert s["type"] == "isbn" and s["book"]["id"] == bid
s = scan("9780000000002"); assert s["type"] == "isbn" and s["book"] is None
assert scan("ZZZ-404") == {"type": "unknown", "code": "ZZZ-404"}
post = lambda code: c.post(P + "/copies", headers=S, json={"book_id": bid, "barcode": code})
refused(post("9786010412347"), "barcode_is_isbn"); refused(post(mine), "barcode_is_card")
refused(post("LIB-77"), "barcode_taken")
''')


def test_copies_for_new_book_and_batch(probe):
    probe("CatalogService", SETUP + '''
r = ok(c.post(P + "/copies", headers=S, json={"new_book": {"title": "Абай жолы", "authors": ["М. Әуезов"], "year": "2020"}, "count": 3}))
assert len({x["barcode"] for x in r}) == 3 and r[0]["book"]["authors"] == ["М. Әуезов"]
bid = r[0]["book"]["id"]
assert "HARDCOPY" in ok(c.get(f"/catalog/books/{bid}", headers=A))["formats"]
assert ok(c.get(P + f"/availability/{bid}", headers=A)) == {"total": 3, "available": 3}
assert c.post(P + "/copies", headers=S, json={}).status_code == 422
assert c.post(P + "/copies", headers=S, json={"book_id": bid, "count": 2, "barcode": "X1"}).status_code == 422
refused(c.post(P + "/copies", headers=S, json={"book_id": 999}), "book_not_found", 404)
ok(c.post("/catalog/books", headers=S, json={"title": "Has isbn", "isbn": "9786010000001"}))
refused(c.post(P + "/copies", headers=S, json={"new_book": {"title": "Dup", "isbn": "978-601-000000-1"}}), "isbn_exists")
hidden = book("Hidden", is_public=False)
assert c.get(P + f"/availability/{hidden}", headers=A).status_code == 404
listed = ok(c.get(P + "/copies?q=Абай", headers=S)); assert listed["total"] == 3
''')


def test_loan_rules(probe):
    probe("CatalogService", SETUP + '''
bid = book(); codes = [copy(bid)["barcode"] for _ in range(8)]
refused(issue(1, codes[0]), "no_card"); card(A); card(B)
loan = ok(issue(1, codes[0]))
assert loan["due_date"] == (svc.today() + timedelta(days=14)).isoformat()
refused(issue(2, codes[0]), "copy_on_loan"); refused(issue(1, "NOPE"), "copy_not_found", 404)
for x in codes[1:5]: ok(issue(1, x))
refused(issue(1, codes[5]), "limit_reached")
assert ok(c.get(P + f"/availability/{bid}", headers=A)) == {"total": 8, "available": 3}
back = ok(c.post(P + "/returns", headers=S, json={"barcode": codes[1]}))
assert back["returned_at"] and back["reader"]["full_name"]
refused(c.post(P + "/returns", headers=S, json={"barcode": codes[1]}), "copy_not_on_loan")
# one renewal, by the reader; nobody can renew another reader's loan
r = ok(c.post(P + f"/me/loans/{loan['id']}/renew", headers=A))
assert r["due_date"] == (svc.today() + timedelta(days=28)).isoformat()
refused(c.post(P + f"/me/loans/{loan['id']}/renew", headers=A), "renewals_exhausted")
assert c.post(P + f"/me/loans/{loan['id']}/renew", headers=B).status_code == 404
# overdue blocks new loans and self-renewal; staff may still renew, from today
other = ok(c.get(P + "/me", headers=A))["active"]; late = next(x for x in other if x["renewals"] == 0)
move_due(late["id"], -2)
refused(issue(1, codes[1]), "has_overdue")
refused(c.post(P + f"/me/loans/{late['id']}/renew", headers=A), "loan_overdue")
assert ok(c.post(P + f"/loans/{late['id']}/renew", headers=S))["due_date"] == (svc.today() + timedelta(days=14)).isoformat()
# blocked card
ok(c.patch(P + "/readers/2/card", headers=S, json={"status": "blocked", "block_reason": "test"}))
refused(issue(2, codes[6]), "card_blocked")
ok(c.patch(P + "/readers/2/card", headers=S, json={"status": "active"}))
# rules are editable and take effect
ok(c.put(P + "/rules", headers=S, json={"loan_days": 7, "max_loans": 1, "max_renewals": 0, "remind_days": 2, "block_on_overdue": False}))
assert ok(issue(2, codes[6]))["due_date"] == (svc.today() + timedelta(days=7)).isoformat()
refused(issue(2, codes[7]), "limit_reached")
assert c.put(P + "/rules", headers=S, json={"loan_days": 0}).status_code == 422
''')


def test_lost_written_off_and_database_guards_double_loan(probe):
    probe("CatalogService", SETUP + '''
from sqlalchemy.exc import IntegrityError
bid = book(); x = copy(bid); y = copy(bid); card(A)
loan = ok(issue(1, x["barcode"]))
refused(c.patch(P + f"/copies/{x['id']}", headers=S, json={"status": "written_off"}), "copy_on_loan")
with SessionLocal() as db:
    src = db.get(Loan, loan["id"])
    db.add(Loan(copy_id=src.copy_id, book_id=bid, card_id=src.card_id, user_id=1, due_date=src.due_date, issued_at=src.issued_at, issued_by=9))
    try: db.commit(); raise SystemExit("second open loan accepted")
    except IntegrityError: db.rollback()
ok(c.post(P + f"/loans/{loan['id']}/lost", headers=S))
refused(c.post(P + f"/loans/{loan['id']}/lost", headers=S), "loan_closed")
refused(issue(1, x["barcode"]), "copy_unavailable")
assert ok(c.get(P + f"/availability/{bid}", headers=A)) == {"total": 1, "available": 1}
ok(c.patch(P + f"/copies/{x['id']}", headers=S, json={"status": "available"})); ok(issue(1, x["barcode"]))
''')


def test_notices_are_timely_unique_and_private(probe):
    probe("CatalogService", SETUP + '''
bid = book("Кітап"); x = copy(bid)["barcode"]; card(A); card(B)
loan = ok(issue(1, x)); notes = lambda h=A: ok(c.get(P + "/me/notices", headers=h))
assert [n["kind"] for n in notes()] == ["issued"] and notes()[0]["book_title"] == "Кітап" and notes(B) == []
kinds = lambda: sorted(n["kind"] for n in notes())
move_due(loan["id"], 4); assert kinds() == ["issued"]
move_due(loan["id"], 3); assert kinds() == ["due_soon", "issued"]; assert kinds() == ["due_soon", "issued"]
move_due(loan["id"], 0); assert kinds() == ["due_soon", "due_today", "issued"]
move_due(loan["id"], -5); assert kinds().count("overdue") == 1 and len(notes()) == 4
ok(c.post(P + "/me/notices/read", headers=B, json={}))
assert not any(n["read"] for n in notes())
ok(c.post(P + "/me/notices/read", headers=A, json={"ids": [notes()[0]["id"]]})); assert sum(n["read"] for n in notes()) == 1
ok(c.post(P + "/me/notices/clear", headers=A)); assert notes() == []
ok(c.post(P + "/returns", headers=S, json={"barcode": x})); assert kinds() == ["returned"]
''')


def test_stats_debtors_and_safe_export(probe):
    probe("CatalogService", SETUP + '''
import io, openpyxl
bad = book('=HYPERLINK("http://evil","x")'); good = book("Good")
x, y, z = copy(bad)["barcode"], copy(good)["barcode"], copy(good)["barcode"]; card(A); card(B)
l1 = ok(issue(1, x)); ok(issue(2, y)); ok(issue(1, z)); ok(c.post(P + "/returns", headers=S, json={"barcode": z}))
move_due(l1["id"], -3); d = svc.today().isoformat(); rng = f"from={d}&to={d}"
s = ok(c.get(P + f"/stats?{rng}", headers=S))
assert {k: s["totals"][k] for k in ("issued", "returned", "active", "overdue", "cards", "copies")} == {"issued": 3, "returned": 1, "active": 2, "overdue": 1, "cards": 2, "copies": 3}
assert s["daily"] == [{"day": d, "issued": 3, "returned": 1}]
assert s["top_books"][0] == {"book_id": good, "title": "Good", "count": 2}
assert s["top_readers"][0]["user_id"] == 1 and s["top_readers"][0]["count"] == 2
assert {f["key"]: f["count"] for f in s["by_faculty"]} == {"IT": 2, "Право": 1}
assert {f["key"]: f["count"] for f in s["by_group"]} == {"IT-21": 2, "P-1": 1}
over = ok(c.get(P + "/loans?state=overdue", headers=S)); assert over["total"] == 1 and over["items"][0]["days_overdue"] == 3
for kind in ("debtors", "loans"):
    r = c.get(P + f"/export?kind={kind}&{rng}", headers=S); assert r.status_code == 200, r.text
    ws = openpyxl.load_workbook(io.BytesIO(r.content)).active
    cells = [cell for row in ws.iter_rows() for cell in row]
    assert any("HYPERLINK" in str(k.value) for k in cells) and all(k.data_type != "f" for k in cells)
assert c.get(P + "/stats?from=2026-02-01&to=2026-01-01", headers=S).status_code == 422
assert c.get(P + "/stats?from=2020-01-01&to=2026-01-01", headers=S).status_code == 422
''')


def test_copies_from_kabis(probe):
    probe("CatalogService", SETUP + '''
from app.models.kabis import KabisBook, KabisLink
from app.services.circulation_books import author_names
assert author_names("Алиева, К.Т., Огус, Т.К.") == ["Алиева К.Т.", "Огус Т.К."]
assert author_names("Козлова Е.П., Парашутин Н.В.") == ["Козлова Е.П.", "Парашутин Н.В."] and author_names(None) == []
def kabis(id, title, isbn=None, **kw):
    with SessionLocal() as db:
        db.add(KabisBook(id=id, title=title, isbn=isbn, description=title, search=f"{title} {isbn}".lower(), copies=[{"place": "АБ", "count": 5}], subjects=[], keywords=[], files=[], **kw)); db.commit()
kabis(1, "Право. Том 1", "9965769312", authors="Алиева, К.Т.", year="2011", published="Астана: ТАУ, 2011", pages=58, lang="kk")
kabis(2, "Право. Том 2", "9965769312")
kabis(3, "Без номера")
find = lambda q: ok(c.get(P + "/books", params={"q": q}, headers=S))
assert c.get(P + "/books?q=право", headers=A).status_code == 403 and c.post(P + "/copies", headers=A, json={"kabis_id": 1}).status_code == 403
assert [(x["kabis_id"], x["book_id"], x["places"]) for x in find("ПРАВО том")] == [(2, None, ["АБ"]), (1, None, ["АБ"])]
s = ok(c.get(P + "/scan?code=9789965769313", headers=S)); assert s["type"] == "isbn" and s["book"] is None and [x["kabis_id"] for x in s["options"]] == [2, 1]  # старый ISBN в Кабисе, новый на обложке

r = ok(c.post(P + "/copies", headers=S, json={"kabis_id": 1, "count": 2}))
b = r[0]["book"]; assert (b["title"], b["authors"], b["year"], b["isbn"]) == ("Право. Том 1", ["Алиева К.Т."], "2011", "9965769312")
full = ok(c.get(f"/catalog/books/{b['id']}", headers=A)); assert (full["source"], full["pub_info"], full["lang"]) == ("KABIS", "Астана: ТАУ, 2011", "kk"), full
with SessionLocal() as db: assert db.get(Book, b["id"]).page_count == 58
assert ok(c.post(P + "/copies", headers=S, json={"kabis_id": 1}))[0]["book"]["id"] == b["id"]
got = find("9965769312"); assert [(x["book_id"], x["kabis_id"], x["copies"]) for x in got] == [(b["id"], None, 3), (None, 2, 0)], got

second = ok(c.post(P + "/copies", headers=S, json={"kabis_id": 2}))[0]["book"]  # тот же ISBN, другой том
assert second["id"] != b["id"] and second["isbn"] is None and second["title"] == "Право. Том 2"
ok(c.post(P + "/copies", headers=S, json={"kabis_id": 3}))
own = ok(c.post("/catalog/books", headers=S, json={"title": "Своя: книга", "isbn": "978-601-04-1234-7"}))["id"]
kabis(4, "Своя книга", "9786010412347")
assert ok(c.post(P + "/copies", headers=S, json={"kabis_id": 4}))[0]["book"]["id"] == own
refused(c.post(P + "/copies", headers=S, json={"kabis_id": 99}), "book_not_found", 404)
assert c.post(P + "/copies", headers=S, json={"kabis_id": 1, "book_id": own}).status_code == 422
card(A); ok(issue(1, r[0]["barcode"]))
''')
