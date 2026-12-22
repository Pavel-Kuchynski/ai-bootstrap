---
name: sdlc-implement
description: SDLC stage 6. Implements ticket subtasks using TDD, with optional parallel execution for independent tasks. Use after sdlc-tasks or for fixes after preflight and review.
---

# SDLC 6: development

The steps below are for `sdlc-stage`. The [`sdlc-implementer` instructions](implementer.md) apply only to the specialist.

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Read `plan.md`, `discovery/code.md`, `tasks/task<N>.md` and `ledger.jsonl` in the ticket folder. For fixes, also read the source report in `verification/preflight.md` or `verification/final-report-N.md`.
- Creates: `.sdlc/<TICKET>/tasks/task<N>.md` for new fix tasks.
- Modifies: `.sdlc/<TICKET>/tasks/task<N>.md`, only `status`.
- The parallel helper also imports worker-written Result, Side findings and ledger records after applying the worker changes.
- Do not change other artifacts.

Only `sdlc-stage` running this skill changes task status. In every implementer brief, including fixes and retries, name `sdlc-stage` as the status writer using the exact line in [Specialist briefs](../sdlc/SKILL.md#specialist-briefs).

For a fix round, match each requested fix to existing tasks by source report and finding. Reuse the same task number on restart. For new fixes, append numbered `todo` tasks using the [task template](../sdlc-tasks/SKILL.md) and record the source report and finding in "Link to the plan". Group related minor remarks with major fixes. For documentation alone write `None` under "Tests" and specify a targeted Subset check in "Done when". A passing review with only minor comments goes to shipping.

Use [parallel implementation](#parallel-implementation) when the developer requested it and the orchestrator can launch two workers concurrently. Otherwise follow the single-task procedure.

## Single-task procedure

Change status with the file editor only. Never rewrite task files with shell commands. Confirm `in-progress` on disk before launching a worker. If a hook identifies a completed task with invalid historical evidence, reopen only that task by changing just its status to `in-progress`, retain the original evidence and request a targeted repair. Report an unrecoverable TDD gap to the developer. Never backdate a run.

1. Work one task at a time. On entry and after each handoff, read the saved status. Skip `done` tasks without repeating work. Take the lowest numbered `todo` or `in-progress` task. If all are `done`, move on to `sdlc-preflight`.
2. Check `depends_on`: all dependencies must be `done`.
3. For a `todo` task, set `status: in-progress`. For an `in-progress` task with a handoff or saved work, go directly to step 5 before requesting more work.
4. Make sure the working copy is on the ticket branch. Request `sdlc-implementer` with the task file, `plan.md`, and the convention files from "Docs and conventions" in `code.md` that apply to the task (see [Specialist briefs](../sdlc/SKILL.md#specialist-briefs)). Pass paths for any project skill the implementer must read.
5. Read the task's `## Result` even if the relay reports success and the hook digest lists runs. Compare the summary, changed files, rules and test evidence with "Done when" and `git diff --stat`. Verify "Test runs" against this task's entries in `ledger.jsonl`. For new tests require an expected Red failure and passing Green. Check the current Subset for each covering suite, configured Lint and any task-specific checks, each with command and outcome. Review skips and failures against the baseline and recorded retries. Never narrow the suite commands from `code.md` or rerun tests yourself. Inspect only relevant diff hunks if the evidence looks wrong.
   - When the plan identifies affected guidance, check Result for the corrected claims against the final code and configuration. Skip this check when "Docs impact" is "None".
   - For permission-sensitive work, check outcomes for success, failure, missing resources and scope limits. A policy assertion cannot establish runtime access. Require a reason for each skipped check. If the check is required before deployment, keep the task in progress.
6. Keep `status: in-progress` if any requirement is unmet. For a blocker, stop and report the cause and required decision. For missing, stale or inconsistent evidence or a required check that still fails, return `delegate` for `sdlc-implementer` with the task path and specific gaps to resolve in Result, then repeat step 5.
7. For an async fix, check every exit path that holds a resource, including new early returns. Only after the evidence satisfies "Done when", change just the status line to `status: done` and move on to the next task.

If a task turns out to be infeasible within the plan (the plan missed something important), stop and describe the problem to the developer. Do not change the plan silently.

## Parallel implementation

1. From the ticket checkout run `node <settings>/skills/sdlc-implement/parallel.mjs prepare`. It selects up to one pair with completed dependencies and disjoint `parallel_paths`. `mode: serial` means use the single-task procedure. `mode: integrated` means resume verification of the named tasks in the ticket checkout. `mode: parallel` gives the two task numbers, absolute worktree paths and artifact paths. The worktrees contain the ticket's current file changes, including uncommitted prerequisites. Use the same command to recover the saved pair after a restart.
2. Set each canonical task to `in-progress` if it is still `todo`. Return one `delegate` with both implementer briefs. Pass each worker its worktree, its exact task number and file scope, and the usual inputs and status-writer instruction. For a resumed pair, check the saved Result and ledger in each worktree and only relaunch workers with incomplete work.
3. After both workers stop, inspect their Result, tests and file changes against the task requirements as in step 5 of the single-task procedure. Recover incomplete work or failed checks in the assigned worktree. Once both are ready, run `node <settings>/skills/sdlc-implement/parallel.mjs integrate` from the ticket checkout. The helper checks file scopes and the saved checkout baseline, applies both changes together and imports the task results and ledger records. If integration is interrupted, rerun the same command before editing either checkout. For a scope conflict or checkout change, retain the worktrees and report the specific discrepancy. The worktrees remain available for recovery.
4. Check Result and evidence again against the combined ticket checkout. If a suite fingerprint is stale, a command needs rechecking on the combined code, or evidence is missing, delegate a targeted check to one implementer at a time in the ticket checkout. Include the exact task number and require `--task <N>` for every run. Keep both tasks in progress until the combined checks have been recorded. After verifying both, update each task's status using the single-task procedure. Then run `prepare` for the next pair or move to preflight when all tasks are done.
