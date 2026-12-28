// Translations for the KABIS catalogue page. Merged in i18n.ts under `kabis`.
const ru = {
  nav: "Кабис", title: "Каталог Кабис",
  intro: "Книги из программы Кабис: описания, экземпляры и файлы. Здесь их можно только смотреть, менять их нужно в самом Кабисе.",
  sync: "Обновить из Кабиса", syncing: "Загружаем…", progress: "Загружено {{done}} из {{total}}. Это занимает 3–5 минут, страницу можно закрыть.", starting: "Подключаемся к Кабису…",
  last: "Обновлено {{date}}. Книг: {{books}}, с файлами: {{files}}.", never: "Список ещё не загружали. Нажмите «Обновить из Кабиса».",
  all: "Все книги", withFiles: "С файлами", search: "Название, автор, ISBN или тема", lang: "Язык", anyLang: "Любой язык", langs: { ru: "Русский", kk: "Казахский", en: "Английский" },
  book: "Книга", published: "Издание", copies: "Экземпляров", files: "Файлы", open: "Открыть файл", openN: "Открыть файл {{n}}",
  description: "Описание", subjects: "Рубрики", keywords: "Ключевые слова", places: "Где хранится", count: "{{n}} экз.", bbk: "ББК", sign: "Авторский знак", id: "Номер в Кабисе",
  errors: {
    kabis_off: "Связь с Кабисом не настроена на сервере.", kabis_unavailable: "Кабис не отвечает. Проверьте, включён ли его сервер, и попробуйте ещё раз.", kabis_changed: "Кабис вернул страницу в незнакомом виде. Список не обновлён полностью.",
    kabis_incomplete: "Кабис отдал не все книги. Попробуйте обновить ещё раз.", kabis_interrupted: "Загрузка прервалась. Запустите её ещё раз.", kabis_failed: "Не удалось сохранить список. Попробуйте ещё раз.", kabis_running: "Загрузка уже идёт.",
    kabis_file_missing: "Этого файла нет в Кабисе.", kabis_link_expired: "Ссылка устарела. Откройте файл ещё раз.",
  },
};
const kk: typeof ru = {
  nav: "Кабис", title: "Кабис каталогы",
  intro: "Кабис бағдарламасындағы кітаптар: сипаттамасы, даналары және файлдары. Мұнда тек қарауға болады, өзгерту Кабистің өзінде жасалады.",
  sync: "Кабистен жаңарту", syncing: "Жүктелуде…", progress: "{{total}} кітаптың {{done}} жүктелді. Бұл 3–5 минут алады, бетті жабуға болады.", starting: "Кабиске қосылудамыз…",
  last: "Жаңартылды: {{date}}. Кітаптар: {{books}}, файлы бары: {{files}}.", never: "Тізім әлі жүктелмеген. «Кабистен жаңарту» түймесін басыңыз.",
  all: "Барлық кітап", withFiles: "Файлы бар", search: "Атауы, авторы, ISBN немесе тақырыбы", lang: "Тілі", anyLang: "Кез келген тіл", langs: { ru: "Орысша", kk: "Қазақша", en: "Ағылшынша" },
  book: "Кітап", published: "Басылым", copies: "Дана саны", files: "Файлдар", open: "Файлды ашу", openN: "{{n}}-файлды ашу",
  description: "Сипаттама", subjects: "Айдарлар", keywords: "Кілт сөздер", places: "Сақталатын орны", count: "{{n}} дана", bbk: "ББК", sign: "Авторлық белгі", id: "Кабистегі нөмірі",
  errors: {
    kabis_off: "Серверде Кабиспен байланыс бапталмаған.", kabis_unavailable: "Кабис жауап бермейді. Оның сервері қосулы екенін тексеріп, қайталап көріңіз.", kabis_changed: "Кабис бейтаныс түрдегі бетті қайтарды. Тізім толық жаңартылмады.",
    kabis_incomplete: "Кабис барлық кітапты бермеді. Қайта жаңартып көріңіз.", kabis_interrupted: "Жүктеу үзілді. Қайта іске қосыңыз.", kabis_failed: "Тізімді сақтау мүмкін болмады. Қайталап көріңіз.", kabis_running: "Жүктеу жүріп жатыр.",
    kabis_file_missing: "Бұл файл Кабисте жоқ.", kabis_link_expired: "Сілтеме ескірді. Файлды қайта ашыңыз.",
  },
};
const en: typeof ru = {
  nav: "KABIS", title: "KABIS catalogue",
  intro: "Books from the KABIS program: descriptions, copies and files. This list is read-only; changes are made in KABIS itself.",
  sync: "Update from KABIS", syncing: "Loading…", progress: "Loaded {{done}} of {{total}}. This takes 3–5 minutes; you can close the page.", starting: "Connecting to KABIS…",
  last: "Updated {{date}}. Books: {{books}}, with files: {{files}}.", never: "The list has not been loaded yet. Press “Update from KABIS”.",
  all: "All books", withFiles: "With files", search: "Title, author, ISBN or topic", lang: "Language", anyLang: "Any language", langs: { ru: "Russian", kk: "Kazakh", en: "English" },
  book: "Book", published: "Published", copies: "Copies", files: "Files", open: "Open file", openN: "Open file {{n}}",
  description: "Description", subjects: "Subjects", keywords: "Keywords", places: "Where it is kept", count: "{{n}} copies", bbk: "BBK", sign: "Author mark", id: "KABIS number",
  errors: {
    kabis_off: "The connection to KABIS is not set up on the server.", kabis_unavailable: "KABIS does not respond. Check that its server is on and try again.", kabis_changed: "KABIS returned a page in an unknown form. The list was not fully updated.",
    kabis_incomplete: "KABIS did not return every book. Try updating again.", kabis_interrupted: "Loading was interrupted. Start it again.", kabis_failed: "The list could not be saved. Try again.", kabis_running: "Loading is already in progress.",
    kabis_file_missing: "This file is not in KABIS.", kabis_link_expired: "The link has expired. Open the file again.",
  },
};
export const kabisDict = { ru, kk, en };
