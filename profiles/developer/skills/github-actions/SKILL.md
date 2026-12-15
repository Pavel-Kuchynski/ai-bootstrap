---
name: github-actions
description: Diagnose failed or missing GitHub Actions runs, review workflow changes, or create and fix workflows in .github/workflows/.
---

# GitHub Actions

A diagnosis or review alone is read-only. When asked to implement or fix something, limit edits to the requested workflow files. Report any needed changes to scripts, repository settings or cloud resources separately. Editing YAML does not authorize a dispatch, rerun, deployment, cloud mutation, commit or push.

## Establish what happened

- For a failed run, identify the event, ref, commit, run attempt, failing job and any matrix values. Inspect the workflow revision used by that run and what it checked out. Trace the first relevant error in the logs through prerequisite steps and jobs. Distinguish a failing test from a workflow defect. Redact sensitive output and flag missing evidence.
- For a missing check, determine whether a run was created. Check which workflow revision the event uses, including any default branch requirement. Compare the event, target branch and changed paths with the trigger filters. If the run exists, inspect job conditions, `needs` results, approvals and cancellation.
- For a branch review, compare from the merge base with the actual base branch (`git diff <base>...HEAD`). Keep local changes distinct. For working tree changes, inspect staged and unstaged diffs and read untracked workflows explicitly.

## Review or change the workflow

- Compare the closest existing job. Follow reusable workflows, local actions and scripts through inputs, secrets, outputs and artifacts. Check runner, shell, working directory, tool versions, action pinning, install commands and cache keys against repository conventions and lockfiles.
- Trace an intended run, an intended skip and a failed prerequisite. Branch or path filters can leave required checks pending. A conditionally skipped job counts as successful. Preserve required check names and ensure a required downstream job evaluates and rejects failed prerequisites. Check `merge_group` when a merge queue requires the check.
- Check effective `GITHUB_TOKEN` permissions at each job. An explicit permissions list sets omitted scopes to `none`. A reusable workflow cannot elevate the caller's token. Limit write access and OIDC (`id-token: write`) to trusted jobs that need them.
- Never check out untrusted code or execute untrusted artifacts in privileged jobs. Pay particular attention to `pull_request_target` and `workflow_run`. Pass untrusted event fields through step `env` and quote the shell variable (e.g. `"$TITLE"` in Bash). Quoting an expression interpolated directly into `run` still allows script injection.
- Check the repository's release process. Preserve test gates and environment approvals. Check whether concurrency groups and cancellation could interrupt deployments.

## Verify

Review the diff and read each resulting workflow in full, including new files. Inspect repository check commands before running safe local checks. If available, run `actionlint` on the affected workflow paths. A YAML parse alone cannot validate expressions, contexts or job dependencies.

Lead with the cause or list findings by severity. For each finding, cite `file:line` or a redacted log excerpt and explain the triggering case, impact and fix. Say when no actionable issue was found. Summarize affected triggers and jobs, justify permission changes and report checks run and remaining setup or verification. Give variable and secret names only.
