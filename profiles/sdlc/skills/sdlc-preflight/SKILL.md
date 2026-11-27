---
name: sdlc-preflight
description: Этап 7 SDLC. Проверяет, что все подзадачи действительно выполнены и изменения есть в коде, и записывает результат в .sdlc/<TICKET>/verification/preflight.md. Используй, когда все задачи в статусе done.
---

# SDLC 7: preflight

## Артефакты

Артефакты тикета лежат в `.sdlc/<TICKET>/`. Структура папки и общие правила оформления — в [artifacts.md](../sdlc/artifacts.md).

- Читает: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/tasks/task<N>.md`.
- Создаёт: `.sdlc/<TICKET>/verification/preflight.md` (через субагента `sdlc-verifier`).
- Другие артефакты не меняй.

1. Убедись, что у всех `tasks/task<N>.md` стоит `status: done`. Если нет, вернись к `sdlc-implement`.
2. Поручи проверку субагенту `sdlc-verifier`: передай путь `.sdlc/<TICKET>/`. Если субагенты недоступны, выполни его инструкцию сам. Проверку делает тот, кто не писал код: так меньше шансов пропустить невыполненное.
3. Прочитай `verification/preflight.md`.
   - `status: passed` — переходи к `sdlc-review`.
   - `status: failed` — для каждой невыполненной позиции заведи задачу на исправление (см. `sdlc-implement`), выполни её и запусти preflight заново. Файл `preflight.md` при повторной проверке перезаписывается.
