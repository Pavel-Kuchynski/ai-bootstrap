---
description: Project-specific test layout and tooling for the miniature-ai-guide backend modules (general test rules live in the sdlc profile: python-testing, python-lambda-testing).
paths:
  - "miniature-ai-guide/backend/**"
---

# Repository testing conventions: miniature-ai-guide

> If this file disagrees with an sdlc rule (`profiles/sdlc/rules`), the sdlc rule wins.

Reference implementation: `backend/paint/tests/` (`conftest.py`, `test_handler.py`,
`test_logging_config.py`). Copy its structure for new modules. General test rules are in the sdlc
`python-testing` and `python-lambda-testing` rules.

## Framework

* **New modules use `pytest` + `moto`** (`mock_aws`), as `backend/paint` does. Put `pytest` and
  `moto` in the module's `requirements-dev.txt`, not `requirements.txt`.
* **Older modules that already use `unittest` keep it** (`lambda_upload`, `start_job`, ...). Do not
  convert them, and do not mix frameworks inside one module.
* `moto` (`mock_aws`) is allowed for S3, DynamoDB, SQS and Secrets Manager. Use
  `unittest.mock.patch` for non-AWS services (OpenAI, HTTP uploads).

## Layout

```text
backend/<module>/tests/
  __init__.py
  conftest.py              # sys.path + default AWS region only
  test_handler.py          # handler and its helpers
  test_logging_config.py   # only if the module owns logging classes
```

`conftest.py` stays minimal. It puts the module root on `sys.path` (handlers use flat imports such
as `from job_status import JobStatus`) and sets
`os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")`. Put fixtures that only one file uses in
that file.

## Structure of `test_handler.py`

1. Module docstring listing what is covered.
2. Imports: stdlib, third-party, then `from handler import ...`.
3. Test constants (`UPLOAD_BUCKET`, `TABLE_NAME`, `JOB_ID`, `FAKE_IMAGE`, ...).
4. Small builders with docstrings (`_make_sqs_event`, `_make_image_bytes`, `_put_job`,
   `_create_dynamo_table`). Build real data rather than hand-written dicts.
5. An `autouse` fixture that resets module-level state, then one `Test<Function>` class per
   function under test, then `TestLambdaHandler` for orchestration.

```python
@pytest.fixture(autouse=True)
def _clear_handler_caches() -> Iterator[None]:
    """Reset module-level caches so state cannot leak between tests."""
    _get_client.cache_clear()
    _clear_openai_api_key_cache()
    yield
    _get_client.cache_clear()
    _clear_openai_api_key_cache()
```

Required configuration comes from an `env_vars` fixture and `patch.dict(os.environ, ...)`.
Test classes are `Test<FunctionOrBehavior>`; build SDK errors the way the SDK raises them (for
example `httpx.Response` for OpenAI status errors).

## Running

```bash
# from backend/<module>/
pip install -r requirements.txt -r requirements-dev.txt
pytest                                 # pytest-based modules
python -m unittest discover -s tests   # unittest-based modules
```

State the correct command in the module `README.md`. `python -m unittest` collects zero tests
from plain pytest classes.
