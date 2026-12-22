---
description: Miniature AI Guide frontend build, authentication, uploads and WebSocket contracts
paths:
  - "**/frontend/src/**/*.js"
  - "**/frontend/src/**/*.html"
  - "**/frontend/src/**/*.css"
  - "**/frontend/package.json"
  - "**/frontend/vite.config.*"
---

## Miniature AI Guide frontend

- Keep the static Vite app in `frontend/src/`. Match the existing vanilla JavaScript modules and colocated Vitest tests. Check `frontend/package.json` for lint, test and build commands.
- Keep Amplify session handling in `auth.js`. The API client uses the Cognito ID token for REST calls. Check `websocketClient.js` together with `backend/open_connection/` when changing the handshake. The current connection associates `jobId` with the ID and access tokens from the same session. Never log the connection URL or tokens.
- Preserve the signed upload contract in `uploadClient.js`. Send a direct PUT with the same content type used to sign the URL. Test progress, cancellation and cleanup with a fake transport.
- Check job transitions, stale messages and reset behavior in the view tests. Keep local setup instructions in the root README accurate when setup changes. Do not create a separate frontend guide.
