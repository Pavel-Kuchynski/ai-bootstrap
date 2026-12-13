---
name: sdlc-ship
description: SDLC stage 9. Once the checks have passed, creates a commit, pushes the branch to the repository, and opens a pull request. Use after a successful review.
---

# SDLC 9: commit and pull request

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Reads: `.sdlc/<TICKET>/verification/preflight.md`, `.sdlc/<TICKET>/verification/final-report-N.md` (the latest), `.sdlc/<TICKET>/discovery/issue.md`, `.sdlc/<TICKET>/discovery/code.md`, `.sdlc/<TICKET>/plan.md`, `.sdlc/<TICKET>/tasks/task<N>.md` ("Side findings" section).
- Records side-finding decisions in the plan's "Process notes". Keeps the exact shipping texts and approval in `.sdlc/<TICKET>/tmp/` for recovery.

1. Confirm `status: passed` in the latest review and preflight frontmatter. Return to the relevant stage if either check is missing or failed. Read the preflight's test summary and any minor comments from the review's "Comments" section. Use `status.mjs --findings` to collect side findings.
2. Settle side findings separately. For each finding record whether to fix it here, open an issue, or reject it. Open the agreed issues that are still missing and link them to this ticket. Return an agreed fix to implementation and reverify before preparing the shipping summary.
3. Prepare the exact commit message, PR title, and PR body in `.sdlc/<TICKET>/tmp/`, following the `commit-message` and `pull-request` formatting instructions. Use `Closes #<TICKET>` if the plan has no post-deploy criteria. Otherwise use `Refs #<TICKET>` in both texts and state the steps pending after rollout. `Refs` only mentions the issue. Adding a Development sidebar link closes the issue on merge, like `Closes`. Resolve any requested change to that behavior before the shipping confirmation. Include test commands from preflight in the PR and check all texts for public exposure (see [artifacts.md](../sdlc/artifacts.md#public-repository)).
4. Show one summary with the changed files, test results, review link, any minor comments, and exact commit and PR texts. Ask once for explicit confirmation covering commit, push, and PR creation. Record the answer with the branch, base, approved file list, and approved texts. On restart, check the index, branch and PR state before continuing. Reuse that decision for remaining steps while the approved content matches. Ask again if the proposed content or destination changes. Claude Code may ask for permission for each publishing command.
5. Stage the approved files by name and verify the index contains only those changes. Run `git commit -F <approved-message-file>`, then `git push -u origin <branch>`. Open the PR with `gh pr create --base <base> --title <approved-title> --body-file <approved-body-file>`. Use the approved texts verbatim. If any step previously succeeded, continue from the first incomplete step.
6. Return the PR link and leave one comment with it and the agreed issue links on the ticket. If post-rollout steps remain, tell the developer when `sdlc-postdeploy` can run.
