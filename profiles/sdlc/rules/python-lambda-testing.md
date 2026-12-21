---
description: Unit test conventions for Python AWS Lambda handlers (events, context, boto3 mocks, handler contract)
contains: '\blambda_handler\b|\bhandler\s*\(|\b(boto3|botocore|moto)\b|Stubber|["'']Records["'']|statusCode'
paths:
  - "**/test_*.py"
  - "**/*_test.py"
  - "**/tests/**/*.py"
  - "**/conftest.py"
---

## Lambda unit tests

Applies to tests of Lambda handlers and their helpers. General test rules are in `python-testing`.

### Handler contract

- Test the handler's observable contract: valid event, invalid event, missing fields, success, expected business errors, expected dependency errors, an unexpected dependency failure, response format. Only cover scenarios that are part of the actual contract.
- Check the status code and body; check headers only when they are part of the contract. If the handler maps exceptions to responses, test each mapping that is part of the contract.
- Keep the handler thin (parse, process, build response) and test the parser, the processing and the response builder on their own, plus the orchestration once. Do not repeat every business-logic case through the handler, and do not mock the function the test is about.
- Test every branch of the orchestration: the happy path asserting persisted state (the stored item, the queued message) and not only "no error", invalid input, a missing resource, each failing step, failures of bookkeeping steps being logged and not raised, and a conditional write rejected because another writer changed the state (simulate the race with a side effect that mutates the item).

### Events and context

- Build minimal events with only the fields the code reads. No giant API Gateway fixtures.
- Never use the real Lambda context. Use a minimal mock with only the attributes the code reads (`aws_request_id`, `function_name`).

### AWS

- Unit tests never call real AWS and need no credentials, profile or deployed configuration. Use `moto` (`mock_aws`) or `unittest.mock`; `moto` counts as a fake. Mock non-AWS services (HTTP, model APIs) with `unittest.mock.patch` and build SDK errors the way the SDK raises them.
- Mock only the response fields the code uses. Do not reproduce a whole AWS response.
- Test the behavior when an AWS call fails (`side_effect=ClientError(...)`), not boto3 itself. Add a test per error code only when the code handles it differently, and always test the expected `ConditionalCheckFailedException` path.
- DynamoDB: provide minimal items, test a missing item and conditional failures. S3: `get_object`, `put_object`, `head_object` and expected S3 errors. SQS and SNS: the payload and the error handling. Secrets Manager and SSM: successful retrieval, a missing secret, a dependency failure. No real tables, buckets, queues or secrets, and no LocalStack for unit tests.
- Every helper that reads a required environment variable has a `test_missing_<var>_env_var_raises_key_error` test. Test missing configuration at the handler only when it has explicit behavior for it.
- Test every module-level cache: reuse within the TTL, refetch after expiry (monkeypatch `time.monotonic`), forced refresh, and that a failed fetch is not cached. Each cache needs a reset hook (`cache_clear()` or a `_clear_*_cache()` helper) called from an `autouse` fixture.
- Import-time initialization (`boto3.resource(...)`, `os.environ[...]` at module level) runs on import. Prefer production code that reads configuration and builds clients at call time. If you cannot, patch the module-level object or set the environment before import, and keep that manipulation small.

### Logging assertions

Capture records with `caplog` when they propagate. For `propagate=False` attach a collecting handler to the named logger and remove it in fixture teardown. Require a nonempty sample and check the project's required fields, correlation ID through helper calls, and exception details on errors. Check serialized output when the contract concerns emitted fields. Assert that secrets never reach logs, responses or queue messages.

### Checklist per handler

Input (valid, missing, invalid, malformed), success (result, structure, status), errors (business, dependency, relevant unexpected), dependencies (AWS and external APIs mocked, no real infrastructure), runtime (environment, context, time and randomness controlled).
