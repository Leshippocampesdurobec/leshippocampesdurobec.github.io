import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  GitHubPrivateClubClient, PrivateClubError, PRIVATE_CLUB_REPOSITORY,
  PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_DIPLOMAS_PATH, PRIVATE_CLUB_ROLES_PATH,
  validatePrivateMember, validatePrivateDiploma, validatePrivateRole,
  validatePrivateMemberImport, matchesMemberRoles, getMemberCalendarAccess,
} from '../lib/github-private-club.ts';

// Every record is fictional. This stateful Git substitute makes no network requests.
const token = 'github_pat_' + 'fictionalroles'.repeat(6);
const uuid = value => value.toString(16).padStart(8, '0') + '-1111-4111-8111-000000000001';
const sha = value => value.toString(16).padStart(40, '0');
const repo = `/repos/${PRIVATE_CLUB_REPOSITORY}`;
const json = value => JSON.stringify(value);
const response = (value, status = 200) => new Response(json(value), { status, headers: { 'Content-Type': 'application/json' } });
const roleA = validatePrivateRole({ id: uuid(101), name: 'Président', description: 'Rôle fictif A.', order: 10 });
const roleB = validatePrivateRole({ id: uuid(102), name: 'Trésorier', description: 'Rôle fictif B.', order: 20 });
const roleC = validatePrivateRole({ id: uuid(103), name: 'Référent', description: '', order: 30 });
const diploma = validatePrivateDiploma({ id: uuid(201), name: 'Diplôme fictif', grantsTrainingAccess: true });
const member = validatePrivateMember({ id: uuid(1), firstName: 'Camille', lastName: 'Exemple', email: 'fiction@example.invalid', status: 'active', notes: 'Fiche fictive privée.', role: 'member' });
const second = validatePrivateMember({ ...member, id: uuid(2), firstName: 'Robin', email: 'seconde@example.invalid' });
const third = validatePrivateMember({ ...member, id: uuid(3), firstName: 'Zoé', email: 'troisieme@example.invalid', archived: true });
const memberRegister = members => ({ version: 2, members: members.map(({ roleIds: _roleIds, ...stored }) => stored) });
const roleRegister = (roles, assignments = []) => ({ version: 1, roles, assignments });
const assignment = (person, roles) => ({ memberId: person.id, roleIds: roles.map(role => role.id) });

function backend(options = {}) {
  const calls = [], blobs = new Map(), trees = new Map(), commits = new Map();
  let next = 1000, head = sha(1), currentTree = sha(2);
  let privateRepo = true, canWrite = true, hasPages = false;
  const blob = content => {
    const bytes = Buffer.from(content);
    const digest = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    blobs.set(digest, bytes);
    return { sha: digest, type: 'blob', mode: '100644', size: bytes.length };
  };
  const entries = [{ path: 'README.md', ...blob('Fictional private repository') }];
  if (!options.empty) entries.push({ path: PRIVATE_CLUB_MEMBERS_PATH, ...blob(json(memberRegister(options.members ?? [member]))) });
  if (options.diplomas) entries.push({ path: PRIVATE_CLUB_DIPLOMAS_PATH, ...blob(json({ version: 1, diplomas: options.diplomas })) });
  if (options.roles || options.rawRoleRegister) entries.push({ path: PRIVATE_CLUB_ROLES_PATH, ...blob(json(options.rawRoleRegister ?? roleRegister(options.roles, options.assignments))) });
  trees.set(currentTree, entries); commits.set(head, { tree: currentTree });
  const changeFile = (path, content) => {
    currentTree = sha(++next);
    trees.set(currentTree, [...trees.get(commits.get(head).tree).filter(item => item.path !== path), { path, ...blob(typeof content === 'string' ? content : json(content)) }]);
    head = sha(++next); commits.set(head, { tree: currentTree });
  };
  const fetcher = async (url, request) => {
    assert.ok(String(url).startsWith('https://api.github.com/'));
    assert.equal(request.headers.Authorization, `Bearer ${token}`);
    assert.equal(request.credentials, 'omit'); assert.equal(request.cache, 'no-store');
    assert.equal(request.redirect, 'error'); assert.equal(request.referrerPolicy, 'no-referrer');
    const path = new URL(url).pathname, method = request.method;
    const body = request.body ? JSON.parse(request.body) : undefined;
    if (path.startsWith(repo + '/')) assert.deepEqual({ path: calls.at(-1)?.path, method: calls.at(-1)?.method }, { path: repo, method: 'GET' }, 'Every content request follows a fresh repository privacy and permission check.');
    calls.push({ path, method, body });
    if (path === '/user') return response({ login: 'Leshippocampesdurobec' });
    assert.ok(path.startsWith(repo), 'No role operation may request a public or unrelated repository.');
    if (path === repo) return response({ full_name: PRIVATE_CLUB_REPOSITORY, private: privateRepo, visibility: privateRepo ? 'private' : 'public', has_pages: hasPages, permissions: { push: canWrite } });
    if (method === 'GET' && path.endsWith('/git/ref/heads/main')) return response({ object: { type: 'commit', sha: head } });
    if (method === 'GET' && path.includes('/git/commits/')) return response({ tree: { sha: commits.get(path.split('/').at(-1)).tree } });
    if (method === 'GET' && path.includes('/git/trees/')) return response({ truncated: false, tree: trees.get(path.split('/').at(-1)) });
    if (method === 'GET' && path.includes('/git/blobs/')) {
      const bytes = blobs.get(path.split('/').at(-1));
      return response({ encoding: 'base64', content: bytes.toString('base64'), size: bytes.length });
    }
    if (method === 'POST' && path.endsWith('/git/trees')) {
      const entries = [...trees.get(body.base_tree)];
      for (const entry of body.tree) {
        assert.equal(entry.mode, '100644'); assert.equal(entry.type, 'blob');
        assert.ok([PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_DIPLOMAS_PATH, PRIVATE_CLUB_ROLES_PATH].includes(entry.path));
        const index = entries.findIndex(item => item.path === entry.path);
        const changed = { path: entry.path, ...blob(entry.content) };
        if (index < 0) entries.push(changed); else entries[index] = changed;
      }
      const treeSha = sha(++next); trees.set(treeSha, entries);
      if (options.revokeAfterTree) canWrite = false;
      return response({ sha: treeSha }, 201);
    }
    if (method === 'POST' && path.endsWith('/git/commits')) {
      assert.ok(!body.message.includes(member.firstName) && !body.message.includes(member.lastName) && !body.message.includes(roleA.name), 'Commit messages must not copy personal fields or private role details.');
      const commitSha = sha(++next); commits.set(commitSha, { tree: body.tree, parent: body.parents[0] });
      return response({ sha: commitSha }, 201);
    }
    if (method === 'PATCH' && path.endsWith('/git/refs/heads/main')) {
      assert.equal(body.force, false, 'Concurrent changes must never be overwritten.');
      if (options.race) return response({ message: 'Conflict in fictional backend' }, 422);
      assert.equal(commits.get(body.sha).parent, head);
      head = body.sha; return response({ object: { sha: head } });
    }
    throw new Error(`Unexpected fictional endpoint: ${method} ${path}`);
  };
  const bytes = path => blobs.get(trees.get(commits.get(head).tree).find(entry => entry.path === path)?.sha);
  return {
    fetcher, calls, changeFile, head: () => head, bytes,
    data: path => bytes(path) ? JSON.parse(bytes(path).toString()) : undefined,
    writes: () => calls.filter(call => call.method !== 'GET'),
    setPrivate: value => { privateRepo = value; }, setWrite: value => { canWrite = value; }, setPages: value => { hasPages = value; },
  };
}
async function setup(options) {
  const api = backend(options), client = new GitHubPrivateClubClient(token, api.fetcher);
  return { api, client, snapshot: await client.load() };
}
function legacyMemberShape(api) {
  const register = api.data(PRIVATE_CLUB_MEMBERS_PATH);
  assert.equal(register.version, 2);
  for (const stored of register.members) assert.equal(Object.hasOwn(stored, 'roleIds'), false, 'Persisted members must remain compatible with the deployed authentication service.');
}
function memberWithoutUpdate(person) { const { updatedAt: _updatedAt, roleIds: _roleIds, ...rest } = person; return rest; }
function assertOneCommit(api, start, paths) {
  const writes = api.writes().slice(start);
  assert.equal(writes.filter(call => call.method === 'PATCH').length, 1);
  assert.deepEqual(writes.find(call => call.path.endsWith('/git/trees')).body.tree.map(file => file.path).sort(), paths.sort());
}

assert.deepEqual(validatePrivateMember({ id: uuid(10), firstName: 'Ancien', lastName: 'Exemple', role: 'admin' }).roleIds, [], 'Legacy account descriptions do not create team roles.');
assert.equal(validatePrivateRole({ ...roleA, name: '  Président   du club  ' }).name, 'Président du club');
for (const order of [-1, 10000, 1.5, '2', null, NaN, Infinity]) assert.throws(() => validatePrivateRole({ ...roleA, order }), /ordre/);
assert.equal(validatePrivateRole({ ...roleA, order: 0 }).order, 0);
assert.equal(validatePrivateRole({ ...roleA, order: 9999 }).order, 9999);
for (const extra of [{ grantsTrainingAccess: true }, { admin: true }, { memberIds: [member.id] }]) assert.throws(() => validatePrivateRole({ ...roleA, ...extra }), /champ/);
assert.throws(() => validatePrivateRole({ ...roleA, name: ' ' }), /nom du rôle/);
assert.throws(() => validatePrivateRole({ ...roleA, id: '../role' }), /identifiant/);
assert.throws(() => validatePrivateMember({ ...member, roleIds: ['Président'] }), /identifiant/);
assert.throws(() => validatePrivateMember({ ...member, roleIds: Array(51).fill(roleA.id) }), /50 rôles/);
assert.deepEqual(validatePrivateMember({ ...member, roleIds: [roleA.id, roleA.id] }).roleIds, [roleA.id]);
assert.equal(matchesMemberRoles({ roleIds: [roleA.id] }, []), true);
assert.equal(matchesMemberRoles({ roleIds: [roleA.id] }, [roleA.id, roleB.id]), true);
assert.equal(matchesMemberRoles({ roleIds: [roleA.id] }, [roleA.id, roleB.id], 'all'), false);
assert.equal(matchesMemberRoles({ roleIds: [roleA.id, roleB.id] }, [roleA.id, roleB.id], 'all'), true);
assert.equal(matchesMemberRoles({}, [roleA.id]), false);
assert.throws(() => matchesMemberRoles(member, [roleA.id], 'invalid'), /filtre de rôles/);

{
  const { api, client, snapshot } = await setup();
  assert.deepEqual(snapshot.roles, []); assert.deepEqual(snapshot.members[0].roleIds, []);
  const start = api.writes().length;
  await client.saveRole(roleA, snapshot);
  assertOneCommit(api, start, [PRIVATE_CLUB_ROLES_PATH]);
  const fresh = await client.load();
  assert.equal(fresh.roles[0].name, roleA.name); assert.ok(fresh.roles[0].updatedAt);
  assert.deepEqual(api.data(PRIVATE_CLUB_ROLES_PATH).assignments, []);
  assert.deepEqual(fresh.members[0].roleIds, []);
  const duplicateCount = api.writes().length;
  await assert.rejects(() => client.saveRole({ ...roleB, name: '  PRESIDENT  ' }, fresh), /existe déjà/);
  assert.equal(api.writes().length, duplicateCount);
  await client.saveRole({ ...fresh.roles[0], name: 'Présidence', order: 2 }, fresh);
  assert.equal((await client.load()).roles[0].id, roleA.id);
  legacyMemberShape(api);
}
{
  const { api, client, snapshot } = await setup();
  const changed = { ...snapshot.members[0], roleIds: [roleA.id, roleB.id], diplomaIds: [diploma.id] };
  const start = api.writes().length;
  await client.saveMember(changed, snapshot, [diploma], [roleA, roleB]);
  assertOneCommit(api, start, [PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_DIPLOMAS_PATH, PRIVATE_CLUB_ROLES_PATH]);
  const fresh = await client.load();
  assert.deepEqual(fresh.members[0].roleIds, [roleA.id, roleB.id]);
  assert.deepEqual(fresh.members[0].diplomaIds, [diploma.id]);
  assert.deepEqual(api.data(PRIVATE_CLUB_ROLES_PATH).assignments, [assignment(member, [roleA, roleB])]);
  legacyMemberShape(api);
  assert.deepEqual(getMemberCalendarAccess(fresh.members[0], fresh.diplomas), { members: false, cordir: false, training: false });
  const roleSha = fresh.fileShas[PRIVATE_CLUB_ROLES_PATH];
  await client.saveMember({ ...fresh.members[0], phone: 'Téléphone fictif' }, fresh);
  const edited = await client.load();
  assert.equal(edited.fileShas[PRIVATE_CLUB_ROLES_PATH], roleSha, 'An unrelated member edit must not rewrite assignments.');
  assert.deepEqual(edited.members[0].roleIds, [roleA.id, roleB.id]);
  await client.saveMember({ ...edited.members[0], roleIds: [] }, edited);
  assert.deepEqual((await client.load()).members[0].roleIds, []);
  assert.deepEqual(api.data(PRIVATE_CLUB_ROLES_PATH).assignments, []);
  legacyMemberShape(api);
}
{
  const authorized = { ...member, calendarEnabled: true, calendarCordir: true, calendarUserId: uuid(301), diplomaIds: [diploma.id] };
  const { api, client, snapshot } = await setup({ members: [authorized, second, third], diplomas: [diploma], roles: [roleA, roleB, roleC], assignments: [assignment(member, [roleC]), assignment(third, [roleA])] });
  const before = snapshot.members.map(memberWithoutUpdate), rights = getMemberCalendarAccess(snapshot.members[0], snapshot.diplomas);
  const start = api.writes().length;
  const result = await client.assignRoles([member.id, second.id], [roleA.id, roleB.id], 'add', snapshot);
  assert.equal(result.changed, true); assert.equal(result.updatedMembers, 2);
  assertOneCommit(api, start, [PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_ROLES_PATH]);
  const assigned = await client.load();
  assert.deepEqual(assigned.members.map(person => person.roleIds), [[roleC.id, roleA.id, roleB.id], [roleA.id, roleB.id], [roleA.id]]);
  assert.deepEqual(assigned.members.map(memberWithoutUpdate), before, 'Only role assignments and their modification timestamps may change.');
  assert.deepEqual(getMemberCalendarAccess(assigned.members[0], assigned.diplomas), rights);
  const noOpCount = api.writes().length;
  const noOp = await client.assignRoles([member.id, second.id], [roleA.id], 'add', assigned);
  assert.equal(noOp.changed, false); assert.equal(noOp.updatedMembers, 0); assert.equal(api.writes().length, noOpCount);
  await client.assignRoles([member.id], [roleA.id], 'remove', assigned);
  const removed = await client.load();
  assert.deepEqual(removed.members[0].roleIds, [roleC.id, roleB.id]);
  assert.deepEqual(removed.members[1].roleIds, [roleA.id, roleB.id]);
  const deletionStart = api.writes().length;
  await client.deleteRole(roleA.id, removed);
  assertOneCommit(api, deletionStart, [PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_ROLES_PATH]);
  const deleted = await client.load();
  assert.deepEqual(deleted.roles.map(role => role.id), [roleB.id, roleC.id]);
  assert.deepEqual(deleted.members.map(person => person.roleIds), [[roleC.id, roleB.id], [roleB.id], []]);
  assert.deepEqual(deleted.members.map(memberWithoutUpdate), before);
  assert.equal(deleted.members[2].archived, true);
  legacyMemberShape(api);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA, roleB, roleC], assignments: [assignment(member, [roleA, roleC])] });
  const rosterSha = snapshot.fileShas[PRIVATE_CLUB_MEMBERS_PATH];
  await client.reorderRoles([roleC.id, roleA.id, roleB.id], snapshot);
  const fresh = await client.load();
  assert.deepEqual(fresh.roles.map(role => [role.id, role.order]), [[roleC.id, 0], [roleA.id, 1], [roleB.id, 2]]);
  assert.equal(fresh.fileShas[PRIVATE_CLUB_MEMBERS_PATH], rosterSha);
  assert.deepEqual(fresh.members[0].roleIds, [roleA.id, roleC.id]);
  const noOpCount = api.writes().length;
  await client.reorderRoles([roleC.id, roleA.id, roleB.id], fresh);
  assert.equal(api.writes().length, noOpCount);
  for (const ids of [[roleA.id], [roleA.id, roleA.id, roleC.id], [roleA.id, roleB.id, uuid(999)]]) await assert.rejects(() => client.reorderRoles(ids, fresh), /catalogue|une seule fois/);
  assert.equal(api.writes().length, noOpCount);
  await client.saveRole({ ...fresh.roles[1], name: 'Responsable du club' }, fresh);
  assert.deepEqual((await client.load()).members[0].roleIds, [roleA.id, roleC.id]);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA] });
  for (const operation of [
    () => client.assignRoles([uuid(999)], [roleA.id], 'add', snapshot),
    () => client.assignRoles([member.id], [roleB.id], 'add', snapshot),
    () => client.assignRoles([], [roleA.id], 'add', snapshot),
    () => client.assignRoles([member.id], [], 'add', snapshot),
    () => client.assignRoles([member.id], [roleA.id], 'invalid', snapshot),
    () => client.saveMember({ ...snapshot.members[0], roleIds: [roleB.id] }, snapshot),
    () => client.deleteRole(roleB.id, snapshot),
  ]) await assert.rejects(operation, error => error instanceof PrivateClubError && error.code === 'validation');
  assert.equal(api.writes().length, 0);
}
for (const rawRoleRegister of [
  roleRegister([roleA, { ...roleB, name: '  president ' }]),
  roleRegister([roleA], [{ memberId: uuid(999), roleIds: [roleA.id] }]),
  roleRegister([roleA], [{ memberId: member.id, roleIds: [roleB.id] }]),
  roleRegister([roleA], [assignment(member, [roleA]), assignment(member, [roleA])]),
  { ...roleRegister([roleA]), assignments: null },
  { ...roleRegister([roleA]), version: 2 },
]) {
  const api = backend({ rawRoleRegister });
  await assert.rejects(() => new GitHubPrivateClubClient(token, api.fetcher).load());
  assert.equal(api.writes().length, 0);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA], assignments: [assignment(member, [roleA])] });
  const roleSha = snapshot.fileShas[PRIVATE_CLUB_ROLES_PATH];
  await client.archiveMember(member.id, true, snapshot);
  const archived = await client.load();
  assert.deepEqual(archived.members[0].roleIds, [roleA.id]);
  assert.equal(archived.fileShas[PRIVATE_CLUB_ROLES_PATH], roleSha, 'Archiving retains role history; the public projection decides visibility.');
  legacyMemberShape(api);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA], assignments: [assignment(member, [roleA])], diplomas: [diploma] });
  const roleSha = snapshot.fileShas[PRIVATE_CLUB_ROLES_PATH];
  await client.assignDiplomas([member.id], [diploma.id], 'add', snapshot);
  const fresh = await client.load();
  assert.deepEqual(fresh.members[0].roleIds, [roleA.id]);
  assert.equal(fresh.fileShas[PRIVATE_CLUB_ROLES_PATH], roleSha);
  await client.deleteDiploma(diploma.id, fresh);
  assert.deepEqual((await client.load()).members[0].roleIds, [roleA.id]);
  legacyMemberShape(api);
  assert.throws(() => validatePrivateMemberImport({ version: 1, members: [{ ...second, roleIds: [roleA.id] }], diplomas: [] }), /import ne peut pas attribuer de rôle/);
  await client.importMembers({ version: 1, members: [member, { ...second, role: 'admin' }], diplomas: [] }, await client.load());
  const imported = await client.load();
  assert.deepEqual(imported.members[0].roleIds, [roleA.id]);
  assert.deepEqual(imported.members[1].roleIds, [], 'Legacy role labels in an import must not publish a team member.');
  assert.equal(imported.fileShas[PRIVATE_CLUB_ROLES_PATH], roleSha);
  legacyMemberShape(api);
}
for (const operation of [
  (client, snapshot) => client.saveRole(roleB, snapshot),
  (client, snapshot) => client.deleteRole(roleA.id, snapshot),
  (client, snapshot) => client.assignRoles([member.id], [roleA.id], 'add', snapshot),
  (client, snapshot) => client.reorderRoles([roleA.id], snapshot),
  (client, snapshot) => client.saveMember({ ...snapshot.members[0], roleIds: [roleA.id] }, snapshot),
]) {
  const { api, client, snapshot } = await setup({ roles: [roleA] });
  api.changeFile(PRIVATE_CLUB_ROLES_PATH, roleRegister([{ ...roleA, name: 'Rôle modifié ailleurs' }]));
  await assert.rejects(() => operation(client, snapshot), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0, 'Stale catalogues must be rejected before any write.');
}
for (const operation of [
  (client, snapshot) => client.deleteRole(roleA.id, snapshot),
  (client, snapshot) => client.assignRoles([member.id], [roleA.id], 'add', snapshot),
]) {
  const { api, client, snapshot } = await setup({ roles: [roleA] });
  api.changeFile(PRIVATE_CLUB_MEMBERS_PATH, memberRegister([{ ...member, phone: 'Modifié ailleurs' }]));
  await assert.rejects(() => operation(client, snapshot), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA] });
  let start = api.calls.length;
  await client.assertTeamSourceCurrent(snapshot);
  assert.equal(api.calls.slice(start).some(call => call.path.includes('/git/blobs/')), false, 'The publication guard must compare hashes without re-reading private dossier blobs.');
  api.changeFile('README.md', 'Unrelated change');
  await client.assertTeamSourceCurrent(snapshot);
  api.changeFile(PRIVATE_CLUB_MEMBERS_PATH, memberRegister([{ ...member, firstName: 'Modifié' }]));
  await assert.rejects(() => client.assertTeamSourceCurrent(snapshot), error => error.code === 'conflict');
  const fresh = await client.load();
  api.changeFile(PRIVATE_CLUB_ROLES_PATH, roleRegister([{ ...roleA, order: 1 }]));
  await assert.rejects(() => client.assertTeamSourceCurrent(fresh), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0);
  start = api.calls.length; client.destroy();
  await assert.rejects(() => client.assertTeamSourceCurrent(fresh), error => error.code === 'authentication');
  assert.equal(api.calls.length, start);
}
for (const revoke of [api => api.setPrivate(false), api => api.setWrite(false), api => api.setPages(true)]) {
  const { api, client, snapshot } = await setup({ roles: [roleA] });
  revoke(api);
  await assert.rejects(() => client.assignRoles([member.id], [roleA.id], 'add', snapshot), error => ['permission', 'privacy'].includes(error.code));
  await assert.rejects(() => client.assertTeamSourceCurrent(snapshot), error => ['permission', 'privacy'].includes(error.code));
  assert.equal(api.writes().length, 0);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA], revokeAfterTree: true });
  await assert.rejects(() => client.assignRoles([member.id], [roleA.id], 'add', snapshot), error => error.code === 'permission');
  assert.equal(api.head(), snapshot.headSha); assert.equal(api.writes().some(call => call.method === 'PATCH'), false);
}
{
  const { api, client, snapshot } = await setup({ roles: [roleA], race: true });
  await assert.rejects(() => client.assignRoles([member.id], [roleA.id], 'add', snapshot), error => error.code === 'conflict');
  assert.equal(api.head(), snapshot.headSha);
  assert.deepEqual(api.data(PRIVATE_CLUB_ROLES_PATH).assignments, []);
  assert.equal(api.writes().at(-1).body.force, false);
}

console.log('Club roles: catalogue, ordered/multiple assignments, atomic edits/removals, legacy member schema, independent permissions, imports, publication source guards and concurrent writes passed. Fictional data; no network.');
