---
description: Project-specific AWS conventions for the miniature-ai-guide backend modules (general AWS rules live in the sdlc profile, rules/python-aws.md).
paths:
  - "miniature-ai-guide/backend/**"
---

# AWS conventions: miniature-ai-guide

General AWS rules (helpers, call-time config, DynamoDB conditions, S3 pagination, SQS messages,
Secrets Manager caching, timeouts) are in the sdlc `python-aws` rule. This file only adds what is
specific to this repository. If it disagrees with an sdlc rule, the sdlc rule wins.

> The examples below come from one illustrative Lambda (`start-job`, which reads job state from
> DynamoDB, verifies uploaded images in S3, and triggers downstream work via SQS). Use the
> equivalent AWS services and resource names for whatever the module under review actually
> integrates with. Don't force an unrelated module to talk to these same tables, buckets, or
> queues.

## Helpers in `start-job`

```python
def list_uploaded_images(job_id: str) -> list[str]: ...
def get_job_status(job_id: str) -> str | None: ...
def update_job_item(job_id: str) -> None: ...
def trigger_guide_creation(job_id: str) -> None: ...
```

## Configuration

Required environment variable used in the examples: `UPLOAD_BUCKET_NAME`.

```python
def list_uploaded_images(job_id: str) -> list[str]:
    bucket_name = os.environ["UPLOAD_BUCKET_NAME"]
    ...
```

A missing variable surfaces as a `KeyError`. `lambda_handler` turns it into a "server
misconfiguration" response; see `error-handling.md`.

## DynamoDB: job table

* Key: `jobId` (string). Status attribute: `jobStatus`. Timestamp attribute: `updatedAt` (UTC ISO 8601).
* `get_job_status` reads with `ConsistentRead=True` immediately before the update decision:

  ```python
  response = dynamodb_client.get_item(
      TableName=table_name,
      Key={"jobId": {"S": job_id}},
      ConsistentRead=True,
  )
  item = response.get("Item")
  if item is None:
      return None
  ```

* `update_job_item` moves a job from `UPLOADED` to `IN_PROGRESS` and only if it is still `UPLOADED`:

  ```python
  now = datetime.datetime.now(datetime.timezone.utc).isoformat()
  dynamodb_client.update_item(
      TableName=table_name,
      Key={"jobId": {"S": job_id}},
      UpdateExpression="SET jobStatus = :status, updatedAt = :now",
      ConditionExpression="jobStatus = :expected",
      ExpressionAttributeValues={
          ":status": {"S": "IN_PROGRESS"},
          ":now": {"S": now},
          ":expected": {"S": "UPLOADED"},
      },
  )
  ```

* `ConditionalCheckFailedException` here is a race the handler tolerates (another invocation
  already started the job). `error-handling.md` has the race-tolerant example.

## S3: uploaded images

`list_uploaded_images` re-lists the bucket directly instead of trusting a count or manifest from
the frontend, because the frontend "chooses arbitrary file names and this Lambda must
independently verify what actually landed in S3."

```python
s3_client = _get_client("s3")
paginator = s3_client.get_paginator("list_objects_v2")

keys: list[str] = []
for page in paginator.paginate(Bucket=bucket_name, Prefix=prefix):
    for obj in page.get("Contents", []):
        key = obj["Key"]
        if key == prefix or obj["Size"] == 0:
            continue
        keys.append(key)
```

## SQS: guide creation

`trigger_guide_creation` sends only the job id; the consumer reads the rest from DynamoDB:

```python
sqs_client.send_message(
    QueueUrl=queue_url,
    MessageBody=json.dumps({"jobId": job_id}),
)
```

## Boto3 clients

* Reference implementation of the cached `_get_client` factory: `backend/paint`. Copy it into the
  module rather than creating clients per helper.
* Tests call `_get_client.cache_clear()` (see the sdlc `python-lambda-testing` rule).
* The helper lets AWS exceptions propagate. Translation to a response happens once in
  `lambda_handler`; see `error-handling.md` for API Gateway Lambdas and `sqs-lambda.md` for
  SQS-triggered ones.

## Timeouts and tests

* Keep the worst-case time budget of external calls consistent with the Lambda timeout; see the
  "Timeouts" section of `sqs-lambda.md`.
* For tests of AWS code, see the sdlc `python-lambda-testing` rule.
