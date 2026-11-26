---
name: commit-message
description: Write a Conventional Commits message for the staged changes. Use when the user asks to commit, or to write or improve a commit message.
---

# Commit message

1. Run `git diff --staged`. If nothing is staged, say so and stop; do not stage files on your own.
2. Pick the type that matches the main intent: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`.
3. Add a scope when the change sits in one module, e.g. `fix(auth): ...`.
4. Subject: imperative mood, at most 72 characters, no trailing period.
5. Body (optional): why the change was made and what it affects, wrapped at 72 characters. Skip it for trivial changes.
6. Breaking changes: add `!` after the type/scope and a `BREAKING CHANGE:` footer describing the migration.

Example:

```
fix(auth): refresh token before it expires

Tokens were refreshed only after a 401, so every hour one request
failed. Refresh when less than a minute of validity is left.
```
