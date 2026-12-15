---
name: javascript-frontend-engineering
description: Implement or review JavaScript and TypeScript frontend behavior, API clients, browser interactions and UI tests.
---

# Frontend engineering

For a review, leave files unchanged. Order findings by severity and give the `file:line`, triggering scenario, user impact and suggested fix for each. Separate unverified risks from confirmed defects. Say when you find no actionable issues.

1. Trace the requested behavior from the view through state, client calls and tests. Inspect the package manager, scripts, framework, browser targets, type configuration and nearby components. Keep the existing build, styling and testing patterns.
2. Verify API contracts against the implementation, tests or documentation. Identify missing endpoints or conflicting assumptions before wiring them into the UI. Keep changes within the requested layers.
3. Keep rendering, state transitions and external I/O easy to test separately. Validate data at the client boundary and distinguish transport errors, unsuccessful responses and malformed payloads. Avoid exposing credentials, sensitive URLs or raw server errors in logs or messages.
4. Cover loading, success, empty results, signed-out states, permission failures and retry where applicable. Keep keyboard navigation, focus, labels and status feedback usable. Prefer text nodes for untrusted strings.
5. Handle reset, navigation and overlapping requests. Cancel obsolete work or ignore late results before changing state. Release timers, subscriptions, sockets, object URLs and listeners on every exit. For uploads check progress, cancellation and retry without disturbing completed files.
6. Test successful, failed and stale responses. Use controlled clients, time and events. Restore real timers and browser globals. Run the project's relevant tests, lint, type checks and build where applicable. Report actual outcomes, browser checks and any unverified behavior.

See [frontend examples](references/code-examples.md) for interrupted reads, malformed JSON, stale responses, early socket closure and safe rendering. Adapt them to the existing client abstractions.
