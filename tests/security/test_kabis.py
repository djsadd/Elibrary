CARD = """<table class='lit1' width=650><tr valign='top'><td class='num'>1 </td><td COLSPAN=2><b>67.408</b></td><td align='right'>К &nbsp;&nbsp; каз</td></tr><tr valign='top'><td><input type='checkbox' name='IDBk' value={id}></td><td nowrap width='8%'><b>Б26</b>&nbsp;<br> </td><td colspan=2><b>Барсукова, Р.А. <br>&#1178;&#1201;&#1179;ы&#1179; {id}</b> [Текст]: Учебное пособие / Р.А. Барсукова.- доп. от 2 февраля 2009 г.- Астана: Туран-Астана, 2011.- 58 с. <br> <br>ISBN 978-601-214-131-3: 600т. 00т.<br>1. Уголовное право<br>- - коррупция - труды ППС.  <div class=10pt><i>Экземпляры:</i><br><nobr>&nbsp;* АБ, 15 экз.</nobr><br><nobr>&nbsp;* ЧЗ/2, 2 экз.</nobr><br></div> <br><div class='desc79'>{links}</div> <p class='bak'>ББК 67.408</p> </td></table>"""


def test_kabis_card_is_parsed(probe):
    probe("CatalogService", f'''
        from app.services.kabis_parser import parse_page
        links = "".join(f"<a title='Скачать' href='{{h}}' download >" for h in
                        ("/res/Папка/&#1178; 1.pdf", "C:\\\\Users\\\\User\\\\Desktop\\\\книга.pdf", "http://example.com/a.pdf", "/res/../KabisSvr.ini", "/res/"))
        [b] = parse_page({CARD!r}.replace("{{id}}", "41").replace("{{links}}", links))
        assert (b["id"], b["title"], b["authors"], b["year"], b["pages"], b["lang"], b["kind"]) == (41, "Құқық 41", "Барсукова, Р.А.", "2011", 58, "kk", "К")
        assert (b["isbn"], b["bbk"], b["author_sign"]) == ("9786012141313", "67.408", "Б26")
        assert b["subjects"] == ["Уголовное право"] and b["keywords"] == ["коррупция", "труды ППС"]
        assert b["copies"] == [{{"place": "АБ", "count": 15}}, {{"place": "ЧЗ/2", "count": 2}}]
        assert b["files"] == [{{"name": "Қ 1.pdf", "path": "Папка/Қ 1.pdf"}}, {{"name": "книга.pdf", "path": "книга.pdf"}},
                              {{"name": "http://example.com/a.pdf", "url": "http://example.com/a.pdf"}}]
        assert parse_page("<html>Сеанс остановлен</html>") == []
    ''')


def test_kabis_sync_access_and_files(probe):
    probe("CatalogService", f'''
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from urllib.parse import parse_qs, unquote, urlsplit
        from fastapi.testclient import TestClient
        state = {{"ids": [1, 2, 3], "total": None}}
        PDF = b"%PDF-1.5 0123456789"
        class Kabis(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_HEAD(self): self.do_GET()
            def do_GET(self):
                path, status, extra = unquote(urlsplit(self.path).path), 200, {{}}
                if path == "/Default.asp":
                    q = parse_qs(urlsplit(self.path).query)
                    start = int(q.get("startnum", ["1"])[0]) - 1
                    links = "<a title='Скачать' href='/res/&#1178; 1.pdf' download ><a title='Скачать' href='/res/x.htm' download ><a title='Скачать' href='/res/no.pdf' download >"
                    cards = "".join({CARD!r}.replace("{{id}}", str(i)).replace("{{links}}", links if i == 1 else "") for i in state["ids"][start:start + 2])
                    body = (f"Отобрано по запросу: <b><font size=3>{{state['total'] or len(state['ids'])}}</font> <a href='?fndcount=7&qnum=1&x'>" + cards).encode("cp1251")
                elif path in ("/res/Қ 1.pdf", "/res/x.htm"):
                    body = PDF
                    if self.headers.get("Range") == "bytes=0-3":
                        body, status, extra = PDF[:4], 206, {{"Content-Range": f"bytes 0-3/{{len(PDF)}}"}}
                else:
                    body, status = b"no", 404
                self.send_response(status)
                for k, v in {{"Content-Length": str(len(body)), "Content-Type": "text/html", **extra}}.items(): self.send_header(k, v)
                self.end_headers()
                if self.command != "HEAD": self.wfile.write(body)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Kabis)
        threading.Thread(target=server.serve_forever, daemon=True).start()

        from app.core.config import settings
        from app.main import app
        from app.services import kabis
        from app.utils.authz import AuthUser, get_current_user
        settings.KABIS_URL = f"http://127.0.0.1:{{server.server_port}}/"
        settings.SEARCH_ADMIN_TOKEN = "k" * 40
        kabis.PAGE = 2
        c = TestClient(app)
        def role(name): app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=1, roles=[name])
        R = "/catalog/kabis"

        assert c.get(R + "/books").status_code == 401
        role("student")
        for method, path in (("get", "/books"), ("get", "/status"), ("post", "/sync"), ("post", "/books/1/files/0/link")):
            assert getattr(c, method)(R + path).status_code == 403, path

        role("librarian")
        assert c.get(R + "/status").json()["state"] == "idle"
        assert c.post(R + "/sync").status_code == 202  # фоновая задача закончится до возврата из TestClient
        s = c.get(R + "/status").json()
        assert (s["state"], s["books"], s["total"], s["with_files"]) == ("done", 3, 3, 1), s
        find = lambda **p: [b["id"] for b in c.get(R + "/books", params=p).json()["items"]]
        assert find() == [3, 2, 1] and find(files=True) == [1] and find(q="ҚҰҚЫҚ коррупция") == [3, 2, 1] and find(q="ҚҰҚЫҚ нет") == []
        assert find(q="100%") == [] and find(q="9786012141313 барсукова") == [3, 2, 1] and find(lang="ru") == []

        # Удалённая в КАБИС книга исчезает только после полной загрузки
        state.update(ids=[1, 2], total=5)
        c.post(R + "/sync"); s = c.get(R + "/status").json()
        assert s["state"] == "failed" and s["books"] == 3, s
        state.update(total=None)
        c.post(R + "/sync"); assert find() == [2, 1]
        from app.core.db import SessionLocal
        with SessionLocal() as db:
            assert kabis.claim(db) and not kabis.claim(db)
            assert c.post(R + "/sync").status_code == 409
            db.query(kabis.KabisSync).update({{"heartbeat": kabis._now() - kabis.STALE * 2}}); db.commit()
            assert kabis.status(db)["error"] == "kabis_interrupted" and kabis.claim(db)

        url = c.post(R + "/books/1/files/0/link").json()["url"].removeprefix("/api")
        app.dependency_overrides.clear()
        r = c.get(url)
        assert r.status_code == 200 and r.content == PDF and r.headers["content-type"] == "application/pdf", r.text
        assert r.headers["content-disposition"].startswith("inline")
        r = c.get(url, headers={{"Range": "bytes=0-3"}})
        assert r.status_code == 206 and r.content == b"%PDF" and r.headers["content-range"].startswith("bytes 0-3/")
        for bad in (url[:-1] + ("0" if url[-1] != "0" else "1"), url.replace("/files/0", "/files/1"), url.replace("expires=", "expires=9"), url + "é"):
            assert c.get(bad).status_code == 403, bad
        role("admin")
        page = c.get(c.post(R + "/books/1/files/1/link").json()["url"].removeprefix("/api"))
        assert page.headers["content-disposition"].startswith("attachment") and "html" not in page.headers["content-type"]
        assert c.post(R + "/books/1/files/2/link").status_code == 404 and c.post(R + "/books/1/files/9/link").status_code == 404
        server.shutdown()
        server.server_close()
        assert c.post(R + "/books/1/files/0/link").json()["detail"] == "kabis_unavailable"
        settings.KABIS_URL = ""
        assert c.post(R + "/sync").json()["detail"] == "kabis_off"
    ''')
