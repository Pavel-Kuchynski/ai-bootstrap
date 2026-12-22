---
name: sdlc-tasks
description: SDLC stage 5. Splits the approved plan into ordered subtasks with dependencies in .sdlc/<TICKET>/tasks/task<N>.md. Use after the plan is approved.
---

# SDLC 5: splitting into subtasks

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/discovery/code.md`.
- Creates: `.sdlc/<TICKET>/tasks/task<N>.md`.
- Records task-splitting exceptions in the plan's "Process notes".

1. Make sure `plan.md` has `status: approved`. If not, go back to `sdlc-plan-review`. Do not turn the developer's manual steps from the plan (cloud setup, rollout) into tasks: they go into the "Post-deploy" section of stage 10.
2. Split the plan into tasks:
   - one task is one complete change after which the tests pass;
   - aim for at most 5 files and about 30–40 agent turns per task. If either estimate exceeds that range, split the task into independently verifiable changes. If the work has no safe split, explain why in the plan's "Process notes". Keep related documentation with the code change;
   - the order of tasks is the order of execution: first whatever the others depend on;
   - cover every change, every actionable "Docs impact" item and every acceptance criterion from the plan. Skip "None".
   - keep affected guidance with its code change. In "Done when", check only the affected claims against the final code and configuration. Do not add a routine documentation sweep or track test counts.
   - for permission-sensitive work, derive "Tests" from success and failure paths, including missing resources. For each path name the operation, resource scope and expected outcome. Include an out-of-scope case that must be denied. In "Done when", distinguish policy assertions from checks that require runtime access.
   - each task's "Done when" agrees with the plan criteria it names in "Link to the plan": read them side by side. If they disagree, settle it with the developer before the task starts;
   - changes to the same files that follow one another are one task unless they must be separate commits: each run re-reads the same files and the plan;
   - for a task without new tests, write `None` under "Tests" and put the targeted verification in "Done when". A documentation-only edit needs a text, link or build check recorded as Subset and any suite that consumes the document. Omit Red and Green.
   - do not split small sequential changes: each task means a separate subagent run and a separate check. For a configuration ticket or an edit to a few files without new logic, 1-2 tasks are usually enough. Make something a separate task when it should go into a separate commit or is verified separately (for example, mass formatting apart from logic changes);
   - a fix task for an async or lifecycle problem lists the resources the flow opens (sockets, timers, subscriptions, listeners) in "Done when" and requires each exit path, including early returns, to release them, with a test per path (normal, failed, stale);
   - if a task checks that a check fails (a negative test of CI, a linter, a hook), spell out a way that does not edit tracked files: a temporary file outside the index, or a separate branch that is not merged;
   - a task whose tests can pass at once, because the files or code they check already exist when the task starts (files moved or exported beforehand), says in "Tests" how Red is shown: a broken scratch copy under `.sdlc/<TICKET>/tmp/`, one failing run per test;
   - do not put test commands into a task: "Done when" refers to the suites of the "Test suites" map in `discovery/code.md`.
3. Write each task to `.sdlc/<TICKET>/tasks/task<N>.md`, numbered from 1:

   ```markdown
   ---
   ticket: <TICKET>
   task: <N>
   status: todo
   depends_on: [<task numbers>]
   ---

   # Task <N>: <title>

   ## What to do
   Specifically, with links to files.

   ## Tests (written first)
   List new tests that must fail before the change and pass after it, or write `None`.

   ## Done when
   - [ ] Verifiable conditions.
   - [ ] Every suite of the "Test suites" map that covers a changed file has a passing `Subset` run after the last edit (every suite for a shared path), recorded in "Test runs".

   ## Link to the plan
   Which items of "Changes" and "Acceptance criteria" it covers.

   ## Result
   Filled in during execution: what was done, evidence for "Done when", skipped checks and reasons, changed files, "Test runs" (Red, Green, Subset, Lint, each with command and outcome).

   ## Side findings
   Filled in during execution: what was noticed outside the scope of the task, or "none".
   ```

4. Show the developer the list of tasks, one line per task.

When the developer requested parallel implementation, use `depends_on` for every task that supplies code, tests, configuration or an interface this task needs. For each task that can run independently of another ready task, add `parallel_paths: ["src/export.js", "test/export.test.js"]` to its frontmatter. List the exact paths of all files it may create, modify or delete, including documentation and old and new paths for a rename. Leave the field out if the paths are unknown or the task's tools or tests need a shared mutable resource that cannot be isolated. Keep dependent or overlapping changes in order. Include eligible pairs when showing the task list.
