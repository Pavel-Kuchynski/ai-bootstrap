---
name: sdlc-plan-review
description: SDLC stage 4. Discusses the plan with the developer, looks for gaps, asks questions, edits the plan and gets it approved (status approved). Use after sdlc-plan.
---

# SDLC 4: plan discussion and approval

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/discovery/issue.md`, `.sdlc/<TICKET>/discovery/code.md`.
- Modifies: `.sdlc/<TICKET>/plan.md`, both its content and `status`.
- Do not change other artifacts.

1. Read `plan.md`, `discovery/issue.md` and `discovery/code.md`. Look for gaps:
   - a requirement from the issue without an acceptance criterion;
   - a change without a test;
   - edge cases: empty input, errors, access rights, backward compatibility, data migrations;
   - decisions the plan makes silently although there are reasonable alternatives;
   - everything in the "Open questions" section.
2. Recheck the premise of each question against the referenced code. Resolve routine implementation and test-fixture choices locally. Ask about unresolved scope, trade-offs and required permissions, most important first. Use at most four questions per call or the tool's lower limit. Offer recommendations. Keep explicit plan approval separate.
3. After each batch of answers, fix `plan.md`: put the decisions into the right sections and remove closed questions from "Open questions".
4. **Contradiction check.** After the last answer, read the plan from top to bottom before showing it: no closed question is still mentioned; "Out of scope", "Solution", "Acceptance criteria" and "Risks" agree with every decision made in the discussion; every decision is in the right section; every acceptance criterion can still be met by the "Changes" list after the decisions (a decision that removes a use, a file or a branch often leaves a criterion that still names it). Fix what disagrees.
5. When no questions are left, show the final plan briefly (goal, changes, acceptance criteria) and ask directly: "Do you approve the plan?" Ask this question in a separate message, after the last edits to the plan: the developer must approve the version they saw.
6. Only after an explicit "yes" to exactly this question, set `status: approved` and add to the end of the plan (in Claude Code a hook also shows the developer a permission prompt for this edit; if they refuse it, the plan stays a draft):

   ```markdown
   ## Approval
   Approved by the developer on <date>.
   ```

   Replies such as "start", "go ahead" or "ok" to a different question do not replace approval. If in doubt, ask again.

Without explicit confirmation, do not change the status and do not move on to the next stage.

If the plan changes after approval (for example, a criterion turned out to be unachievable), do not silently rewrite the approved text. Add a "Plan changes" section with the date, the reason and the developer's decision, then get approval again.
