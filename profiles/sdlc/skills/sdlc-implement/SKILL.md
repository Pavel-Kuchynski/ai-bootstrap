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
5. Check the result against "Done when": read the "Test runs" in the task's "Result" (a `Red`, a `Green`, a `Subset` per covering suite, a `Lint`, each with command and outcome) and look at `git diff --stat`. Do not run the tests again; if a run is missing or failed, return the task. In Claude Code a hook has already sent the subagent back (up to twice) while the "Result" was empty, lacked a run, a suite that covers a changed file had no run on the current content, or its "Rules applied" differed from `rules.mjs --names`, so judge whether the runs fit the task rather than whether they exist. Never narrow the test commands in a brief or a fix task: the implementer takes them from the suites map in `code.md`. For a small task that is enough; read the full diff only when the stat or the results look wrong (the reviewer reads it anyway), and read only the part of a file you need, not whole files the subagent already read. If anything is not met, return the task to the subagent with specific remarks.
6. Set `status: done` and move on to the next task.

If a task turns out to be infeasible within the plan (the plan missed something important), stop and describe the problem to the developer. Do not change the plan silently.

Fixes after preflight or review are written up as new tasks numbered after the last one (for example, `task7.md`). In "Link to the plan", name the source report. When fixes are required, group related minor remarks with the fixes for major remarks. A passing review with only minor comments goes to shipping. If the fix touches an async flow, check every exit path that holds a resource, including new early returns, before marking the task done.
