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

1. Make sure every `tasks/task<N>.md` has `status: done`. If not, go back to `sdlc-implement`. A repeat check is skipped when every fix task since the last preflight changes only docs, comments or task artifacts (bookkeeping such as a "Rules applied" or "Test runs" record), not code, config or workflows (point 8 of the `sdlc` skill).
2. Hand the check to the `sdlc-verifier` subagent: pass the path `.sdlc/<TICKET>/` (briefing rules: point 7 of the `sdlc` skill). The verifier does not run the tests: it checks the test runs the tasks recorded. The check is done by someone who did not write the code, which lowers the chance of missing unfinished work. This also applies to repeat checks after fixes. On a repeat check, also pass the numbers of the fix tasks and the exact files to read: the fix task files, the plan's "Acceptance criteria" section, and the "Status" and "Post-deploy" parts of the previous `preflight.md` (not `code.md`, `issue.md` or the other tasks). The verifier checks the test runs of those tasks, re-checks only the criteria and "Done when" items those tasks touch and carries over the rest. Do not widen the brief with checks the verifier's instructions do not include (a `noqa` list, a static test count, mutation checks the tasks already recorded): a check every run needs goes into "Working constraints" of `plan.md` or into the agent file. The verifier starts from the fact sheet `facts.mjs` next to this file (`node <settings>/skills/sdlc-preflight/facts.mjs <TICKET>`); pass `--base <ref>` in the brief only when the base is not `main`. In Claude Code a hook refuses to launch the verifier while a task is not `done`, records no test run, or a suite that covers a changed file has no run on the current content (finish the task or record the run first; `facts.mjs` shows the "Suite coverage"), and gives the verifier the fact sheet when it starts. Do not edit `preflight.md` yourself: if the status is wrong, launch the subagent again. If subagents are unavailable, follow the instructions yourself in a separate pass and tell the developer.
3. Read `verification/preflight.md`.
   - `status: passed`: move on to `sdlc-review`. The "Post-deploy" section does not affect the status: it moves on to stage 10.
   - `status: failed`: for every unmet item (a missing or failed test run included), create a fix task (see `sdlc-implement`), complete it, and run preflight again. On a repeat check, `preflight.md` is overwritten.
