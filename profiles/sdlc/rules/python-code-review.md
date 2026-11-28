---
description: Code-level checks for Python and AWS Lambda changes that a reviewer verifies beyond the other python rules
paths:
  - "**/*.py"
---

## Python review checks

Report only issues that affect correctness, security, reliability, maintainability, observability or testability. Do not ask for a refactor from personal preference.

- Authentication is not authorization. A valid JWT proves who the caller is; check ownership, membership, roles or permissions for the resource, unless a trusted layer in front provides them.
- A directly exposed Lambda validates untrusted input at its own boundary (required fields, types, empty and boundary values, size and identifier limits). Do not duplicate validation when a trusted upstream layer guarantees the invariant.
- Check the order of validation and side effects, state transitions, and persistence: no write before the checks that can reject the request.
- Retries and idempotency: recommend a retry only when the operation is safe to repeat, the failure is likely transient and the policy is bounded. A broad `except Exception` is acceptable only as a top-level safety boundary or around an unsafe external dependency.
- Module-level state must be safe across warm invocations.
- Check logs, exceptions, responses, URLs and persisted records for secrets, tokens and credentials. Judge sensitivity by the actual threat model: an email address or a user id is not automatically a security issue.
- Do not demand tests for trivial behavior that is already covered indirectly. Do ask for tests of important branches, error mapping, missing configuration, authorization failures and regressions for fixed bugs.
- Before proposing a refactor, check that there is a concrete bug or operational problem and that the change reduces real complexity. Otherwise mention it as optional. Split code at a real responsibility boundary, not because a function is long.
- Keep the project's established patterns (structured logging, workflow `stage` fields, domain exceptions, response helpers, AWS calls isolated in helpers, call-time environment access, the existing test framework). Do not replace one only because another approach is more fashionable. This does not excuse a violation of an sdlc rule: the sdlc rules take precedence over a project rule file and over what the surrounding code does.
- Do not invent findings to make a review look thorough.
