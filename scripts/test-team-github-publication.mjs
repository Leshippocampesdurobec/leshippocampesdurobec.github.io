import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GitHubAdminClient, GitHubAdminError, ADMIN_REPOSITORY, ADMIN_PRIVATE_REPOSITORY, ADMIN_SETTINGS_PATH } from '../lib/github-admin.ts';
import { emptyPublicTeam, PUBLIC_TEAM_SOURCE_PATH } from '../lib/public-team.mjs';

// Every request is handled in memory. All people, credentials and content are fictional.
const token = 'github_pat_' + 'fixtureonly'.repeat(7);
const publicRepoPath = `/repos/${ADMIN_REPOSITORY}`;
const privateRepoPath = `/repos/${ADMIN_PRIVATE_REPOSITORY}`;
const team = { version: 1, members: [
  { name: 'Camille Exemple', roles: ['Présidence', 'Encadrement'] },
  { name: 'Alex Fictif', roles: ['Trésorerie'] },
] };
const concurrentTeam = { version: 1, members: [{ name: 'Morgan Démonstration', roles: ['Secrétariat'] }] };
const settings = {
  contact: { email: 'club@example.invalid', venue: 'Bassin fictif', venueShort: 'Bassin fictif', addressLines: ['Adresse fictive'], accessUrl: 'https://example.invalid/acces', trainingDays: 'Jours fictifs', hoursLines: ['Horaires fictifs'], hoursSummary: 'Horaires fictifs' },
  season: { name: 'Saison fictive', startDate: '', endDate: '', calendarImage: '/images/fictive.png', agendaNote: 'Agenda fictif', registrationCaption: 'Inscription fictive' },
  club: { titleLines: ['Club fictif'], paragraphs: ['Présentation fictive.'] },
  events: [], featuredNews: [], faq: [],
};
const json = value => JSON.stringify(value, null, 2) + '\n';
const response = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('Network requests are prohibited in the team publication test.'); };

function backend({ initialTeam, publicWrite = true, privateWrite = true, onRefRead, afterCommit } = {}) {
  const calls = [], timeline = [], blobs = new Map(), trees = new Map(), commits = new Map();
  const permissions = { public: publicWrite, private: privateWrite };
  let serial = 1, head, refReads = 0;
  const nextSha = () => (serial++).toString(16).padStart(40, '0');
  function blob(content) {
    const bytes = Buffer.from(content);
    const sha = createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
    blobs.set(sha, content);
    return { sha, size: bytes.byteLength, type: 'blob', mode: '100644' };
  }
  function saveTree(files) { const sha = nextSha(); trees.set(sha, new Map(files)); return sha; }
  function saveCommit(tree, parents) { const sha = nextSha(); commits.set(sha, { tree, parents }); return sha; }
  const initialFiles = new Map([
    [ADMIN_SETTINGS_PATH, blob(json(settings))],
    ['README.md', blob('Unrelated fictional content must remain unchanged.\n')],
  ]);
  if (initialTeam !== undefined) initialFiles.set(PUBLIC_TEAM_SOURCE_PATH, blob(json(initialTeam)));
  head = saveCommit(saveTree(initialFiles), []);
  const api = {
    calls, timeline,
    get head() { return head; },
    get refReads() { return refReads; },
    writes() { return calls.filter(call => call.method !== 'GET'); },
    value(path) { const item = trees.get(commits.get(head).tree).get(path); return item ? blobs.get(item.sha) : undefined; },
    setPermission(scope, granted) { permissions[scope] = granted; },
    changeTeam(value) {
      const files = new Map(trees.get(commits.get(head).tree));
      files.set(PUBLIC_TEAM_SOURCE_PATH, blob(json(value)));
      head = saveCommit(saveTree(files), [head]);
      timeline.push({ kind: 'concurrent-team-update', head });
    },
    async fetcher(url, options) {
      const parsed = new URL(url);
      assert.equal(parsed.origin, 'https://api.github.com');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      assert.ok(!String(url).includes(token));
      const path = parsed.pathname, method = options.method;
      const body = options.body ? JSON.parse(options.body) : undefined;
      if (method !== 'GET') assert.equal(calls.at(-1)?.path, privateRepoPath, 'Every publication mutation must recheck administrator rights on both repositories.');
      const call = { method, path, body };
      calls.push(call); timeline.push({ kind: 'request', ...call });
      if (path === '/user') return response({ login: 'Admin-fictif', avatar_url: '' });
      if (path === publicRepoPath) return response({ full_name: ADMIN_REPOSITORY, private: false, visibility: 'public', has_pages: true, archived: false, disabled: false, permissions: { push: permissions.public } });
      if (path === privateRepoPath) return response({ full_name: ADMIN_PRIVATE_REPOSITORY, private: true, visibility: 'private', has_pages: false, archived: false, disabled: false, permissions: { push: permissions.private } });
      assert.ok(!path.startsWith(privateRepoPath + '/'), 'The public client must never read or write private member registers.');
      assert.ok(path.startsWith(publicRepoPath + '/git/'), 'The client must stay inside the public repository Git API.');
      if (method === 'GET' && path.endsWith('/git/ref/heads/main')) {
        refReads++;
        onRefRead?.(api, refReads);
        return response({ object: { sha: head } });
      }
      if (method === 'GET' && path.includes('/git/commits/')) {
        const commit = commits.get(path.split('/').at(-1));
        assert.ok(commit, 'Unknown commit requested.');
        return response({ tree: { sha: commit.tree }, parents: commit.parents.map(sha => ({ sha })) });
      }
      if (method === 'GET' && path.includes('/git/trees/')) {
        const tree = trees.get(path.split('/').at(-1));
        assert.ok(tree, 'Unknown tree requested.');
        return response({ truncated: false, tree: [...tree].map(([path, value]) => ({ path, ...value })) });
      }
      if (method === 'GET' && path.includes('/git/blobs/')) {
        const content = blobs.get(path.split('/').at(-1));
        assert.equal(typeof content, 'string', 'Unknown blob requested.');
        const bytes = Buffer.from(content);
        return response({ encoding: 'base64', size: bytes.byteLength, content: bytes.toString('base64') });
      }
      if (method !== 'GET' && (!permissions.public || !permissions.private)) return response({ message: 'Denied by the fictitious repository.' }, 403);
      if (method === 'POST' && path.endsWith('/git/trees')) {
        assert.ok(trees.has(body.base_tree));
        const next = new Map(trees.get(body.base_tree));
        for (const entry of body.tree) {
          assert.equal(entry.mode, '100644'); assert.equal(entry.type, 'blob');
          assert.equal(typeof entry.content, 'string', 'Team publication must use ordinary UTF-8 JSON, never binary uploads.');
          next.set(entry.path, blob(entry.content));
        }
        return response({ sha: saveTree(next) }, 201);
      }
      if (method === 'POST' && path.endsWith('/git/commits')) {
        assert.ok(trees.has(body.tree));
        assert.equal(body.parents.length, 1);
        assert.ok(commits.has(body.parents[0]));
        const sha = saveCommit(body.tree, body.parents);
        afterCommit?.(api);
        return response({ sha }, 201);
      }
      if (method === 'PATCH' && path.endsWith('/git/refs/heads/main')) {
        assert.equal(body.force, false, 'A stale public team must never be forced over newer repository content.');
        const commit = commits.get(body.sha);
        assert.ok(commit);
        if (commit.parents[0] !== head) return response({ message: 'Non-fast-forward update refused.' }, 422);
        head = body.sha;
        return response({ object: { sha: head } });
      }
      throw new Error(`Unexpected mocked request: ${method} ${path}`);
    },
  };
  return api;
}

function sourceGuard(api, check = () => {}) {
  return async () => {
    api.timeline.push({ kind: 'source-guard' });
    await check();
  };
}
const conflict = () => new GitHubAdminError('conflict', 'Fictional source changed.');
const isConflict = error => error instanceof GitHubAdminError && error.code === 'conflict';
const isPermission = error => error instanceof GitHubAdminError && error.code === 'permission';
const patchCalls = api => api.writes().filter(call => call.method === 'PATCH');
function assertOnlyTeamChanged(api) {
  const trees = api.writes().filter(call => call.path.endsWith('/git/trees'));
  assert.ok(trees.length > 0);
  for (const tree of trees) assert.deepEqual(tree.body.tree.map(item => item.path), [PUBLIC_TEAM_SOURCE_PATH]);
  assert.ok(api.writes().every(call => call.path.startsWith(publicRepoPath + '/git/')));
  assert.equal(api.value('README.md'), 'Unrelated fictional content must remain unchanged.\n');
  assert.equal(api.value(ADMIN_SETTINGS_PATH), json(settings));
}

try {
  {
    const api = backend(), client = new GitHubAdminClient(token, api.fetcher);
    const saved = await client.publishTeam(team, sourceGuard(api));
    assert.equal(saved.changed, true);
    assert.equal(saved.sha, api.head);
    assert.deepEqual(saved.team, team);
    assert.deepEqual(JSON.parse(api.value(PUBLIC_TEAM_SOURCE_PATH)), team);
    assert.equal(patchCalls(api).length, 1);
    assertOnlyTeamChanged(api);
    assert.deepEqual((await client.load()).team, team, 'The saved team must be readable from the updated branch.');
    const firstMutation = api.timeline.findIndex(event => event.kind === 'request' && event.method !== 'GET');
    const commit = api.timeline.findIndex(event => event.kind === 'request' && event.path.endsWith('/git/commits') && event.method === 'POST');
    const patch = api.timeline.findIndex(event => event.kind === 'request' && event.method === 'PATCH');
    assert.equal(api.timeline[0].kind, 'source-guard', 'Source freshness must be checked before accessing the public repository.');
    assert.ok(api.timeline.slice(1, firstMutation).some(event => event.kind === 'source-guard'), 'Source freshness must be checked again after loading public state.');
    assert.ok(api.timeline.slice(commit + 1, patch).some(event => event.kind === 'source-guard'), 'The source must be checked after creating the commit and before updating the branch.');
  }
  for (const initialTeam of [undefined, emptyPublicTeam(), team]) {
    const api = backend({ initialTeam }), client = new GitHubAdminClient(token, api.fetcher), before = api.head;
    const saved = await client.publishTeam(initialTeam || emptyPublicTeam(), sourceGuard(api));
    assert.equal(saved.changed, false); assert.equal(api.head, before); assert.equal(api.writes().length, 0);
    assert.ok(api.timeline.filter(event => event.kind === 'source-guard').length >= 2, 'A no-op must still verify source freshness.');
    if (initialTeam === undefined) assert.equal(api.value(PUBLIC_TEAM_SOURCE_PATH), undefined, 'An absent team remains absent until a role is assigned.');
  }
  {
    const api = backend({ initialTeam: team }), client = new GitHubAdminClient(token, api.fetcher);
    const saved = await client.publishTeam(emptyPublicTeam(), sourceGuard(api));
    assert.equal(saved.changed, true);
    assert.deepEqual(JSON.parse(api.value(PUBLIC_TEAM_SOURCE_PATH)), emptyPublicTeam(), 'Removing the final role must publish an empty team.');
    assertOnlyTeamChanged(api);
  }
  for (const extra of ['email', 'memberId', 'diplomaIds']) {
    const api = backend(), client = new GitHubAdminClient(token, api.fetcher);
    await assert.rejects(() => client.publishTeam({ ...team, members: [{ ...team.members[0], [extra]: 'private-fixture' }] }, sourceGuard(api)), /informations qui ne sont pas publiques/);
    assert.equal(api.timeline.length, 0, 'Invalid public fields must be rejected before any source or GitHub request.');
  }
  {
    const api = backend(), client = new GitHubAdminClient(token, api.fetcher), snapshot = await client.load();
    await assert.rejects(() => client.commit([{ path: PUBLIC_TEAM_SOURCE_PATH, content: json(team) }], 'Test fictif sans garde', snapshot), /se publie depuis les rôles/);
    await assert.rejects(() => client.commit([{ path: PUBLIC_TEAM_SOURCE_PATH, content: null }], 'Test fictif de suppression', snapshot, sourceGuard(api)), /équipe vide/);
    await assert.rejects(() => client.commit([{ path: PUBLIC_TEAM_SOURCE_PATH, content: json({ ...team, members: [{ ...team.members[0], phone: 'private-fixture' }] }) }], 'Test fictif de données privées', snapshot, sourceGuard(api)), /informations qui ne sont pas publiques/);
    assert.equal(api.writes().length, 0, 'Generic commit cannot bypass the team source guard or public-field validation.');
  }
  {
    const api = backend(), client = new GitHubAdminClient(token, api.fetcher);
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api, () => { throw conflict(); })), isConflict);
    assert.equal(api.calls.length, 0, 'A stale private source must stop before any public repository request.');
  }
  {
    const api = backend(), client = new GitHubAdminClient(token, api.fetcher), before = api.head;
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api, () => {
      if (api.writes().some(call => call.path.endsWith('/git/commits'))) throw conflict();
    })), isConflict);
    assert.ok(api.writes().some(call => call.path.endsWith('/git/commits')), 'The race occurs immediately before updating the ref.');
    assert.equal(patchCalls(api).length, 0, 'A private source change at the last guard must prevent the ref PATCH.');
    assert.equal(api.head, before); assert.equal(api.value(PUBLIC_TEAM_SOURCE_PATH), undefined);
    await client.publishTeam(concurrentTeam, sourceGuard(api));
    assert.deepEqual(JSON.parse(api.value(PUBLIC_TEAM_SOURCE_PATH)), concurrentTeam, 'The same client can recover safely after a rejected publication.');
  }
  {
    const api = backend({ initialTeam: emptyPublicTeam(), onRefRead(api, count) { if (count === 2) api.changeTeam(concurrentTeam); } });
    const client = new GitHubAdminClient(token, api.fetcher);
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api)), isConflict);
    assert.equal(api.writes().length, 0, 'A concurrent public team edit must be detected before creating objects.');
    assert.deepEqual(JSON.parse(api.value(PUBLIC_TEAM_SOURCE_PATH)), concurrentTeam);
  }
  {
    const api = backend({ afterCommit(api) { api.changeTeam(concurrentTeam); } }), client = new GitHubAdminClient(token, api.fetcher);
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api)), isConflict);
    assert.equal(patchCalls(api).length, 1);
    assert.equal(patchCalls(api)[0].body.force, false);
    assert.deepEqual(JSON.parse(api.value(PUBLIC_TEAM_SOURCE_PATH)), concurrentTeam, 'A last-moment public branch race must preserve the newer team.');
  }
  for (const denied of ['public', 'private']) {
    const api = backend({ publicWrite: denied !== 'public', privateWrite: denied !== 'private' }), client = new GitHubAdminClient(token, api.fetcher);
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api)), isPermission);
    assert.equal(api.writes().length, 0, `Missing ${denied} administrator permission must refuse publication.`);
  }
  for (const revoked of ['public', 'private']) {
    const api = backend({ afterCommit(api) { api.setPermission(revoked, false); } }), client = new GitHubAdminClient(token, api.fetcher), before = api.head;
    await assert.rejects(() => client.publishTeam(team, sourceGuard(api)), isPermission);
    assert.equal(patchCalls(api).length, 0, `Revoked ${revoked} rights must block the final ref update.`);
    assert.equal(api.head, before); assert.equal(api.value(PUBLIC_TEAM_SOURCE_PATH), undefined);
  }
  console.log('Team GitHub publication: strict public projection, absent/equal no-op, team-only writes, freshness guards, both race windows, non-forced refs and public/private authorization passed. Stateful fictional GitHub; zero network.');
} finally {
  globalThis.fetch = originalFetch;
}
