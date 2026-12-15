# Frontend boundary examples

## API client

Read the body outside the parsing step so cancellation and transport errors reach the caller unchanged. Parser errors can include response text, so discard their diagnostics. Test interrupted reads, invalid JSON, null, missing fields and an unsuccessful HTTP response.

```js
export async function readStatus(response) {
  if (!response.ok) throw new Error("Status request failed", { cause: response.status });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("Invalid status response");
  }
  if (typeof body?.status !== "string" || !body.status.trim()) {
    throw new Error("Missing status");
  }
  return body.status;
}
```

## Overlapping requests

Create one loader per view. Pass a `requestStatus(id)` function that returns a promise for the validated status string. Call `reset()` before clearing the view or navigating away. It invalidates pending results without cancelling the underlying requests.

```js
export function createStatusLoader(requestStatus, render) {
  let version = 0;

  function reset() {
    version += 1;
  }

  async function load(id) {
    const current = ++version;
    render({ state: "loading" });
    let next;
    try {
      next = { state: "ready", status: await requestStatus(id) };
    } catch {
      next = { state: "error" };
    }
    if (current === version) render(next);
  }

  return { load, reset };
}
```

Test by resolving an older request after a newer one succeeds. Also reject a pending request after reset. Neither completion should change the view.

## WebSocket client

Call immediately after constructing a new socket. The caller owns the open socket and closes it on teardown. Until then, reject on error, close before open or timeout. Remove temporary listeners on every path.

```js
export function waitForOpen(socket, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      socket.removeEventListener("open", opened);
      socket.removeEventListener("error", failed);
      socket.removeEventListener("close", failed);
    }
    function opened() {
      cleanup();
      resolve(socket);
    }
    function failed() {
      cleanup();
      reject(new Error("Connection failed before opening"));
      socket.close();
    }
    const timer = setTimeout(failed, timeoutMs);
    socket.addEventListener("open", opened);
    socket.addEventListener("error", failed);
    socket.addEventListener("close", failed);
  });
}
```

## Render text

Set dynamic text with `element.textContent = label` and identifiers with `element.dataset.id = id`. Test with text containing angle brackets and quotes. Use the project's sanitizer when rich markup is an explicit requirement.
