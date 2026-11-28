---
description: Project-specific error handling for API Gateway Lambdas in the miniature-ai-guide backend (general rules live in the sdlc profile, rules/python-lambda-errors.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# Error handling: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

> API Gateway Lambdas only. For SQS-triggered Lambdas read `sqs-lambda.md`.
> General rules (narrow `except`, safe responses, status mapping, separate `ClientError` and
> `KeyError`, no duplicated handling) are in the sdlc `python-lambda-errors` rule.

> The examples below come from one illustrative Lambda (`start-job`, a job orchestration handler
> using DynamoDB, S3, and SQS). Apply the same *principles* to other modules. Don't force
> unrelated domains to reuse these exact status codes, error names, or resource types.

## `start-job` status codes and response helpers

| Situation | Status | Response helper |
|---|---|---|
| Missing/blank `jobId` in the request | 400 | `_invalid_request_response` |
| `jobId` not found in DynamoDB | 404 | `_not_found_response` |
| Job exists but isn't in the expected state (`UPLOADED`) | 409 | `_conflict_response` |
| Job is valid but a required precondition isn't met (wrong image count) | 422 | `_unprocessable_entity_response` |
| Any downstream AWS failure (S3, DynamoDB, SQS) | 500 | `_internal_error_response` |

The 422 body adds `imageCount`. All helpers return `{"error": ..., "message": ...}`.

## Helpers and environment variables

Helpers that can raise: `get_job_status`, `list_uploaded_images`, `update_job_item`,
`trigger_guide_creation`. Required variables: `UPLOAD_BUCKET_NAME`, `JOBS_TABLE_NAME`,
`GUIDE_CREATION_QUEUE_URL`.

```python
try:
    job_status = get_job_status(job_id)
except ClientError as error:
    logger.exception("DynamoDB get failed for jobId=%r", job_id)
    return _internal_error_response("Failed to check job status.")
except KeyError as error:
    logger.exception("Server misconfiguration: missing env variable %s", error)
    return _internal_error_response(
        "Server misconfiguration: missing DynamoDB table name."
    )
```

## Tolerated race on `update_job_item`

`ConditionalCheckFailedException` means another invocation already moved the job to
`IN_PROGRESS`. Treat it as success, log at `info`, and continue:

```python
try:
    update_job_item(job_id)
except ClientError as error:
    if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
        logger.info("Job %s already IN_PROGRESS (race handled).", job_id)
    else:
        logger.exception("DynamoDB update failed for jobId=%r", job_id)
        return _internal_error_response("Failed to record job.")
```

## Input validation

```python
def parse_job_id(
    event: dict[str, Any],
) -> tuple[str | None, dict[str, Any] | None]:
    ...
    return None, _invalid_request_response("jobId is required")
```

```python
job_id, error_response = parse_job_id(event)
if error_response is not None:
    return error_response
```
