---
description: Project-specific conventions for SQS-triggered Lambdas in the miniature-ai-guide backend (general rules live in the sdlc profile, rules/python-lambda-sqs.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# SQS-triggered Lambdas: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

Reference implementation: `backend/paint/handler.py`. Use it for any Lambda triggered by SQS
(no API Gateway response). API Gateway Lambdas follow `error-handling.md` instead. General rules
(raise vs return, failure flow, state machine, message contracts, timeout budget) are in the
sdlc `python-lambda-sqs` rule.

## Names used in this repository

* Input parser: `parse_job_id(event) -> str | None`, reads `Records[0].body`. On `None` the
  handler logs with `jobId=UNKNOWN`, `stage="parse_input"` and raises
  `ValueError("Missing or invalid jobId in SQS message")`.
* Failure helpers: `_mark_failed(job_id)` (conditional write to `FAILED`), `_report_failure(job_id, exc)`
  (sends `{"jobId", "status", "message"}` to the result queue), plus `_mark_painted`. None of
  them raises.
* Status enum: `StrEnum` in `job_status.py`. Job record: frozen dataclass `JobRecord`.
* Status condition used in writes: `ConditionExpression="jobStatus = :expected"`.
* Message shape: `{"jobId": "<uuid>"}`. Document every input and output message in the module README.
* Stage names for swallowed failures: `paint_error`, `update_status_painted_error`,
  `notify_error`, `notify_result_error`.
