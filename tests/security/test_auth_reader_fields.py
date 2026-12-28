def test_staff_find_readers_by_full_name(probe):
    probe("AuthService", '''
        from fastapi.testclient import TestClient
        from app.main import app
        from app.api.routes import require_admin
        from app.core.db import SessionLocal
        from app.models.user import User
        app.dependency_overrides[require_admin] = lambda: None
        with SessionLocal() as db:
            db.add_all([User(id=i, email=f"{i}@example.com", hashed_password="x", first_name=f, last_name=l, iin=n)
                        for i, f, l, n in [(1, "Иван", "Петров", "010101500123"), (2, "Иван", "Сидоров", "020202500456")]])
            db.commit()
        c = TestClient(app)
        find = lambda q: sorted(u["id"] for u in c.get("/auth/users", params={"q": q}).json()["items"])
        assert find("Иван") == [1, 2]
        assert find("Петров Иван") == find("Иван Петров") == [1]
        assert find("020202500456") == [2] and find("Иван Нет") == []
        assert len(find("")) == 2
    ''')


def test_study_info_tolerates_unknown_platonus_payloads(probe):
    probe("AuthService", '''
        from app.services.platonus_rest import study_info
        assert study_info({"student": {"facultyName": "IT", "groupName": " IT-21 "}}) == {"faculty": "IT", "group_name": "IT-21"}
        assert study_info({"faculty": {"id": 1, "name": "Право"}, "student": {"studyGroup": 15}}) == {"faculty": "Право"}
        for payload in ({}, {"student": None}, {"student": {"faculty": 7, "group": "12"}}, {"student": [1]}):
            assert study_info(payload) == {}, payload
    ''')


def test_platonus_role_decides_whose_record_is_read(probe):
    """Student and employee ids overlap in Platonus: a staff id must never be looked up as a student."""
    probe("AuthService", '''
        import fakeredis
        from fastapi.testclient import TestClient
        from app.main import app
        from app.core.db import SessionLocal
        from app.models.user import User
        from app.services import platonus_rest as p, security_controls
        from app.utils import tokens
        tokens.r = security_controls.r = fakeredis.FakeRedis(decode_responses=True)
        with SessionLocal() as db:
            db.add(User(id=1, email="victim@example.com", hashed_password="x", iin="010101500123", role="student", is_active=True))
            db.commit()
        reads = []
        p.login = lambda **k: p.PlatonusSession(auth_token="t", sid="s")
        p.get_person_id = lambda **k: "77"
        p.get_student_info = lambda **k: reads.append("student") or {"student": {"iin": "010101500123"}}
        p.get_employee_info = lambda **k: reads.append("employee") or {"employee": {"iin": "020202500456", "mail": "t@example.com"}}
        c = TestClient(app)
        def enter(*names):
            reads.clear()
            p.get_roles = lambda **k: [{"name": n} for n in names]
            return c.post("/auth/platonus", json={"login": "a", "password": "b"}).status_code
        for names in (["Отдел по работе со студентами"], ["Кадры"], []):
            assert enter(*names) == 403 and reads == [], names
        with SessionLocal() as db:
            assert db.query(User).count() == 1
        assert enter("Студент") == 200 and reads == ["student"]
        assert enter("Администратор системы", "Преподаватель") == 200 and reads == ["employee"]

        # Technical staff: own record only, existing Elib role kept, nothing elevated.
        with SessionLocal() as db:
            db.add(User(id=50, email="boss@example.com", hashed_password="x", iin="030303500789", role="admin", is_active=True))
            db.commit()
        def tech(login, iin, first, last, *names):
            reads.clear()
            p.get_roles = lambda **k: [{"name": n} for n in names]
            p.get_employee_info = lambda **k: reads.append("employee") or {"employee": {"iin": iin, "firstname": first, "lastname": last}}
            return c.post("/auth/platonus", json={"login": login, "password": "b"})
        roles = ("Администратор системы (ЦОС)", "WEB-программист")
        before = SessionLocal().query(User).count()
        for first, last in (("Айнұр", "Бақтыбай"), ("Ерасыл", "Иванов"), (None, None), ("", "Бахытжанулы")):
            assert tech("Бахытжанулы_Ерасыл", "010101500123", first, last, *roles).status_code == 403, last
        assert SessionLocal().query(User).count() == before
        for role in roles:
            r = tech("Бахытжанулы_Ерасыл", "030303500789", "Ерасыл", "Бахытжанұлы", role)
            assert r.status_code == 200 and reads == ["employee"], r.text
            assert str(tokens.decode(r.json()["access_token"])["sub"]) == "50"
        assert tech("Новый_Иван", "040404500111", "Иван", "Новый", *roles).status_code == 200
        with SessionLocal() as db:
            assert db.get(User, 50).role == "admin"
            assert db.query(User).filter_by(iin="040404500111").one().role == "student"
    ''')
