---
description: Project-specific logging infrastructure and field names for the miniature-ai-guide backend (general rules live in the sdlc profile, rules/python-logging.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# Logging: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

General rules (structured fields, lazy formatting, `log.exception`, no secrets or whole events,
no `print`) are in the sdlc `python-logging` rule. This file only names the project's
infrastructure and fields.

## Fields and stage names

Correlation fields: `jobId`, `userId`, `connectionId`, `stage`.

Stage names mark workflow boundaries: `parse_input`, `authenticate`, `extract_user`,
`validate_job`, `store_connection`, `error`, `complete`. A caught and swallowed failure gets a
`_error` suffix (`paint_error`, `update_status_painted_error`, `notify_error`,
`notify_result_error`) so it stays searchable in CloudWatch Logs Insights.

## Infrastructure (reference: `backend/paint`)

Logging is split into three small modules, copied into each Lambda module (modules stay
self-contained):

| Module | Contents |
|---|---|
| `json_formatter.py` | `JSONFormatter`, `UNKNOWN = "unknown"` |
| `structured_logger_adapter.py` | `StructuredLoggerAdapter` (merges adapter context with per-call `extra`; per-call wins) |
| `logging_config.py` | `configure_logger(name)`; re-exports the two classes via `__all__` |

Every log line is one JSON object: `timestamp` (UTC ISO-8601), `level`, `jobId`, `stage`,
`message`, plus `exception` when the record has `exc_info`. A missing `jobId` or `stage` becomes
`UNKNOWN`.

```python
# Module level.
logger = configure_logger(__name__)

# No job context yet.
logger.info("Fetching prompt", extra={"stage": "fetch_prompt"})

log = StructuredLoggerAdapter(
    logger, {"jobId": job_id, "stage": "orchestrate"}
)
log.info("Starting paint job")
log.exception(
    "Failed to paint images: %s", exc, extra={"stage": "paint_error"}
)
```

* Build the adapter in `lambda_handler` as soon as `jobId` is known. Helpers that receive
  `job_id` pass `extra={"jobId": job_id, "stage": ...}`.
* Test logs through `caplog` records (`record.stage`, `record.jobId`).
