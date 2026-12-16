import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// Run the published examples directly so the tests exercise what readers copy.
const reference = new URL('../profiles/developer/skills/javascript-frontend-engineering/references/code-examples.md', import.meta.url);
const markdown = readFileSync(reference, 'utf8');
const source = [...markdown.matchAll(/^```js\r?\n([\s\S]*?)^```\s*$/gm)].map((match) => match[1]).join('\n');
const { readStatus, createStatusLoader, waitForOpen } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

describe('readStatus', () => {
  it('checks HTTP status before parsing and validates the status field', async () => {
    assert.equal(await readStatus(Response.json({ status: 'ready' })), 'ready');
    await assert.rejects(readStatus(new Response('unavailable', { status: 503 })), {
      message: 'Status request failed', cause: 503,
    });
    for (const body of [null, {}, { status: false }, { status: '  ' }]) {
      await assert.rejects(readStatus(Response.json(body)), /Missing status/);
    }
  });

  it('discards parser diagnostics that can contain response content', async () => {
    await assert.rejects(readStatus(new Response('private-value')), (error) => {
      assert.equal(error.message, 'Invalid status response');
      assert.equal(error.cause, undefined);
      return true;
    });
  });

  for (const failure of [new DOMException('Cancelled', 'AbortError'), new TypeError('Connection reset')]) {
    it(`preserves ${failure.name} while reading the response body`, async () => {
      const stream = new ReadableStream({ start(controller) { controller.error(failure); } });
      await assert.rejects(readStatus(new Response(stream)), (error) => error === failure);
    });
  }
});

describe('createStatusLoader', () => {
  it('ignores a late success after a newer request finishes', async () => {
    const states = [];
    let finish;
    const slow = new Promise((resolve) => { finish = resolve; });
    const loader = createStatusLoader((id) => id === 1 ? slow : Promise.resolve('new'), (state) => states.push(state));
    const first = loader.load(1);
    await loader.load(2);
    finish('old');
    await first;
    assert.deepEqual(states, [{ state: 'loading' }, { state: 'loading' }, { state: 'ready', status: 'new' }]);
  });

  it('ignores a failure after reset and reports a current failure safely', async () => {
    const states = [];
    const loader = createStatusLoader(async () => { throw new Error('private-value'); }, (state) => states.push(state));
    const first = loader.load(1);
    loader.reset();
    await first;
    assert.deepEqual(states, [{ state: 'loading' }]);
    await loader.load(2);
    assert.deepEqual(states.slice(1), [{ state: 'loading' }, { state: 'error' }]);
  });
});

describe('waitForOpen', () => {
  for (const outcome of ['open', 'error', 'close', 'timeout']) {
    it(`releases temporary listeners on ${outcome} and retains only open sockets`, async () => {
      const socket = new EventTarget();
      let closed = false;
      socket.close = () => { closed = true; };
      const waiting = waitForOpen(socket, 0);
      if (outcome !== 'timeout') socket.dispatchEvent(new Event(outcome));
      if (outcome === 'open') assert.equal(await waiting, socket);
      else await assert.rejects(waiting, /Connection failed before opening/);
      assert.equal(closed, outcome !== 'open');
      for (const event of ['open', 'error', 'close']) {
        assert.equal(getEventListeners(socket, event).length, 0);
      }
    });
  }
});
