---
description: Async code that updates UI state (stale results, resource cleanup)
paths:
  - "**/*.js"
  - "**/*.jsx"
  - "**/*.ts"
  - "**/*.tsx"
---

## JavaScript async UI

- Every `await`, timer callback or event handler that can run after the user left the context it started in (reset, navigation, a new file, a new request) must check a session token or an abort signal before it changes state or the DOM.
- Release every resource a flow opens (socket, timer, subscription, listener, object URL) on every exit path, including the early "stale" return. A guard that returns early must not skip the cleanup.
- Test each exit path of such a flow: normal, failed and stale.
