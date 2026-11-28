---
description: Frontend code that builds the page with the DOM or innerHTML
paths:
  - "**/frontend/**/*.js"
  - "**/frontend/**/*.html"
  - "**/frontend/**/*.css"
---

## Frontend DOM

- Escape every value that goes into `innerHTML`; use `textContent` where no markup is needed.
- Do not add a framework or a runtime dependency for a UI change unless the ticket asks for it.
- Tests that use fake timers restore the real timers in `afterEach`.
- Show a user-facing message in one place; do not add a second display path for the same kind of message.
