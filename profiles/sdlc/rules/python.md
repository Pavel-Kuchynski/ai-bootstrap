---
description: Python conventions
paths:
  - "**/*.py"
  - "**/*.pyi"
---

## Python

- Follow PEP 8 and the formatter and linter the project already uses (check `pyproject.toml`, `setup.cfg`, `ruff.toml`); do not introduce a second one.
- Add type hints to public functions and methods, and keep them accurate. Use `X | None` (or `Optional[X]` on older Pythons) instead of an implicit `None`.
- Catch specific exceptions, never a bare `except:`. Do not swallow errors silently; raise with a clear message and chain with `raise ... from err`.
- Never use mutable default arguments (`def f(items=[])`); default to `None` and create the value inside.
- Use `pathlib` for file paths and context managers (`with`) for files, locks and connections.
- Use `logging` instead of `print` in library and service code, and do not log secrets.
- Keep imports at the top of the file, grouped as standard library, third-party, local. No wildcard imports.
- Validate external input (HTTP bodies, env vars, files) at the boundary, then pass typed values inward.
- Write tests with the project's runner (usually `pytest`): plain `assert`, fixtures for setup, `parametrize` for input tables.
