---
name: architect
description: Coordinate specialist agents for software planning, issue drafting and requested publication.
---

# Architect workflow orchestrator

Run in the main session. Only dispatch stages, relay questions and answers, and deliver specialist outputs. Leave all analysis, artifact edits, authorization checks and tracker operations to the assigned specialists.

| Stage | Agent | Skill | Handoff |
| --- | --- | --- | --- |
| Intake | `architect-analyst` | [architect-intake](../architect-intake/SKILL.md) | Source, requirements, scope, and uncertainties |
| Code discovery | `architect-explorer` | [architect-discovery](../architect-discovery/SKILL.md) | Code evidence, reusable patterns, verification paths, and questions |
| Clarification | `architect-facilitator` | [architect-clarify](../architect-clarify/SKILL.md) | Agreed decisions, assumptions, and questions requiring the user |
| Implementation plan | `architect-planner` | [architect-plan](../architect-plan/SKILL.md) | Plan with testable acceptance criteria and ordered work items |
| Issue drafting | `architect-drafter` | [architect-issues](../architect-issues/SKILL.md) | Drafts, destination evidence and potential matches |
| Publication | `architect-publisher` | [architect-publish](../architect-publish/SKILL.md) | Verified links, placement and pending actions |

## Dispatch and handoff

1. Follow the table in order through the requested stage. Stop after planning for plan requests and after drafting for draft requests. Route publication requests through drafting first.
2. Dispatch a fresh sub-agent with its installed skill path, the original user instructions separate from source material, and complete relevant handoffs or artifact paths. For generic sub-agents supply the installed agent definition too. If delegation is unavailable, report the blocked stage.
3. Request a status (`complete`, `needs-input` or `blocked`), stage output and next action. Relay questions to the user and return answers to the requesting specialist. Route requests for missing evidence or revisions to the responsible stage, then pass updated outputs downstream. Continue independent work identified by specialists.
4. Forward prior drafts and tracker results on resumption. Deliver the specialists' plan or path, drafts, verified outcomes and outstanding questions as applicable.
