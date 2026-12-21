---
name: sdlc-postdeploy
description: SDLC stage 10. After merge and rollout, checks the acceptance criteria that can only be verified in a real environment and records the result in .sdlc/<TICKET>/verification/post-deploy.md. Use after the PR is created, once the changes are rolled out.
---

# SDLC 10: post-deploy verification

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/discovery/issue.md`, `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/verification/preflight.md` ("Post-deploy" section).
- Creates: `.sdlc/<TICKET>/verification/post-deploy.md`.
- Modifies: `.sdlc/<TICKET>/plan.md`, only the "Process notes" section and the checkboxes of the post-deploy criteria.
- Do not modify other artifacts.

This stage is needed when a ticket counts as done only after rollout: a cloud setup, a migration, a service deployment. If the plan has no such criteria at all, write `post-deploy.md` with `status: passed` and the line "no post-deploy criteria", and finish.

1. Read the issue's current state first: `gh issue view <TICKET> --json state,stateReason,labels,closedByPullRequestsReferences`. If it is closed, find who closed it in the timeline (`gh api repos/{owner}/{repo}/issues/<TICKET>/timeline`, the `closed` event and its actor). Report what you see; do not guess what closed it.
2. List every criterion from `plan.md` and from the "Post-deploy" section of `preflight.md` that can only be checked in a real environment, along with the manual steps the developer was supposed to do (for example, configuring a route in the cloud and rolling out stage).
3. Ask the developer whether the changes are rolled out and the manual steps are done. If not, stop: the ticket stays open and `post-deploy.md` gets `status: pending`.
4. Check each criterion in the real environment. Take only safe actions: reads, requests against test data. Do not run anything that changes the live environment without the developer's explicit consent. If you cannot check it yourself (no access, credentials needed), give the developer the exact steps and ask them to send back the result.
   Compare observations with the original Issue text and approved scope changes, including earlier criteria contradicted by rollout evidence. Select the sample independently of the field under test. Report the denominator, missing, invalid and permitted exceptions separately. Trace unexpected values back to the caller. A confirmed violation means `failed` even if every service has one good example. Empty or inconclusive evidence means `pending` unless a violation is already confirmed. Only mark `passed` when every applicable check is supported.
5. Write `.sdlc/<TICKET>/verification/post-deploy.md`:

   ```markdown
   ---
   ticket: <TICKET>
   status: passed | failed | pending
   ---

   # Post-deploy verification

   ## Criteria
   - [x] <criterion> — how it was checked and what we got
   - [ ] <criterion> — what is wrong

   ## Manual steps
   - [x] <step the developer did> — confirmed

   ## Summary
   One or two lines.
   ```

6. Tick only confirmed post-deploy criteria in the plan. Recommend closure only on `passed`. Close an open issue only on the developer's explicit request. Verify state after closing.

   **Closure check, including resume.** Run `gh issue view <TICKET> --json number,state,labels | node <settings>/skills/sdlc/status.mjs <TICKET> --closure`. Never repeat a successful close. Only on `check-removal-permission` with authorized cleanup run `gh issue edit <TICKET> --remove-label in-progress` and verify the result. Preserve pre-existing labels and explicit instructions to keep them. On `unknown`, a failed lookup, uncertain write or missing permission, report the pending action. Recheck before any retry.
   If the developer decides to close the ticket without some criterion or manual step, do not mark that item as done in the report. Record the decision in "Summary" and make sure the item has a separate issue (open one if it does not). A closed ticket with an unfinished item and no issue is a lost loose end.
7. `status: failed`: open fix tasks (`sdlc-implement`) and go through stages 7-9 again. The new commit and PR also use `Refs`.
