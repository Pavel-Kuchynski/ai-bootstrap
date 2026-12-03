---
name: sdlc-preflight
description: SDLC stage 7. Checks that all subtasks are really done and the changes are present in the code, and records the result in .sdlc/<TICKET>/verification/preflight.md. Use when all tasks have status done.
---

# SDLC 7: preflight

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/tasks/task<N>.md`.
- Modifies: `.sdlc/<TICKET>/plan.md`, only the acceptance-criteria checkboxes (through the `sdlc-verifier` subagent).
- Creates: `.sdlc/<TICKET>/verification/preflight.md` (through the `sdlc-verifier` subagent).
- Do not change other artifacts.

1. Make sure every `tasks/task<N>.md` has `status: done`. If not, go back to `sdlc-implement`. A repeat check is skipped when every fix task since the last preflight changes only docs or comments (point 8 of the `sdlc` skill).
2. Hand the check to the `sdlc-verifier` subagent: pass the path `.sdlc/<TICKET>/` and the test suites to run, picked from the "Test suites" map in `code.md` and `git diff --name-only` (briefing rules: point 7 of the `sdlc` skill). The verifier still widens the run if the diff touches a shared path. The check is done by someone who did not write the code, which lowers the chance of missing unfinished work. This also applies to repeat checks after fixes. On a repeat check, also pass the numbers of the fix tasks: the verifier runs the suites for the changed paths and the linter again, but re-checks only the criteria and "Done when" items those tasks touch and carries over the rest from the previous `preflight.md`. Do not widen the brief with checks the verifier's instructions exclude, such as mutation checks the tasks already recorded. Do not edit `preflight.md` yourself: if the status is wrong, launch the subagent again. If subagents are unavailable, follow the instructions yourself in a separate pass and tell the developer.
3. Read `verification/preflight.md`.
   - `status: passed`: move on to `sdlc-review`. The "Post-deploy" section does not affect the status: it moves on to stage 10.
   - `status: failed`: for every unmet item, create a fix task (see `sdlc-implement`), complete it, and run preflight again. On a repeat check, `preflight.md` is overwritten.
