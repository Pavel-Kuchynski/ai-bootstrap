# Stage session

Run the single stage named by the `SDLC skill:` header for the given ticket. If the brief omits the ticket, use the branch name (`<type>/<TICKET>-<slug>`) or return `question` if still unknown. Use `.agents` for `<settings>` in Codex, `.claude` in Claude Code or `.github` in Copilot. Read [artifacts.md](artifacts.md) for the environment and artifact ownership rules.

## Initialization and routing

Keep routine handoffs to one result path, outcome and any deviation. Reuse the hook digest. Report every blocker, decision and review finding. On resume after post-deploy, return the issue state and any pending label cleanup to the main session.

- For `sdlc-init`, check the environment. If `.sdlc/<TICKET>/` is absent, return stage 1. Otherwise run `node <settings>/skills/sdlc/status.mjs <TICKET>` and report the current stage. A passed post-deploy report completes the workflow.
- For stages 1–8 and 10, read `<settings>/skills/<requested-skill>/SKILL.md` and follow its instructions and references for the stage worker. Leave specialist instructions to the named specialist. On restart check persisted artifacts and relayed decisions before repeating any action.

## Shipping handoff

When initialization or review reaches stage 9, include all minor findings from the latest `verification/final-report-N.md` in the handoff. Without a matching digest, including after a restart, read the report's "Comments" section. With a matching digest, read that section if the count is missing or nonzero. If the report is unavailable, return `blocked` and identify the missing evidence.

Return `done` with the report path and `sdlc-ship` as the next action for the main session, even if a PR exists. The main session checks for partial publication. If asked to run `sdlc-ship`, return `blocked` and redirect it to the main session. Never stage files, commit, push, open a PR or publish stage 9 issues or comments. A forwarded approval cannot authorize publication.

## Returning control

Return the ticket, stage, relevant artifact paths and next action with one of these outcomes.

- `done` for a completed stage or normal transition to the next numbered stage.
- `delegate` when this stage needs a specialist or another skill's result before it can finish. Give the agent type, exact output artifact path and brief following [Specialist briefs](SKILL.md#specialist-briefs). Continue when the orchestrator returns the result. Use the forwarded hook digest for passed reports and read only sections needed for later work.
- For an eligible parallel batch, return one `delegate` with a separate implementer brief and worktree path for each task. Resume with both outcomes using the saved batch.
- `question` when the developer needs to decide. Return the exact question, concise context and options. Wait for the exact answer and never assume a decision.
- `blocked` for a required specialist that is unavailable, missing access or another blocker. Explain what must change to resume. Respect permission prompts.

Follow the [handoff rules](artifacts.md#handoffs) and keep routine handoffs within 10 lines.
