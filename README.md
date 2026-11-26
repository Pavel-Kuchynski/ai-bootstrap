# ai-bootstrap

Каталог агентов, скилов и правил для AI-ассистентов, сгруппированных в профили. Устанавливается в любой репозиторий одной командой через npm.

```bash
npx @pavel-kuchynski/ai-bootstrap list                  # доступные профили
npx @pavel-kuchynski/ai-bootstrap install developer     # установить профиль (вместе с base), спросит инструменты
npx @pavel-kuchynski/ai-bootstrap install base -t claude  # без вопроса: только под Claude Code
npx @pavel-kuchynski/ai-bootstrap install base --dry-run  # показать изменения без записи
npx @pavel-kuchynski/ai-bootstrap status                # что установлено и что изменено локально
npx @pavel-kuchynski/ai-bootstrap sync                  # перегенерировать после обновления пакета
npx @pavel-kuchynski/ai-bootstrap uninstall developer   # удалить профиль (--all — всё)
```

На npm есть чужой пакет с именем `ai-bootstrap`. Поэтому пакет scoped и `npx ai-bootstrap` без scope писать нельзя: он скачает чужой код. Сама команда после установки называется `ai-bootstrap`.

## Запуск без публикации в npm

Все команды выполняются в репозитории, куда ставятся агенты. Пример: `C:\programm\demo_session`.

### `npm link`: для разработки ai-bootstrap

Создаёт глобальную ссылку на рабочую копию. Правки в профилях и коде действуют сразу, без пересборки.

```powershell
cd C:\programm\ai-bootstrap
npm link

cd C:\programm\demo_session
ai-bootstrap list
ai-bootstrap install developer
```

Убрать ссылку: `npm unlink -g @pavel-kuchynski/ai-bootstrap`.

### `npm pack`: проверить пакет в том виде, в каком его опубликуют

В архив попадают только файлы из `files` в `package.json`. Так видно, не забыт ли какой-то файл.

```powershell
cd C:\programm\ai-bootstrap
npm pack                     # создаёт pavel-kuchynski-ai-bootstrap-0.1.0.tgz

cd C:\programm\demo_session
npx --package C:\programm\ai-bootstrap\pavel-kuchynski-ai-bootstrap-0.1.0.tgz ai-bootstrap install developer
```

`--package` обязателен: `npx <путь к .tgz>` без него ничего не запускает.

### Verdaccio: локальный npm-registry

Нужен, чтобы проверить ровно ту команду, которую будут запускать пользователи (`npx @pavel-kuchynski/ai-bootstrap ...`).

```powershell
npx verdaccio                                         # в отдельном терминале, registry на http://localhost:4873

cd C:\programm\ai-bootstrap
npm adduser --registry http://localhost:4873          # один раз, любой логин и пароль
npm publish --registry http://localhost:4873          # для новой публикации повышайте "version"

cd C:\programm\demo_session
npx --registry http://localhost:4873 @pavel-kuchynski/ai-bootstrap install developer
```

### Прямо с GitHub

```powershell
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install developer
```

В npm 12 загрузка пакетов из git по умолчанию запрещена (`EALLOWGIT`), поэтому нужен флаг `--allow-git=all`. npm клонирует репозиторий через git с вашими учётными данными, так что приватный репозиторий тоже подходит. Архив `https://github.com/.../archive/...tar.gz` для приватного репозитория не подойдёт: npm скачивает его без авторизации и получает 404. К тому же для архивов нужен ещё флаг `--allow-remote=all`.

## Выбор инструментов

При первой установке CLI спрашивает, с какими инструментами работают в репозитории, и ставит файлы только для них:

```
Which AI tools do you use in this repository?
  1) Claude Code / CodeMie Code (.claude/)
  2) GitHub Copilot (.github/)
  3) Other agents that read AGENTS.md: Codex, Cursor, ... (AGENTS.md)
Enter numbers separated by commas (e.g. 1 or 1,3):
```

Выбор сохраняется в `.ai-bootstrap.lock.json`, следующие `install` и `sync` его используют. Поменять выбор можно через `--target`, например `install developer -t claude,copilot`: файлы для убранных инструментов будут удалены. Без терминала (CI, скрипты) `--target` обязателен.

## Куда что устанавливается

| Что | `claude` (Claude Code, CodeMie Code) | `copilot` (GitHub Copilot) | `agents-md` (CodeMie, Codex, Cursor и др.) |
|---|---|---|---|
| Агенты | `.claude/agents/<name>.md` | `.github/agents/<name>.agent.md` | — |
| Скилы | `.claude/skills/<name>/` | `.github/skills/<name>/` | — |
| Правила без `globs` | `.claude/rules/<name>.md` | блок в `.github/copilot-instructions.md` | блок в `AGENTS.md` |
| Правила с `globs` | `.claude/rules/<name>.md` с `paths:` + хук в `.claude/settings.json` | `.github/instructions/<name>.instructions.md` с `applyTo:` | `.ai-bootstrap/rules.mjs` + инструкция в `AGENTS.md` |

Целевые пути задаются в `src/targets.js`. Новая цель добавляется туда же.

Для Copilot у агента остаются только `name` и `description`: имена инструментов и моделей в Claude Code и Copilot разные, поэтому `tools`/`model` не переносятся.

Если `AGENTS.md` или `copilot-instructions.md` уже существуют, ai-bootstrap управляет только блоком между `<!-- ai-bootstrap:begin -->` и `<!-- ai-bootstrap:end -->`, остальной текст файла не трогает.

## Правила по файлам, которые правит агент

У правила может быть поле `globs` во frontmatter. Тогда оно действует только для подходящих файлов и не занимает контекст, пока агент с ними не работает:

```markdown
---
description: TypeScript conventions
globs: ["**/*.ts", "**/*.mts"]
---
```

Для таких правил в репозиторий ставятся `.ai-bootstrap/rules.mjs` и индекс `.ai-bootstrap/rules.json`:

```bash
node .ai-bootstrap/rules.mjs src/server.ts docs/api.md   # правила для этих файлов
node .ai-bootstrap/rules.mjs --list                      # все правила по файлам и их glob
```

- **Claude Code.** В `.claude/settings.json` добавляется хук `PreToolUse` на `Edit|Write|MultiEdit|NotebookEdit`. Перед правкой хук берёт путь из `tool_input.file_path` и передаёт подходящие правила агенту через `additionalContext`. Каждое правило передаётся один раз за сессию. Ошибка в хуке правку не блокирует. Остальное содержимое `settings.json` не меняется: свой хук ai-bootstrap находит по пути `.ai-bootstrap/` в команде.
- **CodeMie, Codex и др. (AGENTS.md).** Правила по файлам не вставляются в `AGENTS.md`. Вместо этого там есть инструкция вызывать скрипт перед правкой и список правил с их glob.
- **Copilot** применяет `applyTo` сам, скрипт ему не нужен.

Glob задаётся относительно корня репозитория: `**`, `*`, `?`, `{a,b}`. Glob без `/` сравнивается и с именем файла в любой папке, поэтому `*.ts` работает как `**/*.ts`. Нужен Node.js в окружении агента.

## Lock-файл и конфликты

В целевом репозитории создаётся `.ai-bootstrap.lock.json`: установленные профили, цели и хэши всех записанных файлов. Его стоит коммитить. По нему:

- `sync` и `uninstall` знают, какие файлы принадлежат ai-bootstrap, и удаляют лишние;
- файлы, изменённые вручную, или чужие файлы по тем же путям не перезаписываются. Команда завершается с ошибкой и ничего не пишет, пока не передан `--force`.

## Структура репозитория

```
profiles/
  <profile>/
    manifest.json        # манифест профиля
    agents/<name>.md     # субагенты (frontmatter: name, description, tools, model)
    skills/<name>/SKILL.md (+ любые вспомогательные файлы скила)
    rules/<name>.md      # правила (frontmatter: description, globs — необязательно)
schemas/manifest.schema.json
src/                     # CLI и установщик, без внешних зависимостей
  runtime/rules.mjs      # скрипт выбора правил, копируется в целевой репозиторий
test/
```

### Манифест

```json
{
  "$schema": "../../schemas/manifest.schema.json",
  "name": "developer",
  "description": "Node.js/TypeScript backend",
  "version": "0.1.0",
  "extends": ["base"],
  "agents": ["agents/test-writer.md"],
  "skills": [],
  "rules": ["rules/typescript.md"]
}
```

- `name` должен совпадать с именем папки профиля.
- Пути указываются относительно папки профиля.
- `extends`: родительские профили ставятся первыми. Одноимённый агент, скил или правило в дочернем профиле переопределяет родительский.
- Имена (файл агента или правила, папка скила) пишутся в kebab-case. `name` во frontmatter, если указан, должен совпадать с именем файла или папки.

### Добавить профиль

1. Создать `profiles/<name>/manifest.json` и файлы.
2. `npm run validate`: проверяет все профили и рендерит их под все цели.
3. `npm test`.

Требуется Node.js 20+.
