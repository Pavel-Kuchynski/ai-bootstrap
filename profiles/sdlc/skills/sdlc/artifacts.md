# Артефакты SDLC

Все артефакты тикета лежат в `.sdlc/<TICKET>/`, где `<TICKET>` — номер issue в GitHub (например, `.sdlc/42/`).

```
.sdlc/<TICKET>/
  discovery/issue.md               # этап 1: текст issue
  discovery/code.md                # этап 2: исследование кода
  plan.md                          # этапы 3–4: план, status: draft | approved
  tasks/task1.md, task2.md, ...    # этапы 5–6: подзадачи, status: todo | in-progress | done
  verification/preflight.md        # этап 7: проверка выполнения задач
  verification/final-report-N.md   # этап 8: отчёты ревью, N = 1, 2, ...
```

- У каждого файла есть frontmatter с полями `ticket` и `status`. По статусам оркестратор (скил `sdlc`) понимает, с какого этапа продолжать работу. Меняйте статус сразу, как только он изменился.
- Пишите по-русски, коротко и по делу. Ссылки на код давайте в виде `path/to/file.ext:line`.
- Не удаляйте и не переписывайте задним числом артефакты завершённых этапов. Если план меняется после утверждения, добавьте раздел «Изменения» с датой и причиной.

## Кто с какими артефактами работает

Ч — читает, С — создаёт, И — изменяет. Пути относительно `.sdlc/<TICKET>/`. Каждый скил и субагент меняет только артефакты, отмеченные для него буквами С и И.

| Скил / субагент | `discovery/issue.md` | `discovery/code.md` | `plan.md` | `tasks/task<N>.md` | `verification/preflight.md` | `verification/final-report-N.md` |
|---|---|---|---|---|---|---|
| `sdlc` (оркестратор) | Ч | Ч | Ч | Ч | Ч | Ч |
| `sdlc-issue` | С | | | | | |
| `sdlc-discovery` | Ч, И (раздел «Неясности») | С через `sdlc-explorer` | | | | |
| `sdlc-explorer` | Ч | С | | | | |
| `sdlc-plan` | Ч | Ч | С | | | |
| `sdlc-plan-review` | Ч | Ч | Ч, И | | | |
| `sdlc-tasks` | | Ч | Ч | С | | |
| `sdlc-implement` | | Ч | Ч | Ч, С (исправления), И (`status`) | Ч (при исправлениях) | Ч (при исправлениях) |
| `sdlc-implementer` | | Ч | Ч | Ч, И (раздел «Результат») | Ч (при исправлениях) | Ч (при исправлениях) |
| `sdlc-preflight` | | | Ч | Ч | С через `sdlc-verifier` | |
| `sdlc-verifier` | | | Ч | Ч | С | |
| `sdlc-review` | | | Ч | | Ч | С через `sdlc-reviewer`, И (отметки «отклонено») |
| `sdlc-reviewer` | Ч | | Ч | | | Ч (прошлый), С |
| `sdlc-ship` | Ч | | | | Ч | Ч (последний) |
