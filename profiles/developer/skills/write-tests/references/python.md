# Python unit test examples

Use the project's runner and test layout. Keep tests independent. Patch where the code looks up a dependency, restore environment and cache state, and control time and randomness. A unit test should need no live network, account or credentials. Test integrations separately when requested.

## A deterministic boundary

This standalone pytest example fixes both inputs at the exact expiry boundary. In a real suite import the production function and use its existing clock seam.

```python
import pytest


def expired(deadline, clock):
    return clock() >= deadline


@pytest.mark.parametrize("now, expected", [(9, False), (10, True), (11, True)])
def test_expiry_boundary(now, expected):
    assert expired(10, lambda: now) is expected
```

## A dependency failure

This unittest example builds a fresh event and replaces only external I/O. Assert the public response. Add separate cases for a malformed event and successful lookup when those paths are in scope.

```python
import unittest
from unittest.mock import Mock


def handler(event, lookup):
    try:
        return {"statusCode": 200, "body": lookup(event["id"])}
    except TimeoutError:
        return {"statusCode": 503, "body": "Try again"}


class HandlerTests(unittest.TestCase):
    def test_timeout_returns_service_unavailable(self):
        event = {"id": "item-1"}
        lookup = Mock(side_effect=TimeoutError("offline"))
        response = handler(event, lookup)
        self.assertEqual(response, {"statusCode": 503, "body": "Try again"})
```

For a Lambda, build only the event and context fields the handler reads. Verify response mapping, persisted state or queued data, including expected dependency failures. For a cache, cover reuse, expiry and failed refresh without sleeping.
