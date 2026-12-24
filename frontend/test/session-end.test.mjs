// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { refreshFailureEndsSession, NO_REFRESH_TOKEN } from '../src/lib/session-end.ts';

describe('a failed token refresh ends the session only when the server refuses it', () => {
  it('ends it when the refresh token is refused or missing', () => {
    assert.equal(refreshFailureEndsSession({ response: { status: 401 } }), true);
    assert.equal(refreshFailureEndsSession({ response: { status: 403 } }), true);
    assert.equal(refreshFailureEndsSession({ code: NO_REFRESH_TOKEN }), true);
  });

  it('keeps it on a network error, a timeout or a server fault', () => {
    for (const failure of [
      { code: 'ERR_NETWORK' },
      { code: 'ECONNABORTED' },
      { response: { status: 500 } },
      { response: { status: 502 } },
      { response: { status: 503 } },
      { response: { status: 504 } },
      { response: { status: 413 } },
      { response: { status: 429 } },
      new Error('socket hang up'),
      null,
      undefined,
      'error',
    ]) {
      assert.equal(refreshFailureEndsSession(failure), false, JSON.stringify(failure));
    }
  });
});
