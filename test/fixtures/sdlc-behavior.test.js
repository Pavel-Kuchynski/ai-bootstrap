import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// Synthetic project checks for the SDLC task guidance. Neither check is a profile hook.
describe('queue documentation', () => {
  const config = { maxAttempts: 4, capacity: 20 };

  function deliver(send) {
    for (let attempt = 0; attempt < config.maxAttempts; attempt++) {
      if (send()) return true;
    }
    return false;
  }

  function mismatches(docs) {
    let calls = 0;
    deliver(() => {
      calls++;
      return false;
    });
    const claims = /up to (\d+) retries.*holds (\d+) jobs/.exec(docs);
    assert.ok(claims, 'expected retry and capacity claims');
    const stale = [];
    if (Number(claims[1]) !== calls - 1) stale.push('retries');
    if (Number(claims[2]) !== config.capacity) stale.push('capacity');
    return stale;
  }

  it('rejects stale values even when both topics are documented', () => {
    assert.deepEqual(mismatches('Delivery allows up to 4 retries. The queue holds 10 jobs.'), ['retries', 'capacity']);
  });

  it('accepts the retry count after the initial attempt and the configured limit', () => {
    assert.deepEqual(mismatches('Delivery allows up to 3 retries. The queue holds 20 jobs.'), []);
  });
});

// The local policy model exercises the handler without verifying any deployed identity.
describe('object handler policy', () => {
  const readOnly = [{ action: 'read', scope: 'team/' }];
  const scoped = [...readOnly, { action: 'list', scope: 'team/' }];

  function handle(key, allowed) {
    if (!allowed('read', key)) return 403;
    if (key === 'team/present') return 200;
    // Only the missing-object path checks the catalog before returning "not found".
    if (!allowed('list', key)) return 403;
    return 404;
  }

  function violations(grants) {
    const allowed = (action, key) => grants.some((grant) => grant.action === action && key.startsWith(grant.scope));
    const failures = [];
    if (handle('team/present', allowed) !== 200) failures.push('present object');
    if (handle('team/missing', allowed) !== 404) failures.push('missing object');
    // Test each grant directly. A denied read can mask an overly broad list grant.
    for (const action of ['read', 'list']) {
      if (allowed(action, 'team-other/missing')) failures.push('out-of-scope ' + action);
    }
    return failures;
  }

  it('exposes the missing grant only when the object is absent', () => {
    assert.deepEqual(violations(readOnly), ['missing object']);
  });

  it('rejects a fix that lets the handler list other teams’ objects', () => {
    assert.deepEqual(violations([...readOnly, { action: 'list', scope: 'team' }]), ['out-of-scope list']);
  });

  it('allows both paths with scoped grants and denies access outside the team', () => {
    assert.deepEqual(violations(scoped), []);
  });
});
