---
name: python-workflow
description: Implement, review or fix Python changes in the current session, with focused tests and an evidence-based review.
---

# Python changes

Use the requested mode. During an active SDLC stage, keep that stage's ownership, review and test recording instructions. Use the relevant checks below within that scope.

## Establish scope

- Start with the requested files, module or diff. Include affected callers, tests and configuration in the analysis.
- For a branch review, determine the base branch from the pull request or repository configuration. Inspect committed changes from the merge base with `git diff <base>...HEAD`. Separately inspect staged changes with `git diff --cached`, unstaged changes with `git diff` and relevant untracked files listed by `git ls-files --others --exclude-standard`. Distinguish branch findings from local changes in the report.
- Read local instructions, project metadata, CI, neighboring code and tests. Identify supported Python versions, typing and formatting conventions, dependencies, exception mappings and runner for each package. Respect applicable file-specific rules when present.
- Identify expected behavior and compatibility constraints. State reversible assumptions. Resolve missing evidence before changing a public contract, persistent data or an external interaction.

## Choose one mode

**Review** is read-only. Inspect the code using the checklist below. Return numbered findings ordered by severity (critical, major, minor). Give `file:line`, a triggering scenario, impact and a concrete fix. Combine duplicates, separate uncertainty from proven defects and say when no actionable issue was found. Stop after reporting.

**Review and fix** starts with the same findings. Establish a [test baseline](../test-execution/SKILL.md) before edits. Apply only the requested findings, preserve unrelated changes and leave ambiguous decisions open. Recheck each affected path. Report the outcome by finding number, including skipped items and reasons.

**Implement** the smallest change that meets the request. Keep external I/O at clear boundaries. Match the project's supported syntax, type public interfaces and document changed public behavior and configuration. Add tests for changed outcomes. Run focused tests and the affected suite, then self-review the diff.

## Both editing modes

Before fixing a bug, add or reuse a [regression test](../write-tests/SKILL.md) and confirm it fails for the expected reason. Rerun it after the fix, then run the affected suite.

Limit correction and retest cycles to two rounds. Report remaining failures, unverified assumptions and unresolved major issues explicitly. Include files changed and actual test results.

## Review checklist

- Trace inputs through validation, authorization and side effects. Check missing values, boundary cases and accidental changes to return types or exception behavior.
- Look for mutable default arguments, shared state across requests, leaked files or connections, blocking work in async code, missing awaits and lost tasks on cancellation.
- Check exception specificity and chaining, timeouts, bounded retries and whether repeating a write is safe. Keep credentials and sensitive inputs out of diagnostics.
- Test the observable contract including meaningful failure paths. Check that fixtures reset shared state and mocks replace the dependency where it is used.
- Compare docs and examples with changed public behavior. Prioritize concrete defects over preferences about style or abstractions.
