---
name: sdlc-ship
description: SDLC stage 9. Once the checks have passed, creates a commit, pushes the branch to the repository, and opens a pull request. Use after a successful review.
---

# SDLC 9: commit and pull request

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/verification/preflight.md`, `.sdlc/<TICKET>/verification/final-report-N.md` (the latest), `.sdlc/<TICKET>/discovery/issue.md`, `.sdlc/<TICKET>/discovery/code.md`, `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/tasks/task<N>.md` ("Side findings" section).
- Do not modify other artifacts.

1. Check that the latest `verification/final-report-N.md` has `status: passed` and that `preflight.md` has `status: passed`. If not, go back to the relevant stage.
2. Prepare the commit and PR texts and check them for public exposure (see [artifacts.md](../sdlc/artifacts.md), section "Public repository"). They must not contain infrastructure identifiers (resource and account IDs, internal addresses), ready-made commands that include them, secrets, or tokens. If the repository is public and the text contains any of these, rewrite it before showing it to the developer.
3. Settle the side findings first, in their own message. Show the side findings from `code.md`, the tasks, `preflight.md`, and the review reports as a list (see the "Side findings" section in [artifacts.md](../sdlc/artifacts.md)): for each one, ask whether to fix it, open an issue, or reject it. Record the decisions, then open the agreed issues (step 9). Do not mix this with the commit question.
   Then, in a separate message, show the summary (in Claude Code a hook also shows the developer a permission prompt for `git commit`, `git push` and `gh pr create` on the ticket): the list of changed files, the test results, a link to the latest review report, and the commit and PR texts, and get explicit confirmation for the commit and push. One decision per question. Keep the summary short: the details are already in the artifacts.
4. Stage only the files changed by the tasks (`git add <files>`, not `git add -A`). The confirmation in step 3 is the permission to stage: the `commit-message` skill must not stop just because you staged the files. Do not add the `.sdlc/` folder to the commit unless the developer asked for it. Check `git status`: only the intended files are staged.
5. Write the commit message with the `commit-message` skill (it follows the repository's history style). At the end of the body:
   - `Closes #<TICKET>` if the plan has no "post-deploy" criteria;
   - `Refs #<TICKET>` if it does: the issue will be closed after stage 10 (`sdlc-postdeploy`), not on merge.

   `Refs` only mentions the issue: GitHub does not show the PR in the issue's "Development" sidebar. A link added by hand in that sidebar closes the issue on merge, the same as `Closes`. So with `Refs`, say in the step 3 summary that the PR will be mentioned but not linked, and ask: keep `Refs` (mention and PR comment only), or use `Closes` and reopen the issue after merge until stage 10 passes.
6. Push the branch: `git push -u origin <branch>`.
7. Open the PR with the `pull-request` skill. In the "Why" section reference the issue with the same keyword as the commit (`Closes #<TICKET>` or `Refs #<TICKET>`); in "How to test" give the commands from `preflight.md`. If manual developer steps or "post-deploy" criteria remain, list them in the PR without infrastructure identifiers and say that the ticket will be closed after verification.
8. Return the PR link and leave a comment with it on the issue: `gh issue comment <TICKET> --body "PR: <url>"`. If post-rollout steps remain, remind the developer and suggest running `sdlc-postdeploy` once the changes are rolled out.
9. Open the issues agreed on in step 3 and in stage 4 (manual steps) if they have not been opened yet: `gh issue create`, with a link to the ticket in the text and no infrastructure identifiers. Add the links to the new issues to the ticket comment.
