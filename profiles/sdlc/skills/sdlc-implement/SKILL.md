---
name: sdlc-implement
description: SDLC stage 6. Executes the subtasks from .sdlc/<TICKET>/tasks one by one, using TDD, and stops when all tasks are done. Use after sdlc-tasks or for fixes after preflight and review.
---

# SDLC 6: development

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/discovery/code.md`, `.sdlc/<TICKET>/tasks/task<N>.md`; when fixing, the report the task refers to: `.sdlc/<TICKET>/verification/preflight.md` or `.sdlc/<TICKET>/verification/final-report-N.md`.
- Creates: `.sdlc/<TICKET>/tasks/task<N>.md` for new fix tasks.
- Modifies: `.sdlc/<TICKET>/tasks/task<N>.md`, only `status`.
- Do not change other artifacts.

Tasks are executed strictly one at a time, in numeric order.

1. Take the task with the lowest number whose `status` is `todo` or `in-progress`. If all tasks are `done`, development is finished: move on to `sdlc-preflight`.
2. Check `depends_on`: all dependencies must be `done`.
3. Set the task's `status: in-progress`.
4. Make sure the working copy is on the ticket branch. Request `sdlc-implementer` with the task file, `plan.md`, and the convention files from "Docs and conventions" in `code.md` that apply to the task (see [Specialist briefs](../sdlc/SKILL.md#specialist-briefs)). Pass paths for any project skill the implementer must read. If the specialist is unavailable, report the blocker.
5. Read the task's `## Result` even if the relay reports success and the hook digest lists runs. Compare the summary, changed files, rules and test evidence with "Done when" and `git diff --stat`. For new tests require an expected Red failure and passing Green. Check the current Subset for each covering suite, configured Lint and any task-specific checks, each with command and outcome. Review skips and failures against the baseline and recorded retries. Never narrow the suite commands from `code.md` or rerun tests yourself. Inspect only relevant diff hunks if the evidence looks wrong.
6. Keep `status: in-progress` if any requirement is unmet. For a blocker, stop and report the cause and required decision. For missing, stale or inconsistent evidence or a required check that still fails, return `delegate` for `sdlc-implementer` with the task path and specific gaps to resolve in Result, then repeat step 5.
7. Only after the evidence satisfies "Done when", set `status: done` and move on to the next task.

If a task turns out to be infeasible within the plan (the plan missed something important), stop and describe the problem to the developer. Do not change the plan silently.

Fixes after preflight or review are written up as new tasks numbered after the last one (for example, `task7.md`). In "Link to the plan", name the source report. When fixes are required, group related minor remarks with the fixes for major remarks. A passing review with only minor comments goes to shipping. If the fix touches an async flow, check every exit path that holds a resource, including new early returns, before marking the task done.
