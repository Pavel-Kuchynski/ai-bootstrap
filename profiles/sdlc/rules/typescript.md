---
description: TypeScript conventions for backend code
paths:
  - "**/*.ts"
  - "**/*.mts"
---

## TypeScript

- Keep `strict` mode on. Do not use `any`; use `unknown` and narrow it.
- Validate external input (HTTP bodies, env vars, queue messages) at the boundary with a schema, then pass typed values inward.
- Use `async`/`await`; never leave a promise unawaited unless it is deliberately fire-and-forget and its errors are handled.
- Throw `Error` subclasses with a clear message; do not throw strings or swallow errors in empty `catch` blocks.
