---
description: Keep backend module documentation consistent with Miniature AI Guide handlers and tests
paths:
  - "**/backend/*/**/*.py"
  - "**/backend/*/README.md"
---

## Backend module documentation

For a change to a module's contract, update its README and affected docstrings in the same change. Check the entry point, required configuration and defaults, request or message shapes, validation and precedence, response and error mapping, state changes, retries and timeouts as applicable. Keep the dependency setup and actual module test command accurate.

Check examples against the handler and tests. When behavior moves or disappears, find stale names and removed fields. Flag related wiki pages separately. Publishing a wiki change needs its own request.
