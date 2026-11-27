---
name: commit-message
description: Write a commit message for the staged changes, in the style the repository already uses (Conventional Commits by default). Use when the user asks to commit, or to write or improve a commit message.
---

# Commit message

1. Run `git diff --staged`. If nothing is staged, say so and stop; do not stage files on your own. The exception is a workflow or the user explicitly telling you which files to stage (for example the `sdlc-ship` skill): then stage exactly those files and nothing else.
2. Look at `git log --oneline -20` to find the style the repository uses. Follow it: if recent commits are plain sentences, write a plain sentence; if they use Conventional Commits, use the format below. With no clear history, use Conventional Commits.
3. Conventional Commits: pick the type that matches the main intent: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`. Add a scope when the change sits in one module, e.g. `fix(auth): ...`.
4. Subject: imperative mood, at most 72 characters, no trailing period.
5. Body (optional): why the change was made and what it affects, wrapped at 72 characters. Skip it for trivial changes.
6. Breaking changes: add `!` after the type/scope and a `BREAKING CHANGE:` footer describing the migration.
7. Public repositories: do not put infrastructure identifiers (resource or account IDs, internal hostnames), ready-made commands containing them, or secrets into the message.

Example:

```
fix(auth): refresh token before it expires

Tokens were refreshed only after a 401, so every hour one request
failed. Refresh when less than a minute of validity is left.
```
