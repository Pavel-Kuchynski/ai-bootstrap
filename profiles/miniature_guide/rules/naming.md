---
description: Project-specific naming conventions for the miniature-ai-guide backend (general rules live in the sdlc profile, rules/python-naming.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# Naming: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

General Python naming rules (snake_case, PascalCase, units, booleans, external field names,
library exceptions) are in the sdlc `python-naming` rule. This file adds the project's own
conventions.

| Symbol | Convention | Example |
|---|---|---|
| Modules | one class per module, named after the class | `job_status.py` -> `JobStatus` |
| Enum members | `UPPER_SNAKE_CASE`, value equals the stored string | `IN_PROGRESS = "IN_PROGRESS"` |
| Default-value constants | `DEFAULT_<NAME>` | `DEFAULT_OPENAI_MODEL` |
| Log stage names | `snake_case`; swallowed failures end in `_error` | `notify_result_error` |
| Packages/directories | lowercase `snake_case` | `lambda_upload` |

* Established terms: `job_id`, `bucket_name`, `object_key`, `upload_url`, `content_type`,
  `folder_id`, `base_prefix`, `status_code`, `expires_in`.
* External contract fields stay camelCase (`jobId`, `uploadUrl`, `fileName`, `contentType`,
  `expiresIn`); the local Python variable is `snake_case` (`job_id = extract_job_id(event or {})`).
* Environment variables used by the backend: `UPLOAD_BUCKET_NAME`, `UPLOAD_URL_EXPIRES_SECONDS`,
  `JOBS_TABLE_NAME`, `GUIDE_CREATION_QUEUE_URL`.
* Constants for limits: `DEFAULT_EXPIRES_SECONDS`, `MAX_UPLOAD_COUNT`.
* Common helper names: `parse_event`, `parse_job_id`, `sanitize_file_name`, `extract_job_id`,
  `parse_expires_in`, `_generate_upload_urls`, `_response`.
* Exceptions: `InvalidJobIdError`, `InvalidEventError`.
