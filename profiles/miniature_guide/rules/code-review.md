---
description: Project-specific review checks for the miniature-ai-guide backend (general Python review checks live in the sdlc profile, rules/python-code-review.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# Code review: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

General Python and AWS review checks are in the sdlc `python-code-review` rule, and the report
format and severity levels are defined by the `sdlc-reviewer` agent. This file adds the
repository's own patterns.

## Observability

Check that logs carry the project's correlation identifiers (`jobId`, `userId`, `connectionId`,
request id) and workflow stages (`parse_input`, `validate`, `persist`, `error`), as described in
`logging.md`.

## Established patterns to preserve

Do not ask to replace these without a concrete bug:

* structured logging with `StructuredLoggerAdapter` and workflow `stage` fields;
* custom domain exceptions;
* `_response()` helpers for API Gateway responses;
* focused extraction helpers (`parse_job_id`, `extract_job_id`);
* AWS operations isolated in helpers and `boto3` clients from the cached `_get_client` factory;
* configuration read from `os.environ` at call time;
* the module's existing test framework (`unittest` or `pytest`).

Related project rules: `aws.md`, `error-handling.md`, `sqs-lambda.md`, `logging.md`,
`naming.md`, `repository-conventions.md`.
