---
name: sdlc-review
description: SDLC stage 8. A separate code review of the ticket's changes with reports in .sdlc/<TICKET>/verification/final-report-N.md and a re-check after fixes. Use after a successful preflight.
---

# SDLC 8: review

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/verification/preflight.md`, `.sdlc/<TICKET>/verification/final-report-<N-1>.md`.
- Creates: `.sdlc/<TICKET>/verification/final-report-N.md` (through the `sdlc-reviewer` subagent).
- Modifies: `.sdlc/<TICKET>/verification/final-report-N.md`, only the "rejected" marks.
- Do not change other artifacts.

1. Make sure `verification/preflight.md` has `status: passed`.
2. Determine the report number N: one more than the latest `final-report-*.md` (the first is `final-report-1.md`).
3. Request `sdlc-reviewer` with the ticket folder, expected `verification/final-report-N.md`, and previous report path if present (see [Specialist briefs](../sdlc/SKILL.md#specialist-briefs)). On a repeat review also pass the fix task numbers. The reviewer checks previous comments and changes from those tasks. If the specialist is unavailable, report the blocker.
4. Use the artifact digest for the expected report. If the hook is unavailable, read the report frontmatter first. Inspect the artifact when the status is missing or non-passing.
   - `status: passed`: return `done` to the main session for `sdlc-ship`. If the digest reports minor comments, carry them over from the "Comments" section for the ship summary.
   - For `status: changes-requested`, show the remarks to the developer. Mark remarks the developer disagrees with in the report as "rejected: <reason>". Delegate the remaining fixes to `sdlc-stage` running `sdlc-implement` and state in the brief that only `sdlc-stage` changes task status after verifying Result and Test runs. Pass the report, accepted remarks and any existing fix task numbers. After completion, run `sdlc-preflight` (skipped when every fix task changes only docs or comments) and repeat review in `final-report-<N+1>.md`.
5. If remarks remain after three review rounds, stop and discuss with the developer what to do next.
