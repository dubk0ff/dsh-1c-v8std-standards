# dsh-1c-v8std-standards

Плагин DeepSeek Harness: добавляет навык **v8std** — стандарты разработки
1С:Предприятие 8 — в каждую сессию профиля.

Плагин регистрирует один навык в реестре `ctx.skills` и читает его прямо из
файлов пакета. Никаких патчей ядра, никаких обёрток над чужими модулями.

**Что внутри навыка:** восемь сжатых справочников, покрывающих 68 стандартов
из 166 опубликованных. Каждое правило помечено номером `stdN` — это адрес, по
которому лежит точный текст в первоисточнике. Плюс карта «симптом → код
диагностики → стандарт» для АПК, BSL Language Server и v8-code-style.

| Справочник | Тема |
|---|---|
| `naming.md` | Именование: переменные, процедуры, объекты метаданных, коды и номера |
| `modules-structure.md` | Структура модулей, виды общих модулей, области, директивы, описание процедур |
| `exceptions.md` | Исключения, `Отказ`, логирование, размещение проверок |
| `transactions.md` | Транзакции, блокировки, `ОбработкаПроверкиЗаполнения`, последовательности |
| `queries.md` | Язык запросов: оформление, условия и индексы, соединения, виртуальные таблицы |
| `client-server.md` | Серверные вызовы, трафик, директивы, локализация, параметры сеанса, кеш |
| `forms-events.md` | Обработчики событий объекта, `ОбработкаЗаполнения`, параметры выбора, права |
| `diagnostics.md` | Симптом → код АПК / BSL LS / v8-code-style → стандарт |

---

## Установка

Плагин ставится штатным механизмом DSH. Пакет объявляет `dsh.bundle`, поэтому
`dsh plugin add` не просто записывает зависимость, а подключает слой профиля и
монтирует плагин.

**Из локальной папки** — подставьте путь к скачанной папке пакета:

```bash
npx @deepseek-ai/dsh plugin --profile web add file:<путь-к-папке-пакета>
```

**Из Git** — подставьте свой адрес вместо `<owner>/<repo>`:

```bash
npx @deepseek-ai/dsh plugin --profile web add github:<owner>/<repo>
```

**Через интерфейс:** **Plugins → Add plugin**, затем адрес репозитория, имя
пакета или абсолютный путь к папке.

### Десктопное приложение

Десктоп держит собственный зарезервированный профиль `desktop`, и обычный `dsh`
отказывается его обслуживать (`profile "desktop" is managed exclusively by the
Electron application`). Нужен `dsh.cmd` из папки приложения:

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" `
    plugin --profile desktop add file:<путь-к-папке-пакета>
```

Либо установка из интерфейса — **Настройки → Плагины → Добавить плагин**.

### Требования

**Node.js ≥ 20**, **pnpm** и **git в `PATH`** — для установки из GitHub git
обязателен, для локальной папки нет.

---

## Использование

Отдельных команд у плагина нет: он только наполняет каталог навыков. Навык
подхватывается, когда речь идёт о коде 1С, о номере стандарта v8std
(«std 783») или о замечании линтера. Модель открывает справочник по теме,
ссылается на номер стандарта и даёт ссылку на полный текст.

Точные формулировки стандартов живут в первоисточнике — навык на него
ссылается, а не подменяет:

```
https://raw.githubusercontent.com/dubk0ff/v8std/main/docs/std/<N>.md
```

---

## Проверка установки

```powershell
$profile = "$env:USERPROFILE\.dsh\profiles\desktop"
node -e "const r=require('node:module').createRequire(process.argv[1]+'/x.js');const p=r('dsh-1c-v8std-standards/package.json');console.log('OK:',p.name,p.version,'| bundle:',p.dsh.bundle?'да':'НЕТ')" "$profile"
```

Ожидаемый вывод: `OK: dsh-1c-v8std-standards 1.0.1 | bundle: да`

В `package.json` профиля должны появиться две вещи:

```json
"dependencies": { "dsh-1c-v8std-standards": "file:..." },
"dsh": { "profile": { "bundles": [ "...", "dsh-1c-v8std-standards" ] } }
```

`bundles` — главное: именно эта запись подключает плагин.

В интерфейсе: **Plugins → 1C v8std standards** — карточка с иконкой, описанием
и страницей сведений. После установки начните новую сессию: каталог навыков
собирается при её старте. Дальнейшие правки в `skill/` подхватываются и в уже
открытой сессии (см. «Кэширование» ниже).

---

## Удаление

```bash
npx @deepseek-ai/dsh plugin --profile web remove dsh-1c-v8std-standards
```

Либо выключите строку плагина в **Plugins** — навык исчезнет из каталога
сессии. Плагин снимает свои регистрации через owned effects.

---

## Структура пакета

```
dsh-1c-v8std-standards/
├── package.json          манифест: dsh.bundle (активация) + экспорт локалей и иконки
├── cordis.patch.yml      патч бандла: вставляет запись плагина в дерево профиля
├── .gitattributes        окончания строк зафиксированы как LF (см. ниже)
├── lib/
│   └── index.js          хост-половина: провайдер навыка на ctx.skills
├── skill/
│   └── dsh-1c-v8std-standards/
│       ├── SKILL.md      тело навыка (frontmatter + карта справочников)
│       └── references/   восемь справочников, 68 стандартов
├── locale/               en.json, ru.json — заголовок и описание для Plugins
├── docs/                 DETAIL.md, DETAIL.ru.md, preview.svg
├── icon.svg              иконка для строки плагина
└── scripts/              проверки пакета, SVG, ссылок и контракта с реестром
```

**Почему `.gitattributes` здесь обязателен.** Без него окончания строк зависят
от личной настройки `core.autocrlf`: на Windows с `core.autocrlf=true` Git
выдаёт файлы с CRLF. Для этого пакета это не косметика — от них зависит то,
что читает хост DSH: `cordis.patch.yml` разбирается YAML-парсером,
`locale/*.json` и `package.json` — JSON, а `SKILL.md` разбирается собственным
парсером frontmatter в `lib/index.js`. Файл `* text=auto eol=lf` фиксирует LF
и в репозитории, и при checkout, независимо от настроек клонирующего.
`npm run check` это сторожит.

**Почему провайдер, а не `ctx.skills.register()`.** `register()` принимает
готовое тело навыка в память, и `resourceBase` у такого навыка непрозрачен.
Справочники — 300 КБ Markdown; втаскивать их в каталог нельзя, а без честного
`resourceBase` модель не знает, откуда их читать. Провайдер отдаёт
`resourceBase: { kind: 'directory', path }`, поэтому загрузчик навыка сообщает
модели абсолютный путь к `references/`, и та открывает нужный файл обычным
инструментом чтения.

**Кэширование.** Каталог (frontmatter) читается один раз и сбрасывается
наблюдателем за файлами. Тело навыка не кэшируется: каждый `get()` перечитывает
файл. Поэтому правка `SKILL.md` или справочника доезжает до модели **без
переустановки плагина и, как правило, без новой сессии**: при инвалидации
провайдера загрузчик навыка дописывает в историю замещающий каталог
(«This complete catalog replaces every earlier available-skills list in this
session»). Новая сессия нужна только для первого появления навыка после
установки — каталог собирается при старте сессии.

---

## Разработка

```bash
npm run release     # check -> check:svg -> test -> test:registry -> check:links
```

| Команда | Что проверяет |
|---|---|
| `npm run check` | Манифест, патч, локали, иконку, frontmatter навыка, наличие всех восьми справочников, политику вызова в `lib/index.js` |
| `npm run check:svg` | Иконка и картинка сведений: разбор, размеры холста, баланс тегов, разрешение `url(#id)`, запрещённые конструкции |
| `npm run test` | Монтирует плагин на фейковом контексте Cordis: каталог, тело, `resourceBase`, снятие регистрации |
| `npm run test:registry` | То же против **настоящего** реестра `@deepseek-ai/dsh-skill` — путь, которым пользуется загрузчик навыка |
| `npm run check:links` | Каждый адрес в навыке резолвится; ловит незаменённые плейсхолдеры и мёртвые ссылки |
| `npm run check:links:offline` | Только форма адресов, без сети |

`test:registry` требует переменную `DSH_NODE_MODULES` (общий `node_modules` установки DSH) и
запускается под ASAR-aware рантаймом Electron — обычный `node` внутрь `app.asar` не читает:

```powershell
$env:DSH_NODE_MODULES = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules"
$env:ELECTRON_RUN_AS_NODE = 1
# <путь> — абсолютный путь к папке пакета; в file:/// слэши прямые.
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe" -e "await import('file:///<путь>/scripts/test-registry.mjs')"
```

Правки в `skill/` подхватываются без пересборки: `lib/` — это исходник, а не сборка.

### Две ловушки, на которых этот плагин уже спотыкался

Обе закрыты тестами — не убирайте их при рефакторинге.

1. **`invocation` обязателен в ответе провайдера.** Реестр читает
   `skill.invocation.modelInvocable` напрямую, а `validateInvocation()` молча
   пропускает `undefined` (значения по умолчанию подставляет только
   `ctx.skills.register()`, не провайдер). Без поля ход падает с
   `Cannot read properties of undefined (reading 'modelInvocable')`.
   Ловит `npm run test:registry`.
2. **Плейсхолдер в адресе — это 404.** `.../docs/std/<N>.md` с литералом `<N>`
   не существует. Ловит `npm run check:links`.

---

## Лицензия

MIT — см. [LICENSE](LICENSE). Тексты справочников — пересказ стандартов
[v8std](https://github.com/dubk0ff/v8std) (лицензия контента CC0).
