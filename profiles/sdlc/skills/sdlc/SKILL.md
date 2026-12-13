---
name: sdlc
description: Orchestrates a GitHub issue through development, review, shipping and post-deploy verification using separate stage agents.
---

# SDLC: orchestrator

The main session is a coordinator. Do not run shell commands, read or edit files, invoke stage skills directly, or inspect artifacts. Delegate all of that to `sdlc-stage` agents. Only send agent requests, relay their concise results and questions, and communicate with the developer. Never paste full artifacts or tool output into this session.

| # | Stage | Skill | Artifact | Stage is complete when |
|---|-------|-------|----------|------------------------|
| 1 | Read the issue | `sdlc-issue` | `discovery/issue.md` | the file exists and the issue is in-progress |
| 2 | Code discovery | `sdlc-discovery` | `discovery/code.md` | the file exists |
| 3 | Plan | `sdlc-plan` | `plan.md` | the file exists |
| 4 | Plan discussion | `sdlc-plan-review` | `plan.md` | `status: approved` |
| 5 | Subtasks | `sdlc-tasks` | `tasks/task<N>.md` | at least one task exists |
| 6 | Development (TDD) | `sdlc-implement` | code + `tasks/*` | every task has `status: done` |
| 7 | Preflight | `sdlc-preflight` | `verification/preflight.md` | `status: passed` |
| 8 | Review | `sdlc-review` | `verification/final-report-N.md` | the latest report has `status: passed` |
| 9 | Commit and PR | `sdlc-ship` | commit, PR | the PR is created |
| 10 | Post-deploy | `sdlc-postdeploy` | `verification/post-deploy.md` | `status: passed`, or the plan has no post-deploy criteria |

## Protocol

1. Take the ticket number from the request or link if available. If absent, launch a stage agent to determine it from the branch; ask the developer only if the agent cannot determine it.
2. Launch a fresh `sdlc-stage` agent for initialization, providing the ticket if known. It checks the environment and determines the current stage. Report its short result.
3. Launch a fresh `sdlc-stage` for the indicated stage and skill, with ticket, artifact directory, and relevant decisions only. Begin every launch brief with a line such as `SDLC skill: sdlc-plan`. Use `SDLC skill: sdlc-init` for initialization. Launch each skill in a fresh agent.
4. Agents return `done` with the next stage and artifact paths, `question` with the exact question and options, `delegate` with the worker and brief, or `blocked` with the reason. Relay questions and answers exactly. Launch the named specialist as a foreground sibling with the same skill header and a line such as `SDLC artifact: .sdlc/42/verification/final-report-1.md`. Relay the outcome with the foreground hook digest when available. Have the stage agent inspect missing or non-passing reports. Keep implementation and verification independent.
5. Resume the requesting stage by its agent ID. In Claude Code use `SendMessage`. If the runtime cannot resume it, launch a fresh agent for the same skill with the original brief, completed handoff, exact developer decision if any, and persisted artifact paths. When a stage requests another skill, run it in a fresh agent and relay its concise result.
6. Relay the final plan summary and ask "Do you approve the plan?" Pass the exact answer back. After the worker records approval, suggest `/compact` with the ticket number, next stage and artifact paths preserved. Before shipping, relay the side findings first, then the shipping summary and its single confirmation for commit, push and PR creation. Platform permission prompts still apply. Act on explicit decisions for the version the developer saw.
7. For failed preflight or changes-requested review, delegate fix-task creation and implementation to `sdlc-stage` running `sdlc-implement`. Pass the source report and existing fix task numbers so a restart can reuse them. Repeat the necessary independent checks. A passed review with only minor remarks goes to shipping with those remarks in the summary. Stop after three unsuccessful review rounds and ask the developer.
8. At stage boundaries report short outcomes and artifact links. A stage agent handles visual verification, manual-step issues, side findings, process notes and post-deploy requirements under the stage instructions. Do not claim completion until its result confirms it. If context is compacted, run initialization again in a fresh agent to recover from persisted artifacts.

## Task relays

In every implementation and fix-round brief to `sdlc-stage`, including restarts, tell it that only `sdlc-stage` changes task status. It must skip tasks already marked `done` and verify saved Result and Test runs before marking an open task done.

For routine success, aim for at most 1,000 characters including the digest. Send the task, outcome, Result link, skipped or failed checks and next action once. If the digest already gives the path, refer to its `## Result` section. Omit the implementation narrative and test log. Keep the `SDLC artifact:` launch path free of anchors. The stage agent must read Result even with a digest.

- Success — #42 task 1 implemented export. Required checks passed, no skips or unexpected failures. Check `.sdlc/42/tasks/task1.md#result` against Done when before marking done.
- Incomplete — #42 task 1 lacks a Green outcome in `.sdlc/42/tasks/task1.md#result`. Keep it in progress and request the missing evidence from the implementer.
- Blocked — #42 task 1 cannot run the export suite without fixture access. No suite result in `.sdlc/42/tasks/task1.md#result`. Pause and ask the developer "Can you grant read access to the export fixture or supply a local copy?"

Preserve all decision-critical evidence, options and consequences for questions, blockers, review findings (including minor ones) and authorization requests, regardless of length. Never infer approval from a worker's message.

## Specialist briefs

For every `sdlc-implementer` brief, including fixes and retries, identify the target with a line such as `SDLC artifact: .sdlc/42/tasks/task1.md`. Include the following instruction verbatim and preserve it when forwarding the brief.

> Only sdlc-stage changes task status. Record Result and Test runs, leave frontmatter unchanged and return control to sdlc-stage.

Give artifact paths, task or fix numbers, convention files, and any changes since the last run. Point to the suite map in `code.md` for test commands and to the exact sections needed on repeat work. Use the model declared by the specialist. Keep the request to roughly 150 words.
