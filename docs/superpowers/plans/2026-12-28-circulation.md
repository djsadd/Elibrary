# Circulation Implementation Plan

**Goal:** книговыдача со штрихкодами, читательским билетом, уведомлениями и аналитикой.
**Architecture:** модуль в CatalogService под `/catalog/circulation` (gateway уже проксирует `/api/catalog/*`), React-страницы в tau-login.
**Tech Stack:** FastAPI, SQLAlchemy 2, openpyxl, React 19, без новых зависимостей.
**Spec:** docs/superpowers/specs/2026-12-28-circulation-design.md

## Global Constraints
- 14 дней, 5 книг, 1 продление, напоминание за 3 дня, блок при просрочке — значения по умолчанию.
- Ошибки правил — HTTP 409 с кодом в `detail`; перевод на фронтенде (ru/kk/en).
- Staff = admin, librarian. Читатель видит только свои данные.

## Review Focus
- Скан ISBN вместо кода экземпляра; скан при русской/казахской раскладке.
- Две одновременные выдачи одного экземпляра.
- Поздно открытый сайт: одно актуальное напоминание, а не пачка.
- Формулы в названиях книг при выгрузке в Excel.
- Читатель без имени или с заблокированным билетом.

## Tasks
- [ ] 1. Модели, правила, API: `CatalogService/app/{models,schemas,services,api}/circulation*.py`; тест `tests/security/test_circulation.py`
- [ ] 2. AuthService: поиск по ФИО, факультет/группа из Platonus; тест `tests/security/test_auth_reader_fields.py`
- [ ] 3. Code 128C + билет + вкладка профиля; `scripts/check-circulation.mjs`
- [ ] 4. Стойка, экземпляры, выдачи, аналитика, правила в админке
- [ ] 5. Колокольчик и наличие в каталоге
- [ ] 6. Проверка в браузере, ревью, push ветки
