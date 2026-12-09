---
description: AWS service and external-API conventions for Python Lambda code (boto3, DynamoDB, S3, SQS, Secrets Manager)
contains: '\b(boto3|botocore|aioboto3|requests|httpx|urllib3|aiohttp)\b'
paths:
  - "**/*.py"
---

## AWS and external services (Python)

Applies only to code that calls AWS services or external APIs; ignore it for other Python files.

### Structure and configuration

- Wrap each AWS operation in a small, single-purpose helper (`get_item_status`, `list_uploaded_files`, `enqueue_work`). `lambda_handler` calls helpers and reacts to their return values or exceptions; it never builds a `boto3` client or a request itself. Each interaction stays testable by mocking the helper or the client.
- Read environment variables inside the helper that needs them, at call time, not at module import, so tests can monkeypatch `os.environ` per case.
- Use `os.environ["NAME"]` (not `.get`) for required configuration and let the `KeyError` propagate to the entry point. Do not invent a fallback for required configuration.

### boto3 clients and errors

- Get clients from one cached factory so warm invocations reuse them and tests can reset it. No module-level client globals and no `boto3.client(...)` in every helper:

  ```python
  @functools.lru_cache(maxsize=None)
  def _get_client(service_name: str) -> Any:
      """Return a boto3 client, created at most once per execution context."""
      return boto3.client(service_name)
  ```

  Tests call `_get_client.cache_clear()`.
- Import type stubs (`from mypy_boto3_s3 import S3Client`) only under `TYPE_CHECKING` and keep the stubs in the dev requirements.
- Catch `botocore.exceptions.ClientError` and check the error code explicitly; do not wrap an individual AWS call in `except Exception`. The one deliberate top-level boundary of an SQS handler (`python-lambda-sqs`) is the only exception to this.
- Let AWS exceptions propagate unchanged out of the helper. Translate them once, at the call site in `lambda_handler`.

### DynamoDB

- Use `ConsistentRead=True` when the next decision depends on the current state.
- Treat a missing item (`response.get("Item") is None`) as a normal outcome and return `None`; do not raise for it.
- `get_item` followed by `update_item` is not atomic. Put the invariant in the write's `ConditionExpression`, so the update succeeds only if the state is still what you expect:

  ```python
  now = datetime.datetime.now(datetime.timezone.utc).isoformat()
  client.update_item(
      TableName=table_name,
      Key={"id": {"S": item_id}},
      UpdateExpression="SET #s = :new, updatedAt = :now",
      ConditionExpression="#s = :expected",
      ExpressionAttributeNames={"#s": "status"},
      ExpressionAttributeValues={
          ":new": {"S": "IN_PROGRESS"},
          ":expected": {"S": "UPLOADED"},
          ":now": {"S": now},
      },
  )
  ```

- Handle `ConditionalCheckFailedException` explicitly at the call site. Decide per operation whether it means "someone else already did this, treat as success" or "real conflict".
- `update_item` creates the item when the key does not exist. If the item must already exist, add `attribute_exists(<key attribute>)` to the `ConditionExpression`.
- Use `transact_write_items` only when one operation must change more than one item or table. One conditional `update_item` covers a single-item invariant.
- Use `ExpressionAttributeNames` for attributes that are DynamoDB reserved words (`status`, `name`, `data`).

### S3

- `list_objects_v2` returns at most 1000 keys per call. Use the paginator, never assume a single page:

  ```python
  paginator = _get_client("s3").get_paginator("list_objects_v2")
  for page in paginator.paginate(Bucket=bucket_name, Prefix=prefix):
      for obj in page.get("Contents", []):
          ...
  ```

- Skip zero-byte "folder" placeholder keys (`key == prefix or obj["Size"] == 0`) where they are possible, and add a short comment saying why.
- When correctness depends on what is in a bucket or table, check it directly at the point of use. Do not trust a count, manifest or file name sent by an untrusted caller.

### SQS

- Keep messages minimal and serializable. Send only the identifiers the consumer needs to look up the rest itself, not copies of the data:

  ```python
  client.send_message(
      QueueUrl=queue_url,
      MessageBody=json.dumps({"id": item_id}),
  )
  ```

### Secrets Manager and third-party credentials

- Fetch third-party credentials from Secrets Manager, never from plain environment variables. The secret name is optional configuration (an env var with a documented default constant). The secret value is JSON with a named field.
- Cache the value with an explicit TTL (a `time.monotonic()` timestamp per secret name), not `lru_cache`, so rotated or revoked keys are picked up without a cold start.
- Offer `force_refresh=True`. When the provider rejects the key (auth or permission error), re-read the secret, rebuild the client and retry once. Retry nothing else here.
- A failed fetch raises before anything is stored, so errors are never cached.
- Provide a `_clear_<name>_cache()` helper for tests.

### External HTTP and SDK calls

- Set an explicit timeout and retry count as named module constants. A hung call must not silently consume the Lambda timeout.
- Comment the worst-case time budget next to those constants and keep it below the Lambda timeout.
- Validate the response contract (for example the number of returned items) before using it and raise `ValueError` when it is violated.
- Rebuild request bodies on every attempt, because SDKs consume `BytesIO` objects.
- Upload to presigned URLs with `urllib.request` and `timeout=`, and document the `HTTPError`, `URLError` and `TimeoutError` it can raise.
