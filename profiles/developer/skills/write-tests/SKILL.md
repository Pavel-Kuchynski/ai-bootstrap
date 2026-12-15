---
name: write-tests
description: Write unit, integration and regression tests for changed behavior using the project's existing framework, including Node.js, TypeScript and Python.
---

# Write tests

1. Find the existing setup: test framework, where tests live, file naming, shared helpers and fixtures. Read two or three neighbouring tests and copy their style. Do not add a new framework or assertion library.
2. Decide what to cover from the behaviour, not the implementation:
   - the main success path;
   - invalid input and error paths;
   - edge cases: empty collections, boundaries, `null`/missing values, time zones, concurrency where relevant.
3. For a bug: write the test first, run it and confirm it fails for the reported reason. Only then apply or verify the fix.
4. For unit tests, mock only external boundaries (network, clock, filesystem, randomness). Keep the code under test real. For integration tests, exercise the requested boundary with the project's isolated fixtures and clean up resources afterward.
5. Run the new tests and the affected suite using [test-execution](../test-execution/SKILL.md). Report failures and tests you could not run.

For Node.js and TypeScript, follow the existing module loader, test scripts and async setup. Await asynchronous assertions and restore timers and mocks after each test. For Python, see [examples of deterministic tests and dependency failures](references/python.md).
