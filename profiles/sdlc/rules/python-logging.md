---
description: Structured logging conventions for Python Lambda and service code
paths:
  - "**/*.py"
---

## Python logging

- Use the project's logging framework. Do not use `print()` in Lambda or service code.
- Log structured context, not prose: one JSON object per line with `level`, `message`, a correlation identifier (job, user, connection or request id) and a `stage` that names the workflow step (`parse_input`, `validate`, `persist`, `error`). Bind the identifiers once, as soon as they are known (a logger adapter or `extra=`), instead of repeating them in every message.
- Log meaningful lifecycle events: request received, validation failure, authentication failure, resource not found, external dependency failure, successful completion.
- Use lazy `%s` / `%r` formatting with arguments, not f-strings, in log calls.
- Use `log.exception(...)` for a caught failure (it keeps the traceback) and `log.error(...)` for a failure that has no exception, such as a validation error.
- When you handle an exception: log the operation that failed, include the correlation identifiers and the internal exception details, then return a stable, safe response to the caller. Details belong in the log, not in the response.
- Never log JWTs, access or refresh tokens, passwords, API keys, private keys, authorization headers, request bodies, user text beyond what is needed, or presigned URLs (their query string carries credentials). Do not log a whole Lambda event: log `"WebSocket connection attempt"`, not `f"Received event: {event}"`.
- If an exception message can contain a secret (for example a provider that echoes a rejected API key), log `type(exc).__name__` only.
