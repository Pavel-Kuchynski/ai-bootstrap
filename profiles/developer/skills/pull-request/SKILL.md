---
name: pull-request
description: Prepare a pull request title and description from the branch diff, and open it with gh when asked. Use when the user wants to open, create or describe a PR.
---

# Pull request

1. Find the base branch (usually `main`) and read the changes: `git log --oneline <base>..HEAD` and `git diff <base>...HEAD`.
2. Check that the branch is ready: no unrelated changes, no debug leftovers, tests pass. Report problems instead of hiding them in the description. In a public repository, make sure the title and description contain no infrastructure identifiers (resource or account IDs, internal hostnames), commands with them, or secrets.
3. Title: same format as a commit subject (see the `commit-message` skill, which follows the repository's existing style), at most 72 characters.
4. Description:

   ```markdown
   ## What
   What changes, in a few bullet points.

   ## Why
   The problem or ticket this solves.

   ## How to test
   Commands or steps a reviewer can run.

   ## Notes
   Breaking changes, migrations, follow-ups, risky areas (omit if none).
   ```

5. Write for the reviewer: point to the files that matter most and explain decisions that are not obvious from the code. Do not list every file.
6. Open the PR only when the user asked for it: push the branch, then `gh pr create --base <base> --title ... --body-file ...`. Return the PR URL.
