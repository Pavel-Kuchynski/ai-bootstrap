---
description: Conventions for SQS-triggered Python Lambdas (raise vs return, failure flow, state machine, timeouts)
contains: '["'']Records["'']|\b(SQS|sqs|SQSEvent|SQSRecord|sqs_handler|batchItemFailures)\b'
paths:
  - "**/*.py"
---

## SQS-triggered Lambdas

Applies only to Lambdas triggered by SQS that return no API Gateway response. API Gateway handlers follow `python-lambda-errors` instead.
Queue definitions, stack assertions and producers alone do not qualify. In a mixed file, apply these conventions to the consumer code.

### Input

- The message parser returns `None` for every malformed shape (missing or non-list `Records`, non-object record, invalid JSON, non-object body, missing, non-string or blank id) and never raises. It returns the trimmed id.
- The handler turns `None` into `ValueError("Missing or invalid <id> in SQS message")` after logging with an unknown id and `stage="parse_input"`.

### Raise or return

Whether the handler raises or returns decides what SQS does with the message.

| Situation | Behavior | Why |
|---|---|---|
| Bad input, record missing, record in the wrong status | log, then `raise ValueError(...)` | Retrying cannot help; the message goes to the DLQ. |
| Missing required configuration (`KeyError`) | let it propagate | Deployment bug; it must be visible, not reported as a business failure. |
| Failure in the work itself (download, model call, upload) | mark the job `FAILED`, notify the result queue, **return** | The failure is recorded; the message is consumed instead of retried and re-billed. |
| Failure of a bookkeeping step (status write, notification) | log with traceback, **return** | Do not double-report; never mask the original outcome. |

Convert domain exceptions at the handler boundary and keep the cause: `raise ValueError(f"Job {job_id} not found") from exc`.

### Failure flow

1. Wrap the work in one deliberate `except Exception` (a top-level safety boundary).
2. `log.exception(..., extra={"stage": "<step>_error"})`.
3. `_mark_failed(job_id)`: conditional write to `FAILED`; catches `ClientError`, logs, never raises.
4. `_report_failure(job_id, exc)`: sends the failure message to the result queue; catches `(ClientError, KeyError)`, logs, never raises.
5. Return.

- The client-facing message is `f"<Operation> failed: {type(exc).__name__}"`. Never put `str(exc)` in a queue message, because SDK errors can echo secrets such as part of an API key.
- Helpers that must not raise are private, catch the narrowest exceptions, and say "logging instead of raising" in their docstrings.

### State machine

- Statuses are a `StrEnum` in their own module, never string literals.
- Validate the current status before doing work and encode the same expectation in the write (`ConditionExpression="jobStatus = :expected"`). The read is advisory; the condition is the guard.
- Read the record once with `ConsistentRead=True` and return a small frozen dataclass instead of several reads or a raw DynamoDB dict.

### Messages and timeouts

- Messages carry identifiers, not data. Failure messages add `status` and `message`. Document every input and output message shape in the module README.
- The Lambda timeout must exceed the worst case of every call chain inside it. Compute the budget (for example `(max_retries + 1) * timeout` plus backoff) and write it in a comment next to the constants and in the README. Otherwise the invocation dies before it reaches its `FAILED` write.
