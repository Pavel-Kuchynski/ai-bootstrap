# ai-bootstrap

Каталог агентов, скилов и правил для AI-ассистентов, сгруппированных в профили. Устанавливается в любой репозиторий одной командой через npm.

```bash
npx ai-bootstrap list                          # доступные профили
npx ai-bootstrap install developer          # установить профиль (вместе с base через extends)
npx ai-bootstrap install base -t claude        # только под Claude Code
npx ai-bootstrap install base --dry-run        # показать изменения без записи
npx ai-bootstrap status                        # что установлено и что изменено локально
npx ai-bootstrap sync                          # перегенерировать после обновления пакета
npx ai-bootstrap uninstall developer        # удалить профиль (--all — всё)
```

Пока пакет не опубликован, ставится прямо из git: `npx github:<org>/ai-bootstrap install base`.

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
  "targets": ["claude", "copilot"],
  "agents": ["agents/test-writer.md"],
  "skills": [],
  "rules": ["rules/typescript.md"]
}
```

- `name` должен совпадать с именем папки профиля.
- Пути указываются относительно папки профиля.
- `extends`: родительские профили ставятся первыми. Одноимённый агент, скил или правило в дочернем профиле переопределяет родительский.
- `targets`: цели по умолчанию, если не передан `--target`. Если поле не задано, ставятся все цели.
- Имена (файл агента или правила, папка скила) пишутся в kebab-case. `name` во frontmatter, если указан, должен совпадать с именем файла или папки.

### Добавить профиль

1. Создать `profiles/<name>/manifest.json` и файлы.
2. `npm run validate`: проверяет все профили и рендерит их под все цели.
3. `npm test`.

Требуется Node.js 20+.
