---
description: Error handling and HTTP status mapping for API Gateway Lambda handlers in Python
contains: 'statusCode|APIGateway'
paths:
  - "**/*.py"
---

## Error handling in API Gateway Lambdas

Applies only to handlers that return an API Gateway response. SQS-triggered Lambdas follow `python-lambda-sqs` instead.

- Catch the narrowest exception that is meaningful at that boundary. Do not use a bare `except:` (see `python`). Use a broad `except Exception` only at a deliberate top-level safety boundary, not instead of handling known failures.
- Prefer library exceptions (`botocore.exceptions.ClientError`) to inventing a custom exception for a failure the library already represents.
- Translate internal failures into stable, safe external responses. Keep diagnostic detail (exception text, stack traces, AWS error codes) in logs, never in the response.
- Choose the status code by why the operation failed, not by which line raised:

  | Situation | Status |
  |---|---|
  | Missing or malformed input | 400 |
  | Resource not found | 404 |
  | Resource exists but is in the wrong state | 409 |
  | Input is valid but a required precondition is not met | 422 |
  | Downstream AWS failure or server misconfiguration | 500 |

- Build every error response with a small helper that returns a stable JSON body: an `error` code, a human-readable `message`, and only the extra fields the client needs.

  ```python
  def _conflict_response(message: str) -> dict[str, Any]:
      return {
          "statusCode": 409,
          "headers": {"Content-Type": "application/json"},
          "body": json.dumps({"error": "Conflict", "message": message}),
      }
  ```

- A 500 body never contains the raw exception or `repr(error)`, a stack trace, an AWS error code or request id, the name of a missing environment variable, or an internal resource name (table, bucket, queue URL). Log those on the line above the `return`.
- Catch AWS failures and configuration failures in separate `except` clauses. `ClientError` means the call reached AWS and failed there; log the operation and the exception, return 500. `KeyError` from a required environment variable is a deployment bug; log "Server misconfiguration: missing environment variable %s" and return a 500 that does not name the variable. One broad `except Exception` would make an AWS outage and a broken deployment look the same in the logs.
- Treat a specific, anticipated AWS error code as an expected outcome. Check `error.response["Error"]["Code"]` and handle it explicitly (for example `ConditionalCheckFailedException` when a conditional write lost a race the handler tolerates). Any other `ClientError` is still logged and returned as 500.
- Validate input first and return the error response before any AWS call. Prefer a `(value, error_response)` return or one small custom exception caught once near the top of `lambda_handler` to scattered early returns in the middle of the orchestration.
- Do not duplicate handling. AWS helpers raise unchanged (`ClientError`, `KeyError`) and do not catch and re-wrap. Translate exception to response once, at the single call site in `lambda_handler`, and handle one exception type for one operation in one place.
