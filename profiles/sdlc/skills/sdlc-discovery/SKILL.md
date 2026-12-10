---
name: sdlc-discovery
description: SDLC stage 2. Explores the repository code, finds the places the ticket will affect, and saves the result to .sdlc/<TICKET>/discovery/code.md. Use after sdlc-issue.
---

# SDLC 2: code discovery

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/discovery/issue.md`.
- Creates: `.sdlc/<TICKET>/discovery/code.md` (via the `sdlc-explorer` subagent).
- Grows: `.sdlc/_repo/map.md`, the code map of all tickets (via the `sdlc-explorer` subagent; format and the `repomap.mjs` script: "Code map" in [artifacts.md](../sdlc/artifacts.md)).
- Modifies: `.sdlc/<TICKET>/discovery/issue.md`, the "Ambiguities" section.
- Do not change other artifacts.

1. Read `.sdlc/<TICKET>/discovery/issue.md`.
2. Make sure the working copy is on the ticket branch, otherwise the subagent will explore the wrong code. Delegate the exploration to the `sdlc-explorer` subagent: give it the path to `issue.md` and the path where to write the result. If subagents are unavailable, follow its instructions yourself.
3. Check the result: every place to change must have a `file:line` reference and a reason. Do not open the places yourself: `sdlc-plan` re-reads the ones the plan relies on. `code.md` must contain the sections "Baseline state" (the result of running tests and the linter before any changes), "External configuration" and "Docs and conventions". In Claude Code a hook has already sent the explorer back (up to twice) for a missing section, a place without `path:line`, an unreadable "Test suites" map or more than 5 side findings; read the map once for what the hook cannot judge: does a suite's `covers` name only paths that change its result, and is a "shared path" really shared by every suite? The explorer starts from the code map, so a repeat ticket in known code costs few reads; if the map is missing or an area looks wrong, say so in the brief instead of widening the survey. Give the explorer 3 to 5 starting paths and specific questions in the brief, and say not to survey unrelated modules. If the cause of the problem may lie outside the code (cloud settings, API Gateway, permissions, CI) and the check was code-only, go back to the subagent: have it run safe read-only checks or record what the developer must check.
4. If the exploration surfaced new ambiguities, add them to the "Ambiguities" section in `issue.md`. Also put baseline defects there (red tests, a broken or unconfigured linter): they must be settled with the developer before the plan, not discovered at preflight.
