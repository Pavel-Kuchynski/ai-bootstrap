---
name: sdlc-review
description: Этап 8 SDLC. Отдельное код-ревью изменений тикета с отчётами .sdlc/<TICKET>/verification/final-report-N.md и повторной проверкой после исправлений. Используй после успешного preflight.
---

# SDLC 8: ревью

## Артефакты

Артефакты тикета лежат в `.sdlc/<TICKET>/`. Структура папки и общие правила оформления — в [artifacts.md](../sdlc/artifacts.md).

- Читает: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/verification/preflight.md`, `.sdlc/<TICKET>/verification/final-report-<N-1>.md`.
- Создаёт: `.sdlc/<TICKET>/verification/final-report-N.md` (через субагента `sdlc-reviewer`).
- Изменяет: `.sdlc/<TICKET>/verification/final-report-N.md` — отметки «отклонено».
- Другие артефакты не меняй.

1. Убедись, что у `verification/preflight.md` стоит `status: passed`.
2. Определи номер отчёта N: на единицу больше последнего `final-report-*.md` (первый — `final-report-1.md`).
3. Поручи ревью субагенту `sdlc-reviewer`: передай путь к папке тикета, номер N и путь к предыдущему отчёту, если он есть. Повторные ревью тоже делает субагент. Если субагенты недоступны, выполни его инструкцию сам, но в отдельном заходе, не смешивая с разработкой, и скажи об этом разработчику.
4. Прочитай `verification/final-report-N.md`.
   - `status: passed` — ревью пройдено, переходи к `sdlc-ship`.
   - `status: changes-requested` — покажи замечания разработчику. Замечания, с которыми разработчик не согласен, отметь в отчёте как «отклонено: <причина>». Для остальных заведи задачи на исправление (`sdlc-implement`), выполни их, пройди `sdlc-preflight` и повтори этот этап: получится `final-report-<N+1>.md`.
5. Если после трёх кругов ревью всё ещё есть замечания, остановись и обсуди с разработчиком, что делать дальше.
