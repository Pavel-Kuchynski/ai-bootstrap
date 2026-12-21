---
name: sdlc-plan
description: SDLC stage 3. Drafts a change plan from the issue and the code discovery and saves it to .sdlc/<TICKET>/plan.md. Use after sdlc-discovery.
---

# SDLC 3: change plan

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/discovery/issue.md`, `.sdlc/<TICKET>/discovery/code.md`.
- Creates: `.sdlc/<TICKET>/plan.md`.
- Do not change other artifacts.

1. Read `discovery/issue.md` and `discovery/code.md`. Re-check in the code the places the plan relies on: read those lines, not whole files the explorer already read. Do not explore the code beyond the lines `code.md` names, and do not run probes. If a fact that rule 6 needs is missing from "Verified facts", write it under "Open questions" and send the ticket back to `sdlc-discovery` for that one fact.
2. Write `.sdlc/<TICKET>/plan.md`:

   ```markdown
   ---
   ticket: <TICKET>
   status: draft
   ---

   # Plan: <title>

   ## Goal
   What changes for the user or the system, 1-3 sentences.

   ## Out of scope
   What we deliberately do not do in this ticket.

   ## Solution
   The approach and why it was chosen. Rejected options, one line each.

   ## Changes
   1. `path/file.ext` - what we change.
   2. ...

   Docs impact: for each behavior change, pair each affected claim from "Docs and conventions" (`path:line`) with the code and configuration that determine it and the expected wording. Include existing docs outside the planned diff. If none, record the search that showed it.

   ## Tests
   Which tests we add or change and what they verify.
   For permission-sensitive changes, trace success and failure paths to the operations and resource scopes they require. Separate local policy assertions from runtime checks. Put checks that require rollout in post-deploy criteria.

   ## Acceptance criteria
   - [ ] Observable outcome, scope and check, with source `discovery/issue.md:<line>`. Preserve every clause, exception and quantifier of the original requirement. Split independent clauses into separate checks. Record approved scope changes with the developer's decision under Decisions.
   - [ ] (post-deploy, checked by the developer) Conditions visible only in the real environment. If there are none, do not add this line.

   ## Risks
   - What can go wrong and how we will notice.

   ## Working constraints
   Project-specific rules every subagent must follow (a scratch environment, test-only account IDs, commands that must never run), one line each, or "none". Rules already in `artifacts.md` (such as the public repository rule) are not repeated here.

   ## Open questions
   - Questions for the developer (from the "Ambiguities" of issue.md and from the discovery).

   ## Process notes
   Deviations from the stage descriptions, dated entries. Empty for now.
   ```

3. Every requirement from `issue.md` must end up in "Acceptance criteria" or in "Out of scope". A requirement that landed nowhere is a gap in the plan.
4. Every acceptance criterion must follow from the "Changes" list: if no change makes a criterion true (a constant that must be "used" in a file no change touches), fix the criterion or the changes. The criteria must also be achievable from the baseline state. Check the "Baseline state" section in `code.md`: do not promise "the linter is green" if it did not work before the ticket. Either include such a setup in the plan as a separate task, or move it to "Out of scope" with the developer's agreement.
5. If closing the ticket requires actions outside the code (cloud setup, rollout, migration, a required check in a ruleset), record them as a separate item in "Changes" as manual developer steps and add a "post-deploy" criterion. Then the ticket will not count as done until they are done. The same applies when the goal is a visible result (layout, colour, copy, animation, timing): add a "post-deploy" criterion `looks right in a browser: <what to look at>`, because tests do not show it. After approval, the orchestrator will offer to open a separate issue for each such step.
6. **Verify assumptions with a command, not by reasoning.** Every statement in "Solution" and "Risks" about how the environment will behave (the effect of a config option, line endings, the Node version, a ruleset, how many files formatting will touch) must be confirmed by a command that `discovery/code.md` records under "Verified facts". You do not run that command here: cite the entry by its name and quote its result. If the fact is not in "Verified facts", write the statement as "assumption" and list the missing fact under "Open questions". Take the expected numbers that go into the tasks from the recorded result.
7. **Async and lifecycle risks.** If the ticket shows or changes state from asynchronous work (a network call, a timer, a WebSocket, a queue), answer in "Risks": what happens when the context the call started in is gone before it finishes (the user left, reset the form, started another operation)? Which resources does the flow open (sockets, timers, subscriptions, listeners, temp files), and is each one released on every exit path, including the early "stale" one? If nothing happens and nothing is opened, say so in one line.
8. **Rules.** Run `node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" <files named in "Changes">` and put the rule bullets that constrain the design into "Risks" or "Solution". If the script is missing, say so in "Risks" and continue: planning does not stop for it.
9. The plan goes into the discussion and possibly into the PR. Do not put infrastructure identifiers or ready-made commands with them in the main text: leave a link to `discovery/code.md`.
10. Do not start the implementation. The next step is the plan discussion (`sdlc-plan-review`).
