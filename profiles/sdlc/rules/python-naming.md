---
description: Python naming conventions (PEP 8, units, booleans, external contract names)
paths:
  - "**/*.py"
---

## Python naming

- Follow PEP 8 and reuse the terminology the project already established. Use one name per concept across a module (`file_name`, not `file_name` in one place and `fileName` in another).
- Prefer descriptive names to abbreviations. Single-letter names only for short, obvious loop indexes. Do not encode implementation details into public names.
- Avoid vague names (`data`, `value`, `temp`, `process`, `handle_data`, `do_work`). A generic name such as `result` is fine when the surrounding line makes its meaning obvious.
- Put the unit in the name when a number is ambiguous: `timeout_seconds`, `expires_in_seconds`, `max_file_count`.
- Functions and methods are verbs that describe the result or action (`parse_event`, `extract_job_id`, `sanitize_file_name`). Variables are nouns (`bucket_name`, `base_prefix`).
- Booleans and predicates use a positive prefix: `is_`, `has_`, `can_`, `should_`. No `flag` or `not_missing`.

| Symbol | Convention | Example |
|---|---|---|
| Functions, methods, variables, global variables | `lower_case_with_underscores` | `generate_upload_urls`, `bucket_name` |
| Non-public functions, methods, attributes | one leading underscore | `_response`, `_cached_client` |
| Classes | `CapWords`; acronyms stay fully capitalized | `StructuredLoggerAdapter`, `HTTPServerError` |
| Exceptions | `CapWords`, with the suffix `Error` for an error | `InvalidEventError` |
| Type variables | short `CapWords`; `_co` / `_contra` for covariant / contravariant | `T`, `AnyStr`, `KeyT_co` |
| Constants (module level) | `UPPER_CASE_WITH_UNDERSCORES` | `DEFAULT_EXPIRES_SECONDS` |
| Environment variables | `UPPER_CASE_WITH_UNDERSCORES` | `UPLOAD_BUCKET_NAME` |
| Modules | short, all lowercase; underscores allowed if they help | `event_parser` |
| Packages | short, all lowercase; avoid underscores | `lambda_upload` |
| Test files, test functions | `test_<module>.py`, `test_<expected_behavior>` | `test_returns_500_when_bucket_is_missing` |

- Do not use `mixedCase` (`fileName`) for Python names, except to match a style that already prevails in that module for compatibility. Do not use `Capitalized_Words_With_Underscores`.
- Never use `l` (lowercase L), `O` or `I` as a single-character name; they look like `1` and `0`.
- The first argument of an instance method is `self`, and of a class method `cls`.
- If a name clashes with a keyword or a built-in, append one trailing underscore (`class_`, `type_`) instead of misspelling or abbreviating it.
- Do not invent `__dunder__` names. Use only the ones the language documents.
- Use one leading underscore for internal names. Use a double leading underscore (name mangling) only on an attribute of a class designed for subclassing that a subclass must not clash with; it is not privacy.
- When designing a class for inheritance, make an attribute non-public unless you mean it to be part of the API. Expose a simple data attribute directly and add a property later if it needs behavior. A property must be cheap and free of side effects (caching is fine).
- A module's public API is what `__all__` lists. Anything with a leading underscore, or inside an underscore-prefixed module or package, is internal.

- The Lambda entry point keeps the AWS-compatible name: `def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]`.
- Environment variable names must match the deployment contract exactly; do not rename one in Python to fit a style. The Python variable that holds its value is still `snake_case` (`upload_bucket_name = os.environ["UPLOAD_BUCKET_NAME"]`).
- Keep external field names unchanged in payloads and log context (`"uploadUrl"`, `"fileName"`, `"jobId"`). Convert to `snake_case` only when assigning to a local variable: `upload_url = body["uploadUrl"]`.
- Use library exception names as the library defines them (`botocore.exceptions.ClientError`). Do not create a custom exception for a failure the library already represents.
- Do not put a secret or sensitive value in a name that is meant for logging or output.
