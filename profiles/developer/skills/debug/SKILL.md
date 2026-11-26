---
name: debug
description: Find the root cause of a bug, failing test or unexpected behaviour before changing code. Use when something is broken and the cause is not obvious.
---

# Debug

Do not change code until you can explain the cause.

1. **Reproduce.** Get the exact error, stack trace or wrong output. Find the smallest command or test that shows it. If it cannot be reproduced, collect what is known (logs, inputs, environment) and say so.
2. **Locate.** Follow the stack trace or the data flow back from the symptom. Read the code involved; check `git log -p` on suspicious files for recent changes.
3. **Form one hypothesis at a time** and test it with the cheapest check: a log line, a debugger breakpoint, a focused test, a changed input. Keep notes of what was ruled out.
4. **Confirm the root cause.** You should be able to say why it happens and why it did not happen before (or in other cases).
5. **Fix and prove it.** Add a regression test that fails without the fix (see the `write-tests` skill), apply the smallest fix for the cause rather than the symptom, and run the related tests.
6. Remove temporary logging. In the summary give: cause, fix, how it was verified, and anything still uncertain.
