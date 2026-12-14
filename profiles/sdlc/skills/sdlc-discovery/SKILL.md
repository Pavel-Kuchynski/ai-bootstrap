---
name: sdlc-discovery
description: SDLC stage 2. Explores the repository code, finds the places the ticket will affect, and saves the result to .sdlc/<TICKET>/discovery/code.md. Use after sdlc-issue.
---

# SDLC 2: code discovery

The steps below are for `sdlc-stage`. The [`sdlc-explorer` instructions](explorer.md) apply only to the specialist.

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/discovery/issue.md`.
- Creates: `.sdlc/<TICKET>/discovery/code.md` (via the `sdlc-explorer` subagent).
- Grows: `.sdlc/_repo/map.md`, the code map of all tickets (via the `sdlc-explorer` subagent; format and the `repomap.mjs` script: "Code map" in [artifacts.md](../sdlc/artifacts.md)).
- Modifies: `.sdlc/<TICKET>/discovery/issue.md`, the "Ambiguities" section.
- Do not change other artifacts.

1. Read `.sdlc/<TICKET>/discovery/issue.md`.
2. Make sure the working copy is on the ticket branch. Request `sdlc-explorer` with the path to `issue.md`, expected `discovery/code.md`, 3 to 5 starting paths and specific questions. Flag missing or suspect map entries and keep the exploration limited to relevant modules.
3. Check the result. Every place to change needs a `file:line` reference and a reason. Leave source inspection to `sdlc-plan`. Look for baseline test and lint results, external configuration, verified facts, docs and conventions. Check the suite map even when the hook accepts it. Each suite's `covers` should list only paths that affect its result, and each shared path must affect every suite. If cloud settings, API Gateway, permissions or CI might explain the problem and the check was code-only, ask the explorer to run safe read-only checks or record what the developer must check.
4. If the exploration surfaced new ambiguities, add them to the "Ambiguities" section in `issue.md`. Also put baseline defects there (red tests, a broken or unconfigured linter): they must be settled with the developer before the plan, not discovered at preflight.
