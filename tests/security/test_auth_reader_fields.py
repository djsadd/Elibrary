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
