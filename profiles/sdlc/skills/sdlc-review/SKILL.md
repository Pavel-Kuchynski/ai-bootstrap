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
3. Hand the review to the `sdlc-reviewer` subagent: pass the path to the ticket folder, the number N, and the path to the previous report if there is one (briefing rules: point 7 of the `sdlc` skill). Repeat reviews are also done by the subagent. On a repeat review, also pass the numbers of the fix tasks: the reviewer checks the previous comments and reviews only the changes those tasks made. If subagents are unavailable, follow its instructions yourself, but in a separate pass, not mixed with development, and tell the developer.
4. Read `verification/final-report-N.md`.
   - `status: passed`: the review is passed, move on to `sdlc-ship`.
   - `status: changes-requested`: show the remarks to the developer. Mark remarks the developer disagrees with in the report as "rejected: <reason>". For the rest, create fix tasks (`sdlc-implement`, grouping minor remarks as it says), complete them, go through `sdlc-preflight` (skipped when every fix task changes only docs or comments), and repeat this stage: the result is `final-report-<N+1>.md`.
5. If remarks remain after three review rounds, stop and discuss with the developer what to do next.
