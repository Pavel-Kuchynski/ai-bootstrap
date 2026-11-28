---
description: JavaScript conventions
paths:
  - "**/*.js"
  - "**/*.mjs"
  - "**/*.cjs"
  - "**/*.jsx"
---

## JavaScript

- Match the module system the project already uses (ES modules or CommonJS) and its linter and formatter config; do not mix styles within a package.
- Use `const` by default, `let` when a value is reassigned, never `var`. Compare with `===` and `!==`.
- Use `async`/`await`; never leave a promise unawaited unless it is deliberately fire-and-forget and its errors are handled.
- Throw `Error` objects (or subclasses) with a clear message; do not throw strings or swallow errors in empty `catch` blocks.
- Validate external input (HTTP bodies, env vars, queue messages) at the boundary before using it. Never build shell commands, SQL or HTML by string concatenation with that input.
- Do not mutate function arguments or shared module state; return new values. Prefer `Array` methods (`map`, `filter`, `some`) over index loops when it reads clearer.
- Use optional chaining and nullish coalescing (`?.`, `??`) rather than `||` for defaults that may legitimately be `0`, `''` or `false`.
- Prefer built-in Node.js APIs (`node:fs`, `node:path`) with the `node:` prefix over extra dependencies for simple tasks.
- Write tests with the project's runner (for example `node:test`, Jest or Vitest) and keep them independent of execution order.
