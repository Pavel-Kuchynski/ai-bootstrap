---
name: test-execution
description: Discover and run the relevant project tests, interpret failures and report what was actually verified.
---

# Run and interpret tests

1. Identify the requested scope and the packages affected by the change, including consumers of shared code. Read repository instructions, nearby tests, package scripts, runner configuration and CI. Use the project's environment and working directory. A monorepo can use different runners in different packages.
2. Use the documented command for each suite. Check what the script runs before executing it. Keep unit runs isolated from live services. Report missing tools, credentials or fixtures and skip affected checks if necessary. Do not add dependencies just to collect coverage.
3. For a regression, run the failing case first. After a fix, repeat that case and then the affected suite. For an active SDLC task, follow its scope and test recorder so every run is captured. Respect a read-only review request.
4. Check the exit status, discovered tests, failures, errors and skips. **Zero tests collected is inconclusive**, even with exit code zero. Check filters, directory, discovery patterns and runner before retrying. Flag an all-skipped run or missing coverage separately.
5. For failures, distinguish collection or setup problems from failed assertions and runtime errors. Trace the first relevant failure to code and compare with any baseline. If a retry passes without changes, report both outcomes. Keep tests that correctly expose a regression.
6. Report the command and directory, actual counts when available, failing test IDs and likely causes with evidence, skipped checks and remaining gaps. Avoid claiming that unrun suites passed.

## Selecting a command

- Node.js and TypeScript projects may use package scripts, a workspace command or the built-in runner. Follow the lockfile and CI. Check how the specific script forwards filters before narrowing a run.
- For pytest, `python -m pytest --collect-only -q` lists cases. For example, run `python -m pytest tests/test_api.py::test_invalid_input` followed by `python -m pytest` from the package root.
- For unittest modules with a `tests/` directory, `python -m unittest discover -s tests -v` discovers **and runs** tests. It can miss pytest functions. Keep existing unittest suites on their runner.

For new coverage, follow [write-tests](../write-tests/SKILL.md).
