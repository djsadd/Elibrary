from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import requests

from app.core.config import settings


_DEFAULT_BASE = "https://tau.c-platonus.kz"


def _base() -> str:
    raw = str(getattr(settings, "PLATONUS_AUTH_URL", "") or "").strip()
    try:
        u = urlparse(raw)
        if u.scheme == "https" and u.netloc:
            return f"{u.scheme}://{u.netloc}"
    except Exception:
        pass
    return _DEFAULT_BASE


@dataclass(frozen=True)
class PlatonusSession:
    auth_token: str
    sid: str


class PlatonusAuthError(RuntimeError):
    pass


def _headers(session: PlatonusSession) -> dict[str, str]:
    # Based on observed Platonus REST usage:
    # - token and sid are expected as headers
    # - X-Requested-With helps bypass some checks
    # - cookie with plt_sid/sid improves compatibility
    cookie_bits = []
    if session.sid:
        cookie_bits.append(f"plt_sid={session.sid}")
        cookie_bits.append(f"sid={session.sid}")
    cookie = "; ".join(cookie_bits)
    h = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
    }
    if session.auth_token:
        h["token"] = session.auth_token
    if session.sid:
        h["sid"] = session.sid
    if cookie:
        h["Cookie"] = cookie
    return h


def login(
    *,
    login: str,
    password: str,
    iin: str | None = None,
    ic_number: str | None = None,
    allow_deducted: bool = False,
    timeout_s: int = 20,
) -> PlatonusSession:
    url = f"{_base()}/rest/api/login"
    payload = {
        "login": login,
        "password": password,
        "iin": iin,
        "icNumber": ic_number,
        "authForDeductedStudentsAndGraduates": "true" if allow_deducted else "false",
    }
    r = requests.post(url, json=payload, headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"}, timeout=timeout_s, allow_redirects=False)
    try:
        data = r.json()
    except Exception:
        raise PlatonusAuthError(f"Authentication service returned an invalid response (HTTP {r.status_code})")

    if str(data.get("login_status", "")).lower() != "success":
        raise PlatonusAuthError("Account sign-in failed")

    auth_token = str(data.get("auth_token") or "").strip()
    sid = str(data.get("sid") or "").strip()
    if not auth_token or not sid:
        raise PlatonusAuthError("Authentication service did not return session data")
    return PlatonusSession(auth_token=auth_token, sid=sid)


def get_person_id(*, session: PlatonusSession, timeout_s: int = 20) -> str:
    url = f"{_base()}/rest/api/person/personID"
    r = requests.get(url, headers=_headers(session), timeout=timeout_s, allow_redirects=False)
    r.raise_for_status()
    data = r.json()
    pid = data.get("personID")
    if not pid:
        raise PlatonusAuthError("Authentication service did not return a user identifier")
    return str(pid)


def get_roles(*, session: PlatonusSession, timeout_s: int = 20) -> list[dict[str, Any]]:
    url = f"{_base()}/rest/api/person/roles"
    r = requests.get(url, headers=_headers(session), timeout=timeout_s, allow_redirects=False)
    r.raise_for_status()
    data = r.json()
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    return []


def get_student_info(*, session: PlatonusSession, person_id: str, lang: str = "ru", timeout_s: int = 20) -> dict[str, Any]:
    url = f"{_base()}/rest/student/studentInfo/{person_id}/{lang}"
    r = requests.get(url, headers=_headers(session), timeout=timeout_s, allow_redirects=False)
    r.raise_for_status()
    data = r.json()
    if isinstance(data, dict):
        return data
    return {"data": data}


def get_employee_info(
    *,
    session: PlatonusSession,
    person_id: str,
    org_id: int = 3,
    lang: str = "ru",
    dn: int = 1,
    timeout_s: int = 20,
) -> dict[str, Any]:
    url = f"{_base()}/rest/employee/employeeInfo/{person_id}/{org_id}/{lang}?dn={dn}"
    r = requests.get(url, headers=_headers(session), timeout=timeout_s, allow_redirects=False)
    r.raise_for_status()
    data = r.json()
    if isinstance(data, dict):
        return data
    return {"data": data}


_KAZAKH_TO_RUSSIAN = str.maketrans("әғқңөұүһіё", "агкноуухие")


def login_matches_name(login: str, first_name: Any, last_name: Any) -> bool:
    """True if a "Surname_Name" login contains both names of the record that Platonus returned."""
    def words(value: Any) -> set[str]:
        return set(re.findall(r"[^\W_]+", str(value or "").lower().translate(_KAZAKH_TO_RUSSIAN)))
    first, last = words(first_name), words(last_name)
    return bool(first and last) and (first | last) <= words(login)


# Platonus does not document its payload, so several likely spellings are accepted; unknown ones are ignored.
_STUDY_KEYS = {
    "faculty": ("facultyname", "faculty", "facultynameru"),
    "group_name": ("groupname", "studygroupname", "studygroup", "group"),
}


def study_info(info: dict[str, Any]) -> dict[str, str]:
    """Faculty and group from a studentInfo payload; only the values that were found."""
    sources = [x for x in (info.get("student"), info) if isinstance(x, dict)]
    found: dict[str, str] = {}
    for field, keys in _STUDY_KEYS.items():
        for source in sources:
            flat = {str(k).lower().replace("_", ""): v for k, v in source.items()}
            for value in (flat.get(key) for key in keys):
                if isinstance(value, dict):
                    value = value.get("name") or value.get("nameRu") or value.get("nameru")
                if isinstance(value, str) and value.strip() and not value.strip().isdigit():
                    found.setdefault(field, value.strip()[:255])
    return found
