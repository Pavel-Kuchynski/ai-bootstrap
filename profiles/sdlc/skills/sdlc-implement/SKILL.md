---
name: sdlc-implement
description: SDLC stage 6. Executes the subtasks from .sdlc/<TICKET>/tasks one by one, using TDD, and stops when all tasks are done. Use after sdlc-tasks or for fixes after preflight and review.
---

# SDLC 6: development

The steps below are for `sdlc-stage`. The [`sdlc-implementer` instructions](implementer.md) apply only to the specialist.

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Read `plan.md`, `discovery/code.md`, `tasks/task<N>.md` and `ledger.jsonl` in the ticket folder. For fixes, also read the source report in `verification/preflight.md` or `verification/final-report-N.md`.
- Creates: `.sdlc/<TICKET>/tasks/task<N>.md` for new fix tasks.
- Modifies: `.sdlc/<TICKET>/tasks/task<N>.md`, only `status`.
- Do not change other artifacts.

Only `sdlc-stage` running this skill changes task status. In every implementer brief, including fixes and retries, name `sdlc-stage` as the status writer using the exact line in [Specialist briefs](../sdlc/SKILL.md#specialist-briefs).

For a fix round, match each requested fix to existing tasks by source report and finding. Reuse the same task number on restart. For new fixes, append numbered `todo` tasks after the last task and record the source report and finding in "Link to the plan". Group related minor remarks with major fixes. A passing review with only minor comments goes to shipping.

1. Work one task at a time. On entry and after each handoff, read the saved status. Skip `done` tasks without repeating work. Take the lowest numbered `todo` or `in-progress` task. If all are `done`, move on to `sdlc-preflight`.
2. Check `depends_on`: all dependencies must be `done`.
3. For a `todo` task, set `status: in-progress`. For an `in-progress` task with a handoff or saved work, go directly to step 5 before requesting more work.
4. Make sure the working copy is on the ticket branch. Request `sdlc-implementer` with the task file, `plan.md`, and the convention files from "Docs and conventions" in `code.md` that apply to the task (see [Specialist briefs](../sdlc/SKILL.md#specialist-briefs)). Pass paths for any project skill the implementer must read.
5. Read the task's `## Result` even if the relay reports success and the hook digest lists runs. Compare the summary, changed files, rules and test evidence with "Done when" and `git diff --stat`. Verify "Test runs" against this task's entries in `ledger.jsonl`. For new tests require an expected Red failure and passing Green. Check the current Subset for each covering suite, configured Lint and any task-specific checks, each with command and outcome. Review skips and failures against the baseline and recorded retries. Never narrow the suite commands from `code.md` or rerun tests yourself. Inspect only relevant diff hunks if the evidence looks wrong.
   - For behavior changes, check Result for each affected claim compared with the final code and configuration, or the search that found none.
   - For permission-sensitive work, check outcomes for success, failure, missing resources and scope limits. A policy assertion cannot establish runtime access. Require a reason for each skipped check. If the check is required before deployment, keep the task in progress.
6. Keep `status: in-progress` if any requirement is unmet. For a blocker, stop and report the cause and required decision. For missing, stale or inconsistent evidence or a required check that still fails, return `delegate` for `sdlc-implementer` with the task path and specific gaps to resolve in Result, then repeat step 5.
7. For an async fix, check every exit path that holds a resource, including new early returns. Only after the evidence satisfies "Done when", change just the status line to `status: done` and move on to the next task.

If a task turns out to be infeasible within the plan (the plan missed something important), stop and describe the problem to the developer. Do not change the plan silently.
