---
name: sdlc-ship
description: Этап 9 SDLC. После пройденных проверок создаёт коммит, отправляет ветку в репозиторий и открывает pull request. Используй после успешного ревью.
---

# SDLC 9: коммит и pull request

## Артефакты

Артефакты тикета лежат в `.sdlc/<TICKET>/`. Структура папки и общие правила оформления — в [artifacts.md](../sdlc/artifacts.md).

- Читает: `.sdlc/<TICKET>/verification/preflight.md`, `.sdlc/<TICKET>/verification/final-report-N.md` (последний), `.sdlc/<TICKET>/discovery/issue.md`.
- Другие артефакты не меняй.

1. Проверь, что последний `verification/final-report-N.md` в статусе `passed`, а `preflight.md` — в статусе `passed`. Если нет, вернись к нужному этапу.
2. Покажи разработчику итог: список изменённых файлов, результат тестов, ссылку на последний отчёт ревью. Получи явное подтверждение на коммит и push.
3. Добавь в индекс только файлы, изменённые по задачам (`git add <files>`, не `git add -A`). Папку `.sdlc/` в коммит не добавляй, если разработчик не попросил об этом.
4. Сообщение коммита — по скилу `commit-message`. В конце тела добавь `Closes #<TICKET>`.
5. Отправь ветку: `git push -u origin <branch>`.
6. Открой PR по скилу `pull-request`. В разделе «Why» дай ссылку на issue, в «How to test» — команды из `preflight.md`.
7. Верни ссылку на PR и оставь в issue комментарий со ссылкой: `gh issue comment <TICKET> --body "PR: <url>"`.
