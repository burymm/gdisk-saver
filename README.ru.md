# gdisk-saver

[![CI](https://github.com/burymm/gdisk-saver/actions/workflows/ci.yml/badge.svg)](https://github.com/burymm/gdisk-saver/actions/workflows/ci.yml)

Скачивание Google Docs, Google Sheets, Google Slides и обычных файлов Google Drive на диск.

## Как пользоваться самому (без всяких помощников)

```bash
cd /Users/mikalaibury/work/gdisk-saver

# 1. один документ
./gdisk "https://docs.google.com/document/d/<id>/edit"

# 2. папка Google Drive
./gdisk --folder "https://drive.google.com/drive/folders/<id>"

# 3. очередь: список ссылок в queue.txt (обычные документы и папки вперемешку)
./gdisk --file queue.txt

# 4. интерактивный режим: скрипт сам спрашивает ссылки
./gdisk
```

Чтобы команда была доступна из любого каталога, один раз выполни:

```bash
cd /Users/mikalaibury/work/gdisk-saver && npm link
```

После этого в любом месте работает `gdisk-saver <url>` (то же, что `./gdisk`).
Отменить: `npm unlink -g gdisk-saver`.

#### Windows

Код кроссплатформенный (чистый Node.js), но есть нюансы:

- обёртка `gdisk` — это bash-скрипт, в Windows используй `gdisk.cmd` (cmd) или
  `gdisk.ps1` (PowerShell), либо просто `node bin\gdisk-saver.mjs`;
- Google Chrome ищется в стандартных местах
  (`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  `C:\Program Files (x86)\...`, `%LOCALAPPDATA%\...`). Если Chrome не
  установлен — выполни `npm run install-browser` и запускай с
  `--channel chromium`;
- в `config.json` пути можно задавать виндовыми
  (`"out": "C:\\Users\\me\\Downloads\\gdocs"`), относительные считаются от
  каталога скрипта;
- тесты идут на macOS, Ubuntu и Windows (GitHub Actions).

Команды, структура папок, архивы и форматы — одинаковые на всех ОС.

## Настройки по умолчанию

Файл `config.json` рядом со скриптом:

```json
{
  "out": "downloads",
  "paper": "A4",
  "recursive": true,
  "archive": true,
  "archiveDir": ".",
  "profile": ".browser-profile",
  "channel": null,
  "viewport": { "width": 1440, "height": 900 }
}
```

Значения из конфига можно переопределить ключами командной строки
(`--out`, `--paper`, `--recursive`, ...). Пути относительные считаются от
каталога скрипта.

### Что где лежит

| Путь | Что это |
|------|---------|
| `downloads/` | скачанные файлы, структура папок Drive сохраняется (+ `_manifest.jsonl` с журналом) |
| `gdisk-<дата>-<время>.zip` | архив этого прогона, как дамп: каждый запуск создаёт новый файл |
| `queue.txt` | твоя очередь ссылок, по одной в строке, `#` — комментарий |
| `.browser-profile/` | профиль Chrome с сессией Google (не коммитить, беречь как пароль) |
| `config.json` | настройки по умолчанию |
| `test/probes/` | одноразовые скрипты расследований, см. README внутри |

### Структура папок и архив

Вложенные папки обходятся по умолчанию, и их структура повторяется в
`downloads/`:

```
downloads/
├── TEST Общая папка/
│   ├── Копия Test.pdf
│   └── test1.docx
└── test2 Общая папка/
    └── new test.docx
```

В конце прогона собирается архив `gdisk-ГГГГ-ММ-ДД-ЧЧММ.zip` — ровно те
файлы, что скачались в этом запуске, с той же структурой. Повторный запуск
создаёт новый архив, предыдущие не перезаписываются. Отключить: `--no-archive`,
свою папку для архивов: `--archive-dir <dir>`.

> Старый Info-ZIP `unzip` не умеет читать UTF-8 имена и поломает кириллицу.
> Распаковывай так: `ditto -x -k gdisk-....zip ./распакованное` (или двойным
> кликом в Finder, или через Python `zipfile`).

### Частые сценарии

```bash
# сначала посмотреть, что найдётся, ничего не качая
./gdisk --dry-run --file queue.txt

# всё в одну папку
./gdisk --file queue.txt --out ~/Documents/gdocs

# с вложенными папками (это уже поведение по умолчанию)
./gdisk --folder "https://drive.google.com/drive/folders/<id>" --recursive

# без вложенных папок
./gdisk --folder "https://drive.google.com/drive/folders/<id>" --no-recursive

# без архива в конце
./gdisk --file queue.txt --no-archive

# только PDF-картинки, минуя нативную выгрузку
./gdisk --capture --file queue.txt

# залогиниться отдельно и закрыть браузер
./gdisk --login-only
```

Скрипт управляет настоящим Chrome с постоянным профилем, поэтому сессия Google
создаётся один раз (с 2FA, если он включён) и переиспользуется при следующих
запусках. Формат сохраняется нативным — как объект хранится на Google Drive:

| Объект Google | Сохраняется как |
|---------------|-----------------|
| Google Doc    | `.docx`         |
| Google Sheet  | `.xlsx`         |
| Google Slides | `.pptx`         |
| Файл Drive (pdf, картинки, архивы, ...) | как есть |
| Документ без права выгрузки (только просмотр) | `.pdf` со страницами-картинками |

## Документы, которые нельзя выгрузить

Если владелец документа запретил просмотрщикам скачивание, Google отвечает
`403 Нет доступа` на всех экспорт-эндпоинтах (`/export?format=docx`,
`drive.google.com/uc?export=download` и даже на `drive.google.com/open`).

В этом случае инструмент автоматически переключается на **захват отрисованной
страницы**: документ открывается в браузере, страницы снимаются скриншотами
(текст в Google Docs рисуется на canvas, в DOM его нет), границы листа и
страниц находятся по пикселям, и из получившихся картинок собирается PDF.
Одна страница PDF = одна страница документа.

Цена такого PDF — в нём нет текстового слоя: поиск по тексту и выделение не
работают. Текстовая выгрузка (`Скопировать как Markdown`, `Cmd+C`) для
просмотрщика недоступна, поэтому другого пути у Google нет.

Проверить путь принудительно: `--capture`. Отключить авто-откат: `--no-capture`.
Формат бумаги для PDF: `--paper A4` (по умолчанию) или `--paper Letter`.

## Требования

- Node.js >= 20
- Google Chrome (используется через канал `chrome` в Playwright). Если Chrome не
  установлен, можно перейти на встроенный Chromium: `npm run install-browser` и
  запуск с ключом `--channel chromium`.

## Тесты и CI

```bash
npm test          # 19 проверок: хелперы, загрузка, детектор страниц, zip
```

Тесты идут на macOS, Ubuntu и Windows (GitHub Actions, бейдж выше). Если
прогон не стартовал сам после пуша, запусти вручную:

```bash
gh workflow run ci.yml
```

## Установка

```bash
cd /Users/mikalaibury/work/gdisk-saver
npm install
```

## Первый запуск

При первом запуске сессии Google ещё нет, поэтому инструмент открывает страницу входа:

1. `node bin/gdisk-saver.mjs` — откроется окно Chrome со страницей логина Google.
2. Войди в аккаунт (2FA тоже поддерживается) — скрипт ждёт, пока появится cookie сессии.
3. Сессия сохраняется в `.browser-profile/` и используется всеми следующими
   запусками, поэтому логин нужен только один раз.

Только проверить логин и выйти: `node bin/gdisk-saver.mjs --login-only`.

### «This browser or app may not be secure»

Google не пускает вход, когда считает браузер автоматизированным. Скрипт уже
скрывает основные признаки автоматизации (ключ `--enable-automation` убран,
`navigator.webdriver` возвращает `false` — проверяется в `test/detection.mjs`),
но Google иногда всё равно отказывает. Есть два запасных пути:

**А. Подключиться к своему Chrome (рекомендуется).** Запусти Chrome сам,
войди как обычно, а скрипт возьмёт у него сессию:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 --user-data-dir=/tmp/gds-chrome-profile

# во втором терминале
node bin/gdisk-saver.mjs --cdp http://localhost:9222 "<url>"
```

Скрипт дождётся сессии, скачает файлы и отключится — твой браузер останется
открытым.

**Б. Экспорт cookies.** Войди в обычном браузере, экспортируй cookies для
`google.com` (расширение «Get cookies.txt LOCALLY» даёт файл `cookies.txt`),
затем:

```bash
node bin/gdisk-saver.mjs --cookies cookies.txt "<url>"
```

Подойдёт и «сырой» заголовок: `--cookie-header "SSID=...; SID=..."`.

## Запуск

```bash
cd /Users/mikalaibury/work/gdisk-saver
node bin/gdisk-saver.mjs
```

1. Открывается Chrome — войди в аккаунт, который имеет доступ к документам.
2. После входа скрипт просит ссылку:

```
link> https://docs.google.com/document/d/<id>/edit
```

Вставляй ссылки по одной, `q` — выход. Ссылка на папку разворачивается
автоматически: скачиваются все элементы внутри.

### Другие режимы

```bash
# разово, одной ссылкой
node bin/gdisk-saver.mjs "https://docs.google.com/document/d/<id>/edit"

# пачка ссылок из файла (по одной в строке, # — комментарий)
node bin/gdisk-saver.mjs --file links.txt --out ~/Documents

# целая папка Drive (+ --recursive для вложенных папок)
node bin/gdisk-saver.mjs --folder "https://drive.google.com/drive/folders/<id>"

# другой формат выгрузки
node bin/gdisk-saver.mjs --format pdf "https://docs.google.com/document/d/<id>/edit"

# только определить тип, ничего не скачивать
node bin/gdisk-saver.mjs --dry-run --headless "https://docs.google.com/document/d/<id>/edit"
```

### Ключи

| Ключ | Значение |
|------|----------|
| `-f, --file <path>` | файл со ссылками (одна в строке) |
| `--folder <url>` | скачать все объекты папки Drive |
| `--recursive` | заходить во вложенные папки |
| `-o, --out <dir>` | папка для файлов, по умолчанию `<каталог утилиты>/downloads` |
| `--format <fmt>` | принудительный формат (`docx`, `pdf`, `txt`, `csv`, `xlsx`, ...) |
| `--profile <dir>` | каталог профиля браузера, по умолчанию `./.browser-profile` |
| `--channel <name>` | `chrome` (по умолчанию) или `chromium` |
| `--cdp <url>` | подключиться к уже запущенному Chrome, например `http://localhost:9222` |
| `--cookies <file>` | cookies, экспортированные из обычного браузера (`cookies.txt`) |
| `--cookie-header <s>` | «сырой» заголовок `Cookie: a=1; b=2` от запроса к google |
| `--headless` | браузер без окна (вход в Google обычно в этом режиме не работает) |
| `--no-login` | никогда не открывать страницу входа, завершиться с ошибкой, если сессии нет |
| `--login-only` | залогиниться и выйти |
| `--dry-run` | только определить тип объекта, ничего не скачивать |
| `--capture` | снять отрисованный документ в PDF (без попытки выгрузки) |
| `--no-capture` | никогда не падать на захват, а завершаться ошибкой |
| `--paper <name>` | формат бумаги для PDF: `A4` (по умолчанию) или `Letter` |
| `--no-color` | отключить цвета в выводе |

Каждое скачивание добавляет строку в `<out>/_manifest.jsonl`: id, тип, имя файла,
размер и исходную ссылку.

## Тесты

```bash
npm test                            # юнит- и интеграционные тесты (14 проверок)
node test/smoke.mjs <doc-id>        # проверка браузера и эндпоинта (ожидается HTTP 401 без сессии)
node test/detection.mjs             # проверка, что navigator.webdriver = false
```

Интеграционные тесты поднимают локальный mock-сервер и проверяют весь путь
«запрос → имя файла → файл на диске → манифест», не обращаясь к Google.

## Если что-то пошло не так

**`HTTP 401` / «Нямагчыма атрымаць доступ»** — нет cookie сессии или она истекла.
Запусти скрипт ещё раз и войди в аккаунт; профиль в `.browser-profile`
переиспользуется.

**Google пишет «This browser or app may not be secure»** — Google блокирует вход
в автоматизированный браузер. Скрипт скрывает основные признаки автоматизации,
но если блокировка осталась, используй `--cdp <url>` (подключение к своему
Chrome) или `--cookies <file>` — см. раздел «Первый запуск» выше.

**Файл сохранился с неожиданным именем** — имя берётся из заголовка
`Content-Disposition` ответа, то есть из названия документа. Существующие файлы
не перезаписываются: добавляется ` (2)`, ` (3)`, ...

**Папка развернулась пустой** — список файлов в веб-интерфейсе Drive рисуется
JavaScript'ом, а селекторы привязаны к текущей вёрстке Drive. Запусти без
`--headless` и проверь, что папка вообще открывается в окне браузера.

## Заметки

- В каталоге профиля лежат cookie сессии в обычном браузерном формате — относись
  к нему как к паролю и не коммить его (см. `.gitignore`).
- Скрипт ничего не загружает и не меняет в Google Drive — только читает.
