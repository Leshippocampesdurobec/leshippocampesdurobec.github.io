import assert from 'node:assert/strict';
import { GitHubAdminClient } from '../lib/github-admin.ts';
import { GitHubPrivateClubClient } from '../lib/github-private-club.ts';
import { GitHubClubAccessClient } from '../lib/github-club-access.ts';

// Browser Web APIs require their global receiver. Arrow mocks and Node's fetch
// would hide a call made with a class instance as `this` ("Illegal invocation").
// No real token, network request, login or repository change is involved.
const fakeToken = 'github_pat_' + 'synthetic'.repeat(8);
for (const Client of [GitHubAdminClient, GitHubPrivateClubClient, GitHubClubAccessClient]) {
  let calls = 0;
  async function browserLikeFetch(url, options) {
    assert.equal(this, globalThis, `${Client.name} must bind fetch to its browser global receiver`);
    assert.equal(url, 'https://api.github.com/user');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    calls++;
    return Response.json({ message: 'Bad credentials' }, { status: 401 });
  }
  const api = new Client(fakeToken, browserLikeFetch);
  await assert.rejects(() => api.connect(), error => error.code === 'authentication');
  assert.equal(calls, 1, 'The call must reach the HTTP status handling, not the generic network catch.');
  api.destroy();
}
console.log('Browser fetch receiver: all three administration clients reach HTTP authentication handling. Synthetic, offline checks passed.');
