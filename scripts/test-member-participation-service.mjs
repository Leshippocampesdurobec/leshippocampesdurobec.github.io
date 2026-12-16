import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createMemberAgendaHandler } from '../supabase/functions/member-agenda/handler.ts';
import { validatePrivateMember, validatePrivateDiploma, validatePrivateCalendarEvent } from '../lib/github-private-club.ts';
import { validateCalendarEventFields } from '../lib/public-site-settings.mjs';
import { PRIVATE_CLUB_PARTICIPATION_PATH, emptyClubParticipation, saveParticipationSettings, registerOwnParticipation } from '../lib/club-participation.ts';

// Synthetic accounts and an in-memory Git object graph only. No credentials, real records or network.
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const config = {
  supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', publishableKey: 'sb_publishable_' + 'synthetic'.repeat(4),
  githubToken: 'github_pat_' + 'readonly'.repeat(8), githubWriteToken: 'github_pat_' + 'writeonly'.repeat(8),
};
const subject = uid(11), otherSubject = uid(12), memberId = uid(1), otherMemberId = uid(2), diplomaId = uid(20);
const sessionToken = 'synthetic.session.' + 'x'.repeat(40);
const origin = 'https://leshippocampesdurobec.github.io';
const privateRoot = '/repos/Leshippocampesdurobec/Hippocampes-prive';
const publicRoot = '/repos/Leshippocampesdurobec/leshippocampesdurobec.github.io';
const privatePaths = { members: 'club/members.json', diplomas: 'club/diplomas.json', events: 'club/agenda-events.json', participation: PRIVATE_CLUB_PARTICIPATION_PATH };
const member = validatePrivateMember({ id: memberId, firstName: 'Compte', lastName: 'Fictif', email: 'roster-only@example.invalid', notes: 'PRIVATE_ROSTER_NOTE', calendarUserId: subject, calendarEnabled: true, calendarCordir: true, diplomaIds: [diplomaId] });
const otherMember = validatePrivateMember({ ...member, id: otherMemberId, firstName: 'OTHER_MEMBER_SENTINEL', lastName: 'Autre', email: 'OTHER_EMAIL@example.invalid', calendarUserId: otherSubject });
const diploma = validatePrivateDiploma({ id: diplomaId, name: 'Qualification fictive', grantsTrainingAccess: true });
const common = validateCalendarEventFields({ id: 'public-event', title: 'Événement public fictif', description: 'Description synthétique pour les tests du service.', date: '2099-01-15', startTime: '19:00', endTime: '20:00', category: 'Vie du club', calendarCategory: 'club', status: 'confirmed' });
const publicEvent = common;
const privateEvents = ['members', 'cordir', 'training'].map((audience, index) => validatePrivateCalendarEvent({ ...common, id: uid(31 + index), audience, title: `${audience.toUpperCase()}_EVENT_PRIVATE`, calendarCategory: audience === 'training' ? 'formation' : 'club' }));
const privateKey = `private:${privateEvents[0].id}`, codirKey = `private:${privateEvents[1].id}`, trainingKey = `private:${privateEvents[2].id}`, publicKey = `public:${publicEvent.id}`;
const rawPublic = JSON.parse(await readFile(new URL('../github-pages/content/site-settings.json', import.meta.url), 'utf8'));
const publicDocument = { ...rawPublic, season: { ...rawPublic.season, startDate: '', endDate: '' }, events: [publicEvent] };
const expectedTerms = { totalCents: 12345, depositCents: 2500 };
function initialParticipation() {
  return [privateKey, codirKey, trainingKey, publicKey].reduce((state, eventKey) => saveParticipationSettings(state, { eventKey, enabled: true, ...expectedTerms, currency: 'EUR', updatedAt: '' }, '2020-01-01T10:00:00Z'), emptyClubParticipation());
}
const registerBody = (eventKey = privateKey, request = uid(101), terms = expectedTerms) => ({ eventKey, requestId: request, expectedTerms: terms });

function fixture(overrides = {}) {
  const calls = [], blobs = new Map(), trees = new Map(), commits = new Map();
  let serial = 10;
  const state = { privateRepo: true, hasPages: false, archived: false, disabled: false, authStatus: 200, confirmed: true, anonymous: false, subject, githubStatus: 200, writeEnabled: true, ...overrides };
  const nextSha = () => (++serial).toString(16).padStart(40, '0');
  const blob = text => {
    const bytes = Buffer.from(text);
    const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    blobs.set(sha, bytes); return sha;
  };
  const makeTree = files => {
    const entries = new Map(Object.entries(files).map(([path, value]) => [path, { path, mode: '100644', type: 'blob', sha: blob(typeof value === 'string' ? value : JSON.stringify(value)) }]));
    const sha = nextSha(); trees.set(sha, entries); return sha;
  };
  const makeCommit = (tree, parents = []) => { const sha = nextSha(); commits.set(sha, { tree, parents }); return sha; };
  let privateHead = makeCommit(makeTree({
    'README.md': 'Private synthetic repository',
    [privatePaths.members]: { version: 2, members: overrides.members ?? [member, otherMember] },
    [privatePaths.diplomas]: { version: 1, diplomas: overrides.diplomas ?? [diploma] },
    [privatePaths.events]: { version: 1, events: overrides.events ?? privateEvents },
    ...(!overrides.noParticipation ? { [privatePaths.participation]: overrides.participation ?? initialParticipation() } : {}),
  }));
  let publicHead = makeCommit(makeTree({ 'github-pages/content/site-settings.json': overrides.publicDocument ?? publicDocument }));
  const read = (path, isPublic = false) => {
    const entry = trees.get(commits.get(isPublic ? publicHead : privateHead).tree).get(path);
    return entry ? JSON.parse(blobs.get(entry.sha).toString('utf8')) : null;
  };
  function advance(files, isPublic = false) {
    const previous = isPublic ? publicHead : privateHead;
    const entries = new Map(trees.get(commits.get(previous).tree));
    for (const [path, value] of Object.entries(files)) {
      if (value === null) entries.delete(path);
      else entries.set(path, { path, mode: '100644', type: 'blob', sha: blob(typeof value === 'string' ? value : JSON.stringify(value)) });
    }
    const tree = nextSha(); trees.set(tree, entries);
    const commit = makeCommit(tree, [previous]);
    if (isPublic) publicHead = commit; else privateHead = commit;
    return commit;
  }
  const updateData = data => advance(Object.fromEntries(Object.entries(data).map(([kind, values]) => [privatePaths[kind], kind === 'participation' ? values : { version: kind === 'members' ? 2 : 1, [kind]: values }])));
  const runHook = async key => { const callback = state[key]; delete state[key]; if (callback) await callback({ read, advance, updateData }); };
  const isAncestor = (ancestor, candidate) => candidate === ancestor || (commits.get(candidate)?.parents || []).some(parent => isAncestor(ancestor, parent));
  const fetcher = async (target, options) => {
    const url = new URL(target), method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ host: url.host, path: url.pathname, query: url.search, method, body, signal: options.signal });
    assert.equal(options.cache, 'no-store'); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    if (url.origin === config.supabaseUrl) {
      assert.equal(url.pathname, '/auth/v1/user'); assert.equal(method, 'GET');
      assert.equal(options.headers.Authorization, `Bearer ${sessionToken}`); assert.equal(options.headers.apikey, config.publishableKey);
      return Response.json({ id: state.subject, email: 'auth-different@example.invalid', email_confirmed_at: state.confirmed ? '2020-01-01T00:00:00Z' : null, is_anonymous: state.anonymous, user_metadata: { admin: true, memberId: otherMemberId, cordir: true, training: true } }, { status: state.authStatus });
    }
    assert.equal(url.origin, 'https://api.github.com');
    const isPublic = url.pathname.startsWith(publicRoot + '/');
    assert.equal(options.headers.Authorization, `Bearer ${method === 'GET' ? config.githubToken : config.githubWriteToken}`);
    assert.ok(url.pathname === privateRoot || url.pathname.startsWith(privateRoot + '/') || isPublic, 'Every GitHub request stays in the two fixed repositories.');
    if (state.githubStatus !== 200) return Response.json({ message: 'UPSTREAM_PRIVATE_DETAIL_' + config.githubToken }, { status: state.githubStatus });
    if (url.pathname === privateRoot) return Response.json({ full_name: 'Leshippocampesdurobec/Hippocampes-prive', private: state.privateRepo, visibility: state.privateRepo ? 'private' : 'public', has_pages: state.hasPages, archived: state.archived, disabled: state.disabled });
    const root = isPublic ? publicRoot : privateRoot, path = url.pathname.slice(root.length);
    if (method === 'GET' && path === '/git/ref/heads/main') return Response.json({ object: { type: 'commit', sha: isPublic ? publicHead : privateHead } });
    if (method === 'GET' && path.startsWith('/contents/')) {
      const filePath = path.slice('/contents/'.length), ref = url.searchParams.get('ref');
      assert.match(ref ?? '', /^[a-f0-9]{40}$/, 'Contents reads must use an immutable revision, never main.');
      assert.ok(isPublic ? filePath === 'github-pages/content/site-settings.json' : Object.values(privatePaths).includes(filePath), 'Do not read documents, credentials or other private files.');
      const entry = trees.get(commits.get(ref)?.tree)?.get(filePath);
      if (!entry) return Response.json({ message: 'Not Found' }, { status: 404 });
      const bytes = blobs.get(entry.sha);
      return Response.json({ type: 'file', path: filePath, sha: entry.sha, encoding: 'base64', size: bytes.length, content: bytes.toString('base64') });
    }
    if (method === 'GET' && /^\/git\/commits\/[a-f0-9]{40}$/.test(path)) {
      const commit = commits.get(path.split('/').at(-1)); assert.ok(commit);
      return Response.json({ tree: { sha: commit.tree }, parents: commit.parents.map(sha => ({ sha })) });
    }
    assert.equal(isPublic, false, 'Members never write the public repository.');
    const preceding = calls.slice(0, -1).findLast(call => call.signal === options.signal);
    assert.equal(preceding?.path, privateRoot, 'Each Git write follows a fresh metadata privacy check in the same request.');
    assert.equal(preceding?.method, 'GET');
    if (method === 'POST' && path === '/git/blobs') {
      assert.equal(body.encoding, 'base64');
      const text = Buffer.from(body.content, 'base64').toString('utf8');
      const contents = JSON.parse(text); assert.deepEqual(Object.keys(contents), ['version', 'settings', 'registrations', 'ledger']);
      const sha = blob(text); await runHook('afterBlob');
      return Response.json({ sha }, { status: 201 });
    }
    if (method === 'POST' && path === '/git/trees') {
      assert.ok(trees.has(body.base_tree)); assert.equal(body.tree.length, 1);
      const entry = body.tree[0]; assert.equal(entry.path, PRIVATE_CLUB_PARTICIPATION_PATH); assert.equal(entry.type, 'blob'); assert.equal(entry.mode, '100644'); assert.ok(blobs.has(entry.sha));
      const entries = new Map(trees.get(body.base_tree)); entries.set(entry.path, entry);
      const sha = nextSha(); trees.set(sha, entries); return Response.json({ sha }, { status: 201 });
    }
    if (method === 'POST' && path === '/git/commits') {
      assert.equal(body.parents.length, 1); assert.ok(commits.has(body.parents[0])); assert.ok(trees.has(body.tree));
      for (const forbidden of [member.firstName, member.lastName, otherMember.firstName, ...privateEvents.map(event => event.title)]) assert.ok(!body.message.includes(forbidden));
      const sha = makeCommit(body.tree, body.parents); await runHook('afterCommit'); return Response.json({ sha }, { status: 201 });
    }
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
      assert.equal(body.force, false); await runHook('beforeRef');
      if (!isAncestor(privateHead, body.sha)) return Response.json({ message: 'NON_FAST_FORWARD_PRIVATE_DETAIL' }, { status: 422 });
      privateHead = body.sha;
      if (state.dropPatchResponse) { state.dropPatchResponse = false; throw new Error('AMBIGUOUS_COMMIT_' + config.githubWriteToken); }
      return Response.json({ object: { type: 'commit', sha: privateHead } });
    }
    assert.fail(`Unexpected mock endpoint ${method} ${path}`);
  };
  const handler = createMemberAgendaHandler({ ...config, ...(!state.writeEnabled ? { githubWriteToken: undefined } : {}) }, fetcher);
  async function request(path, options = {}) {
    const response = await handler(new Request(config.supabaseUrl + '/functions/v1/member-agenda' + path, { ...options, headers: { Origin: origin, Authorization: `Bearer ${sessionToken}`, ...options.headers } }));
    const result = await response.clone().text();
    for (const forbidden of [config.githubToken, config.githubWriteToken, sessionToken, member.email, otherMember.email, member.notes, otherMember.firstName, subject, memberId, otherMemberId, 'UPSTREAM_PRIVATE_DETAIL', 'NON_FAST_FORWARD_PRIVATE_DETAIL', 'AMBIGUOUS_COMMIT']) assert.ok(!result.includes(forbidden), `Response leaked a private field: ${forbidden.slice(0, 20)}`);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    return response;
  }
  const post = (path, body) => request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { state, calls, request, post, updateData, advance, read, head: () => privateHead, writeCount: () => calls.filter(call => call.host === 'api.github.com' && call.method !== 'GET').length };
}

// Account identity is always derived from verified Auth + the explicit private member binding.
for (const override of [{ members: [] }, { subject: uid(99) }, { members: [{ ...member, calendarEnabled: false }] }, { members: [{ ...member, archived: true }] }, { members: [{ ...member, calendarUserId: '' }] }]) {
  const app = fixture(override); assert.equal((await app.post('/register', registerBody())).status, 403); assert.equal(app.writeCount(), 0);
}
for (const override of [{ authStatus: 401 }, { confirmed: false }, { anonymous: true }]) {
  const app = fixture(override); assert.equal((await app.post('/register', registerBody())).status, 401);
  assert.ok(app.calls.every(call => call.host !== 'api.github.com'));
}
for (const key of ['memberId', 'userId', 'role', 'isAdmin', 'amountCents', 'status']) {
  const app = fixture(); assert.equal((await app.post('/register', { ...registerBody(), [key]: otherMemberId })).status, 400);
  assert.equal(app.calls.length, 0, 'Unknown or forged identity/payment fields are rejected before contacting private services.');
}
for (const route of ['/payments', '/payment', '/reverse-payment', '/participants', '/admin', '/register?memberId=' + otherMemberId]) {
  const app = fixture(); const response = await app.post(route, registerBody());
  assert.ok([400, 404].includes(response.status)); assert.equal(app.writeCount(), 0);
}
{
  const app = fixture({ noParticipation: true });
  const summary = await (await app.request('/participation?eventKey=' + privateKey)).json();
  assert.equal(summary.terms, null); assert.equal(summary.canRegister, false);
  assert.equal((await app.post('/register', registerBody())).status, 409); assert.equal(app.writeCount(), 0);
}
{
  const app = fixture({ writeEnabled: false });
  assert.equal((await app.post('/register', registerBody())).status, 503);
  assert.equal((await app.request('/participation?eventKey=' + privateKey)).status, 200);
  assert.equal(app.writeCount(), 0, 'Missing write configuration does not fall back to another token.');
}

// Public and all explicitly permitted private audiences may register for dated non-holiday events.
for (const eventKey of [publicKey, privateKey, codirKey, trainingKey]) {
  const app = fixture();
  const response = await app.post('/register', registerBody(eventKey)); assert.equal(response.status, 200);
  const body = await response.json(); assert.equal(body.ownRegistration.status, 'registered');
  const saved = app.read(PRIVATE_CLUB_PARTICIPATION_PATH);
  assert.equal(saved.registrations[0].memberId, memberId, 'Never use Auth subject or user_metadata.memberId as roster identity.');
  assert.equal(saved.registrations[0].eventKey, eventKey); assert.equal(saved.ledger.length, 0);
  assert.equal(app.writeCount(), 4, 'One blob, tree, commit and non-forced ref update form one atomic publication.');
  const count = app.writeCount(); assert.equal((await app.post('/register', registerBody(eventKey))).status, 200); assert.equal(app.writeCount(), count);
}
for (const overrides of [
  { diplomas: [{ ...diploma, grantsTrainingAccess: false }] },
  { members: [{ ...member, diplomaIds: [] }] },
  { members: [{ ...member, diplomaIds: [uid(98)] }] },
]) {
  const app = fixture(overrides); assert.equal((await app.post('/register', registerBody(trainingKey))).status, 403); assert.equal(app.writeCount(), 0);
}
{
  const app = fixture({ members: [{ ...member, calendarCordir: false, diplomaIds: [], role: 'admin', level: 'entraîneur' }] });
  assert.equal((await app.post('/register', registerBody(codirKey))).status, 403);
  assert.equal((await app.post('/register', registerBody(trainingKey))).status, 403);
  assert.equal((await app.post('/register', registerBody(privateKey))).status, 200, 'A descriptive admin role never replaces explicit audience grants.');
}
for (const eventOverrides of [{ date: '2000-01-01' }, { date: '', startTime: '', endTime: '' }, { calendarCategory: 'ferie' }]) {
  const app = fixture({ events: [{ ...privateEvents[0], ...eventOverrides }] });
  assert.equal((await app.post('/register', registerBody())).status, 409); assert.equal(app.writeCount(), 0);
  assert.equal((await (await app.request('/participation?eventKey=' + privateKey)).json()).canRegister, false);
}
for (const eventKey of [`private:${uid(99)}`, 'public:missing-event']) {
  const app = fixture(); assert.equal((await app.post('/register', registerBody(eventKey))).status, 403); assert.equal(app.writeCount(), 0);
}
for (const payload of [{ ...registerBody(), expectedTerms: undefined }, { ...registerBody(), expectedTerms: { totalCents: 1, depositCents: 2 } }, { ...registerBody(), requestId: 'not-a-uuid' }, { ...registerBody(), eventKey: 'private:../../members' }]) {
  const app = fixture(); assert.equal((await app.post('/register', payload)).status, 400); assert.equal(app.writeCount(), 0);
}

// The accepted tariff is immutable per cycle; stale offers must be reviewed before a new registration.
{
  const app = fixture();
  let response = await app.request('/participation?eventKey=' + privateKey); assert.deepEqual((await response.json()).terms, { ...expectedTerms, currency: 'EUR' });
  const changedTerms = { totalCents: 15000, depositCents: 3000 };
  app.updateData({ participation: saveParticipationSettings(app.read(PRIVATE_CLUB_PARTICIPATION_PATH), { eventKey: privateKey, enabled: true, ...changedTerms, currency: 'EUR', updatedAt: '' }) });
  assert.equal((await app.post('/register', registerBody())).status, 409); assert.equal(app.writeCount(), 0);
  response = await app.post('/register', registerBody(privateKey, uid(102), changedTerms)); assert.equal(response.status, 200);
  const successful = await response.json(); assert.equal(successful.ownRegistration.totalCents, 15000);
  const writes = app.writeCount();
  app.updateData({ participation: saveParticipationSettings(app.read(PRIVATE_CLUB_PARTICIPATION_PATH), { eventKey: privateKey, enabled: true, ...expectedTerms, currency: 'EUR', updatedAt: '' }) });
  response = await app.post('/register', registerBody(privateKey, uid(102), changedTerms)); assert.equal(response.status, 200);
  const replay = await response.json(); assert.equal(replay.ownRegistration.totalCents, 15000); assert.equal(replay.terms.totalCents, expectedTerms.totalCents); assert.equal(app.writeCount(), writes);
  assert.equal((await app.post('/register', registerBody(privateKey, uid(102), expectedTerms))).status, 409);
}

// Cancellation cannot target another member or a later cycle; history remains private and intact.
{
  const preexisting = registerOwnParticipation(initialParticipation(), { ...registerBody(publicKey, uid(201)), memberId: otherMemberId }, '2020-01-01T12:00:00Z');
  const app = fixture({ participation: preexisting.state });
  const first = await (await app.post('/register', registerBody())).json(), registrationId = first.ownRegistration.id;
  const forged = { eventKey: publicKey, registrationId: preexisting.registrationId, cycle: 1, requestId: uid(202) };
  assert.equal((await app.post('/cancel', forged)).status, 409);
  const cancellation = { eventKey: privateKey, registrationId, cycle: 1, requestId: uid(203) };
  assert.equal((await app.post('/cancel', cancellation)).status, 200);
  const secondResponse = await app.post('/register', registerBody(privateKey, uid(204))); assert.equal(secondResponse.status, 200);
  const second = await secondResponse.json(); assert.equal(second.ownRegistration.id, registrationId); assert.equal(second.ownRegistration.cycle, 2);
  const before = app.writeCount();
  const replay = await app.post('/cancel', cancellation); assert.equal(replay.status, 200); assert.equal((await replay.json()).ownRegistration.status, 'registered'); assert.equal(app.writeCount(), before);
  assert.equal((await app.post('/cancel', { ...cancellation, requestId: uid(205) })).status, 409);
  const mine = await (await app.request('/my-participations')).json(); assert.equal(mine.items.length, 1); assert.equal(mine.items[0].eventKey, privateKey);
  assert.equal(JSON.stringify(mine).includes(preexisting.registrationId), false); assert.equal(JSON.stringify(mine).includes('requestId'), false);
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations[0].cycles[0].status, 'registered', 'A forged cancellation never changes another member registration.');
  app.updateData({ events: privateEvents.map(event => event.audience === 'members' ? { ...event, audience: 'training' } : event), diplomas: [{ ...diploma, grantsTrainingAccess: false }] });
  const hidden = await (await app.request('/my-participations')).json(); assert.equal(hidden.items[0].event, null); assert.equal(hidden.items[0].summary.canCancel, false);
  assert.equal(JSON.stringify(hidden).includes('MEMBERS_EVENT_PRIVATE'), false, 'Revoked visibility never returns event details from historical registrations.');
  assert.equal((await app.post('/cancel', { ...cancellation, cycle: 2, requestId: uid(206) })).status, 403);
}

// Ambiguous network results retry safely. Git history protects simultaneous writes and revocations.
{
  const app = fixture({ dropPatchResponse: true });
  assert.equal((await app.post('/register', registerBody())).status, 503);
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 1);
  const writes = app.writeCount(); assert.equal((await app.post('/register', registerBody())).status, 200); assert.equal(app.writeCount(), writes);
}
for (const hook of ['afterCommit', 'beforeRef']) {
  const app = fixture(); let concurrentId;
  app.state[hook] = ({ read, updateData }) => {
    const added = registerOwnParticipation(read(PRIVATE_CLUB_PARTICIPATION_PATH), { ...registerBody(publicKey, uid(301)), memberId: otherMemberId });
    concurrentId = added.registrationId; updateData({ participation: added.state });
  };
  assert.equal((await app.post('/register', registerBody())).status, 409);
  let saved = app.read(PRIVATE_CLUB_PARTICIPATION_PATH); assert.equal(saved.registrations.length, 1); assert.equal(saved.registrations[0].id, concurrentId);
  assert.equal((await app.post('/register', registerBody())).status, 200);
  saved = app.read(PRIVATE_CLUB_PARTICIPATION_PATH); assert.equal(saved.registrations.length, 2); assert.ok(saved.registrations.some(item => item.id === concurrentId), 'A retry never overwrites the concurrent registration.');
}
{
  const app = fixture(); app.state.afterBlob = ({ updateData }) => updateData({ members: [{ ...member, calendarEnabled: false }, otherMember] });
  assert.equal((await app.post('/register', registerBody())).status, 409);
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 0);
  assert.equal((await app.post('/register', registerBody())).status, 403, 'Revocation in the same private repository wins the CAS race.');
}
{
  const app = fixture(); app.state.afterCommit = ({ advance }) => advance({ 'github-pages/content/site-settings.json': { ...publicDocument, events: [] } }, true);
  assert.equal((await app.post('/register', registerBody(publicKey))).status, 409);
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 0);
}
{
  const app = fixture(); app.state.afterBlob = () => { app.state.privateRepo = false; };
  assert.equal((await app.post('/register', registerBody())).status, 503);
  assert.equal(app.writeCount(), 1, 'No tree or ref may be written after privacy is revoked.');
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 0);
}
{
  const app = fixture();
  const results = await Promise.all([app.post('/register', registerBody(privateKey, uid(401))), app.post('/register', registerBody(publicKey, uid(402)))]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 1);
  const failed = results[0].status === 409 ? registerBody(privateKey, uid(401)) : registerBody(publicKey, uid(402));
  assert.equal((await app.post('/register', failed)).status, 200); assert.equal(app.read(PRIVATE_CLUB_PARTICIPATION_PATH).registrations.length, 2);
}
for (const overrides of [{ privateRepo: false }, { hasPages: true }, { archived: true }, { disabled: true }, { githubStatus: 403 }, { githubStatus: 429 }]) {
  const app = fixture(overrides); assert.equal((await app.post('/register', registerBody())).status, 503); assert.equal(app.writeCount(), 0);
}
{
  const app = fixture();
  assert.equal((await app.request('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(2050) })).status, 400);
  assert.equal((await app.request('/register')).status, 405);
  assert.equal((await app.request('/participation?eventKey=' + privateKey + '&eventKey=' + publicKey)).status, 400);
  assert.equal((await app.request('/register', { method: 'POST', headers: { Origin: 'https://other.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(registerBody()) })).status, 403);
  assert.equal(app.writeCount(), 0);
}
{
  const app = fixture();
  let pulled = 0, cancelled = false;
  const oversized = new ReadableStream({
    pull(controller) { pulled++; controller.enqueue(new Uint8Array(1024).fill(120)); },
    cancel() { cancelled = true; },
  });
  const response = await app.request('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: oversized, duplex: 'half' });
  assert.equal(response.status, 400);
  assert.equal(cancelled, true, 'An oversized streamed body is cancelled instead of read in full.');
  assert.ok(pulled <= 4, 'Body consumption remains bounded without Content-Length.');
  assert.equal(app.calls.length, 0, 'Oversized input never reaches authentication or GitHub.');
}
console.log('Member participation service: server-derived identity, audience/date rules, explicit tariff consent, own-only responses, no payment endpoints, exact-cycle retries, ambiguous commits, Git fast-forward conflicts, simultaneous writes and revocation passed. Synthetic fixtures only.');
