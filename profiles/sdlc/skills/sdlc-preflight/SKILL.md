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

1. Make sure every `tasks/task<N>.md` has `status: done`. Return to `sdlc-implement` for unfinished tasks. Skip a repeat preflight only when every fix since the last passed preflight changed solely docs, comments or task bookkeeping.
2. Request `sdlc-verifier` with the ticket folder and expected `verification/preflight.md` (see [Specialist briefs](../sdlc/SKILL.md#specialist-briefs)). The verifier checks recorded runs independently of the implementer. For a repeat check, name the fix task numbers and point to their task files, the plan's "Acceptance criteria", and the prior preflight's frontmatter and "Post-deploy" section. The verifier rechecks affected criteria and carries over the rest. Pass `--base <ref>` if the ticket uses a different base. Claude Code provides the fact sheet on launch and gates unfinished tasks, missing evidence and stale suites. If the result is wrong, relaunch its owner. If the specialist is unavailable, report the blocker.
3. Use the artifact digest for `verification/preflight.md`. If the hook is unavailable, read the frontmatter first. Inspect the artifact for a missing or failed status.
   - `status: passed`: move on to `sdlc-review`. The "Post-deploy" section does not affect the status: it moves on to stage 10.
   - `status: failed` requires a fix round. Delegate to `sdlc-stage` running `sdlc-implement` and state in the brief that only `sdlc-stage` changes task status after verifying Result and Test runs. Pass the report, all unmet items (including missing or failed runs) and any existing fix task numbers. Repeat preflight after completion, overwriting `preflight.md`.
