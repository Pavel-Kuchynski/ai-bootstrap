---
description: Python conventions (PEP 8 style and programming recommendations)
paths:
  - "**/*.py"
  - "**/*.pyi"
---

## Python

Follow PEP 8. These sdlc rules take precedence over project-specific rule files: when a project rule, or an example in one, disagrees with a rule here, follow the rule here. Use the formatter and linter the project already has (check `pyproject.toml`, `setup.cfg`, `ruff.toml`, `.flake8`) and do not introduce a second one; where its configured settings (for example line length) differ from the numbers below, the configuration wins because CI enforces it. Match the surrounding code only for details these rules leave open, never to repeat a violation. Do not reformat code you are not otherwise changing, and do not break backward compatibility just to match PEP 8.

### Layout

- Indent with 4 spaces, never tabs (keep tabs only in a file that already uses them). Never mix them.
- Limit code lines to 79 characters and comments and docstrings to 72, unless the project configures a longer limit (up to 99 for code; comments and docstrings still wrap at 72).
- Wrap long lines inside parentheses, brackets or braces, not with a backslash. A backslash is acceptable only for `assert` and for multiple `with` items on Python before 3.10.
- Continuation lines either align with the opening delimiter or use a hanging indent: nothing after the opening bracket, one more indent level than the body so it is not confused with it. The closing bracket goes under the first character of the line that opens the construct or under the first non-blank character of the last line.
- Break a line before a binary operator, not after it, in new code.
- Two blank lines around top-level functions and classes, one between methods. Use blank lines inside a function sparingly, to mark logical sections.
- Use UTF-8, with no encoding declaration. Keep identifiers ASCII, and use non-ASCII characters in strings and comments only when they are needed.
- No trailing whitespace.

### Imports

- One module per `import` line (`import os`, then `import sys`). `from x import a, b` on one line is fine.
- Imports go at the top of the file, after the module docstring and before module globals and constants. Module dunders (`__all__`, `__version__`) go after the docstring and before other imports, except `from __future__` imports, which come first.
- Group them in this order, with a blank line between groups: standard library, third-party, local application. Within a group, keep a consistent order (alphabetical, or what the project's import sorter produces).
- Prefer absolute imports. Use an explicit relative import (`from . import sibling`) only for a complex package layout.
- No wildcard imports (`from module import *`). The one defensible use is republishing an internal interface as part of a public API.
- If a class name clashes, import the module and qualify the name instead.

### Whitespace

- No space immediately inside brackets, before a comma, semicolon or colon, between a function name and its `(`, or before an index or slice `[`. Write `spam(ham[1], {eggs: 2})`.
- One space on each side of assignment, augmented assignment, comparisons (including `in`, `is`, `is not`) and `and` / `or` / `not`. Do not pad extra spaces to align operators or values.
- No spaces around `=` for keyword arguments and for defaults on unannotated parameters (`def f(a, b=0)`). Use spaces when the parameter is annotated (`def f(a: int = 0)`). Put a space on each side of `->`.
- Annotations: no space before the colon, one space after (`name: str = "x"`).
- Slices treat the colon like a binary operator with equal spacing on both sides, and drop the space when a bound is omitted: `ham[1:9]`, `ham[lower + offset : upper + offset]`, `ham[::step]`.
- No compound statements (several statements on one line with `;`), and no `if x: do()` or `try:` / `finally:` bodies on the same line.
- A trailing comma is required in a one-element tuple, and wrap it in parentheses: `FILES = ("setup.cfg",)`. For a list that will grow, put each item on its own line with a trailing comma and the closing bracket on its own line. Do not put a trailing comma before a closing bracket on the same line.

### Comments and docstrings

- Comments explain why, not what. A comment that contradicts the code is worse than none; update or delete it when the code changes.
- Write comments as complete sentences in English, starting with a capital letter unless the first word is a lowercase identifier.
- A block comment is indented to the code it describes, with each line starting `# `. Separate paragraphs with a line holding only `#`.
- An inline comment sits on the same line, after at least two spaces and `# `. Use them sparingly and never to state the obvious.
- Write a docstring for every public module, class, function and method, except test functions (PEP 257): triple double quotes, a one-line summary, and a multi-line docstring has its closing `"""` on its own line. A non-public method needs a comment after its `def` line only if its purpose is not clear from the name.

### Programming recommendations

- Compare to `None` and other singletons with `is` / `is not`, never `==`. Write `if x is not None`, not `if not x is None`. Do not write `if x:` when you mean `if x is not None:`, because an empty container or `0` is falsy.
- Use the truthiness of sequences (`if items:`, `if not items:`) instead of `len(items)`. Do not compare booleans with `==`, `is True` or `is False`.
- Use `isinstance()` for type checks, not `type(a) is type(b)`. Use `startswith()` and `endswith()` instead of slicing to test a prefix or suffix.
- Define a function with `def`, not by assigning a `lambda` to a name, so it has a real name in tracebacks.
- If you implement ordering, implement all six rich comparisons, or use `functools.total_ordering`.
- Make `return` consistent: either every `return` in a function returns an expression or none does. If some do, write `return None` explicitly, including at the end of the function when it is reachable.
- Do not rely on CPython-specific optimizations such as in-place string concatenation (`s += t`). Use `"".join(...)` when building strings in a loop.
- Do not use `return`, `break` or `continue` in a `finally` block to leave it; it silently cancels the exception that is propagating.

### Exceptions and resources

- Catch specific exceptions. Use a broad `except Exception:` only at a deliberate top-level boundary (see `python-lambda-errors` and `python-lambda-sqs`). Do not write a bare `except:`: it also catches `SystemExit` and `KeyboardInterrupt` and hides bugs. The only acceptable bare `except:` logs the traceback, or cleans up and re-raises.
- Do not swallow errors silently. Raise with a clear message and chain with `raise NewError(...) from err`. Use `raise ... from None` only to suppress the original deliberately, and copy over the details a reader needs.
- Derive exceptions from `Exception`, not `BaseException`. Design the hierarchy around what the catching code must tell apart, and give error classes the `Error` suffix.
- Prefer the built-in OS exception hierarchy (`FileNotFoundError`) to checking `errno`.
- Keep a `try` body to the one statement that can raise, and put the success path in `else`, so an unrelated bug is not masked.
- Use `with` for files, locks and connections (or `try` / `finally`). If a context manager does more than acquire and release, call it through a named method (`conn.begin_transaction()`), not a bare `with conn:`.

### Types and API

- Add type hints to public functions and methods and keep them accurate (PEP 484). Use built-in generics (`list[str]`, `dict[str, Any]`) and `X | None`, not `typing.List`, `Dict`, `Optional` or an implicit `None`. On a Python older than 3.10, add `from __future__ import annotations`; use `Optional[X]` only where annotations are evaluated at runtime.
- Declare a module's public API with `__all__`. A name with a leading underscore, and everything inside an underscore-prefixed module, package or class, is internal and may change without notice. Imported names are implementation details unless documented as part of the API.
- Never mutate a mutable default argument; use `None` and create the value inside (`def f(items=None)`).
- Use `pathlib` for file paths.
- Use `logging` instead of `print` in library and service code, and do not log secrets.
- Validate external input (HTTP bodies, env vars, files) at the boundary, then pass typed values inward.
- Write tests with the project's runner (usually `pytest`): plain `assert`, fixtures for setup, `parametrize` for input tables.
