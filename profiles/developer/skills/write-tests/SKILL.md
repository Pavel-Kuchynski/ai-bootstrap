---
name: write-tests
description: Write tests for a change or a regression test for a bug, following the project's existing test setup. Use when code was changed without tests, or when the user asks to cover something with tests.
---

# Write tests

1. Find the existing setup: test framework, where tests live, file naming, shared helpers and fixtures. Read two or three neighbouring tests and copy their style. Do not add a new framework or assertion library.
2. Decide what to cover from the behaviour, not the implementation:
   - the main success path;
   - invalid input and error paths;
   - edge cases: empty collections, boundaries, `null`/missing values, time zones, concurrency where relevant.
3. For a bug: write the test first, run it and confirm it fails for the reported reason. Only then apply or verify the fix.
4. Mock only I/O boundaries (network, clock, filesystem, randomness). Do not mock the code under test.
5. Run the new tests and the suite of the touched module. Report the real result, including failures and tests you could not run.
