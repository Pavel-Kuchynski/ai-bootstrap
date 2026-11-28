---
description: Python unit test conventions (pytest): structure, naming, assertions, mocking, determinism
paths:
  - "**/test_*.py"
  - "**/*_test.py"
  - "**/tests/**/*.py"
  - "**/conftest.py"
---

## Python unit tests

Use the project's runner (default `pytest`). Do not mix frameworks inside one module, and do not convert an existing `unittest` module.

### Structure and naming

- Arrange, Act, Assert, in that order. Do not interleave setup, execution and assertions. Comments marking the phases are optional for trivial tests.
- Name the scenario and the expected result: `test_<function>_returns_<result>_when_<condition>`, `test_<function>_raises_<exception>_when_<condition>`. Not `test_works`, `test_case_1`, `test_function`.
- One logical behavior per test. Several assertions are fine when they check one outcome.
- A reader should see what is tested, which scenario, and the expected result without reading the implementation. If that needs heavy setup or mocking, the code may be too coupled: consider a fixture, a fake, or a different public interface.

### Assertions

- Assert the exact expected value (`assert response["statusCode"] == 404`), not `assert response`. Prefer structured assertions (parsed JSON, fields) to string matching and opaque snapshots.
- Use `pytest.raises` with the narrowest meaningful exception. Add `match=` only when the message is part of the contract.
- Use `@pytest.mark.parametrize` for equivalent scenarios (validation rules, boundary values, input/output pairs), not when each case has a different business meaning.
- Do not write tests that still pass when important behavior is broken, and do not add tests that only execute lines to raise coverage. Prioritize business-critical logic, validation, error handling, boundaries, security-sensitive behavior and regressions.

### Fixtures and test data

- Use small, explicit fixtures for reusable setup (event templates, context, common objects). Avoid deep fixture chains; one fixture used by one file lives in that file.
- Use minimal, realistic domain data (`email="alice@example.com"`, not `"x@y.com"`). Build only the fields that matter; use a factory when construction repeats.
- Each test sets up its own state. No dependence on another test, execution order, or shared mutable module state. Reset module-level caches in an `autouse` fixture.

### Mocking

- Mock external boundaries only: AWS clients, HTTP clients, adapters, clocks, UUID and random generators. Do not mock the pure logic you are testing, and do not mock so much that the test only checks the mocks.
- Patch where the code under test looks the name up (`mocker.patch("app.charge")` when `app.py` does `from payment import charge`), not where it is defined. Read the production imports first.
- Avoid deep chains such as `mock.client.return_value.session.return_value...`. Mock the direct dependency, use a small fake, or a fixture.
- Prefer a small in-memory fake to a complicated mock configuration when the dependency has real behavior, but do not build a fake framework.
- Do not assert on private helpers being called; assert observable behavior so a harmless refactor does not break the test.
- Test errors that have distinct application behavior, not every theoretical exception of every dependency.

### Determinism

- Control time (inject a clock or patch the time source; never `time.sleep` to wait for expiry), randomness and UUIDs (`mocker.patch("app.uuid4", return_value="fixed-id")`). Never assert an unpredictable generated value.
- Control environment variables with `monkeypatch.setenv` or `patch.dict(os.environ, ...)`. Do not rely on the developer's shell.

### Production code

Do not change production code only to make a bad test pass. If code is hard to test, consider a small, behavior-preserving refactor and add tests around the public contract.

### Before committing a test

Does it verify behavior, with a scenario clear from its name? Is it deterministic and independent? Does it call a real external service? Are mocks limited to external boundaries? Would it survive a reasonable refactor? Are the assertions meaningful, and was the test actually executed (and seen to fail without the change)?
