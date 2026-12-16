import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  GitHubPrivateClubClient, PrivateClubError, PRIVATE_CLUB_REPOSITORY,
  PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_DOCUMENTS_PATH, PRIVATE_CLUB_DIPLOMAS_PATH, PRIVATE_CLUB_CALENDAR_PATH, PRIVATE_CLUB_PARTICIPATION_PATH, PRIVATE_CLUB_MAX_FILE_BYTES,
  validatePrivateMember, validatePrivateDocument, validatePrivateFile, validatePrivateDiploma,
  validatePrivateMemberImport, previewPrivateMemberImport, matchesMemberDiplomas, validatePrivateCalendarEvent, getMemberCalendarAccess,
} from '../lib/github-private-club.ts';
import { emptyClubParticipation, saveParticipationSettings, registerOwnParticipation, cancelOwnParticipation, getRegistrationCycleSummary } from '../lib/club-participation.ts';

// Fictional records and an in-memory Git implementation. No network or real data.
const token = 'github_pat_' + 'testonly'.repeat(8);
const sha = n => n.toString(16).padStart(40, '0');
const memberId = '11111111-1111-4111-8111-111111111111';
const documentId = '22222222-2222-4222-8222-222222222222';
const filePath = `club/files/${documentId}.png`;
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1cAAAAASUVORK5CYII=';
const pngBytes = Buffer.from(png, 'base64');
const member = validatePrivateMember({ id: memberId, firstName: 'Élodie', lastName: 'Exemple', email: 'exemple@example.invalid', season: '2026–2027', groups: ['Apnée'], notes: 'Dossier fictif de vérification.' });
const document = validatePrivateDocument({ id: documentId, title: 'Document fictif', category: 'Adhésion', memberId, season: '2026–2027', description: 'Fichier de vérification.', filename: 'fiche.png', filePath, mimeType: 'image/png', size: pngBytes.length });
const serialize = (key, records, version = 1) => JSON.stringify({ version, [key]: records });
const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function backend(options = {}) {
  const calls = [], blobs = new Map(), trees = new Map(), commits = new Map();
  let privateRepo = options.privateRepo ?? true, hasPages = options.hasPages ?? false;
  let counter = 1000, refReads = 0, head = sha(1), nextTree = sha(2);
  const blob = content => {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const digest = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    blobs.set(digest, bytes); return { sha: digest, size: bytes.length, mode: '100644', type: 'blob' };
  };
  const entries = [{ path: 'README.md', ...blob('Private test repository') }];
  if (!options.empty) entries.push({ path: PRIVATE_CLUB_MEMBERS_PATH, ...blob(serialize('members', options.members ?? [member], options.memberVersion ?? 1)) });
  if (options.diplomas) entries.push({ path: PRIVATE_CLUB_DIPLOMAS_PATH, ...blob(serialize('diplomas', options.diplomas)) });
  if (options.calendarEvents) entries.push({ path: PRIVATE_CLUB_CALENDAR_PATH, ...blob(serialize('events', options.calendarEvents, options.calendarVersion ?? 1)) });
  if (options.participation) entries.push({ path: PRIVATE_CLUB_PARTICIPATION_PATH, ...blob(JSON.stringify(options.participation)) });
  if (options.withDocument) {
    entries.push({ path: PRIVATE_CLUB_DOCUMENTS_PATH, ...blob(serialize('documents', [document])) });
    entries.push({ path: filePath, ...blob(pngBytes) });
  }
  if (options.symlink) entries.push({ path: 'club/files/33333333-3333-4333-8333-333333333333.pdf', mode: '120000', type: 'blob', sha: sha(33), size: 30 });
  if (options.externalRef) entries.push({ path: 'club/data', mode: '160000', type: 'commit', sha: sha(34) });
  trees.set(nextTree, entries); commits.set(head, { tree: nextTree });
  function changeFile(path, contents) {
    const current = trees.get(commits.get(head).tree);
    nextTree = sha(++counter);
    trees.set(nextTree, [...current.filter(entry => entry.path !== path), { path, ...blob(contents) }]);
    head = sha(++counter); commits.set(head, { tree: nextTree });
  }
  const fetcher = async (url, request) => {
    assert.ok(String(url).startsWith('https://api.github.com/'));
    assert.ok(!String(url).includes(token));
    assert.equal(request.headers.Authorization, `Bearer ${options.token ?? token}`);
    assert.equal(request.credentials, 'omit'); assert.equal(request.cache, 'no-store');
    assert.equal(request.referrerPolicy, 'no-referrer'); assert.equal(request.redirect, 'error');
    const path = new URL(url).pathname, method = request.method;
    const body = request.body ? JSON.parse(request.body) : undefined;
    if (path.startsWith(`/repos/${PRIVATE_CLUB_REPOSITORY}/`)) {
      assert.equal(calls.at(-1)?.path, `/repos/${PRIVATE_CLUB_REPOSITORY}`, 'Every content request must follow a fresh privacy check.');
      assert.equal(calls.at(-1)?.method, 'GET');
    }
    calls.push({ path, method, body });
    if (options.errorStatus) return jsonResponse({ message: `Private server detail ${token}` }, options.errorStatus);
    if (path === '/user') return jsonResponse({ login: options.login ?? 'Leshippocampesdurobec', avatar_url: 'https://avatars.githubusercontent.com/u/1' });
    assert.ok(path.startsWith(`/repos/${PRIVATE_CLUB_REPOSITORY}`), 'A request escaped the private repository.');
    if (path === `/repos/${PRIVATE_CLUB_REPOSITORY}`) return jsonResponse({ full_name: PRIVATE_CLUB_REPOSITORY, private: privateRepo, visibility: privateRepo ? 'private' : 'public', has_pages: hasPages, ...(options.permissions === null ? {} : { permissions: options.permissions ?? { push: true } }) });
    if (method === 'GET' && path.endsWith('/git/ref/heads/main')) {
      refReads++;
      if (refReads === 2 && options.conflict) changeFile(PRIVATE_CLUB_MEMBERS_PATH, serialize('members', [{ ...member, phone: 'Changed elsewhere' }]));
      if (refReads === 2 && options.unrelated) changeFile('README.md', 'Unrelated update');
      return jsonResponse({ object: { type: 'commit', sha: head } });
    }
    if (method === 'GET' && /\/git\/commits\//.test(path)) return jsonResponse({ tree: { sha: commits.get(path.split('/').at(-1)).tree } });
    if (method === 'GET' && /\/git\/trees\//.test(path)) return jsonResponse({ truncated: false, tree: trees.get(path.split('/').at(-1)) });
    if (method === 'GET' && /\/git\/blobs\//.test(path)) {
      const bytes = blobs.get(path.split('/').at(-1));
      return jsonResponse({ encoding: 'base64', content: bytes.toString('base64'), size: options.badBlobSize ? bytes.length + 1 : bytes.length });
    }
    if (method === 'POST' && path.endsWith('/git/blobs')) {
      assert.equal(body.encoding, 'base64');
      const result = blob(Buffer.from(body.content, 'base64'));
      if (options.flipAfterUpload) privateRepo = false;
      return jsonResponse({ sha: result.sha }, 201);
    }
    if (method === 'POST' && path.endsWith('/git/trees')) {
      const base = trees.get(body.base_tree);
      const result = [...base];
      for (const entry of body.tree) {
        const index = result.findIndex(item => item.path === entry.path);
        const next = { path: entry.path, ...(entry.content === undefined ? { sha: entry.sha, mode: entry.mode, type: entry.type, size: blobs.get(entry.sha).length } : blob(entry.content)) };
        if (index < 0) result.push(next); else result[index] = next;
      }
      const treeSha = sha(++counter); trees.set(treeSha, result);
      return jsonResponse({ sha: treeSha }, 201);
    }
    if (method === 'POST' && path.endsWith('/git/commits')) {
      assert.ok(!body.message.includes(member.firstName) && !body.message.includes(member.lastName) && !body.message.includes(document.title), 'No personal data may enter a commit summary.');
      const commitSha = sha(++counter); commits.set(commitSha, { tree: body.tree, parent: body.parents[0] });
      return jsonResponse({ sha: commitSha }, 201);
    }
    if (method === 'PATCH' && path.endsWith('/git/refs/heads/main')) {
      assert.equal(body.force, false);
      if (options.race) return jsonResponse({ message: `Server detail ${token}` }, 422);
      assert.equal(commits.get(body.sha).parent, head);
      head = body.sha; return jsonResponse({ object: { sha: head } });
    }
    throw new Error(`Unexpected mock endpoint ${method} ${path}`);
  };
  return { calls, fetcher, changeFile, setPrivate: value => { privateRepo = value; }, writes: () => calls.filter(call => call.method !== 'GET'), head: () => head, bytes: path => blobs.get(trees.get(commits.get(head).tree).find(entry => entry.path === path)?.sha), latestTree: () => trees.get(commits.get(head).tree) };
}

assert.equal(member.firstName, 'Élodie');
assert.throws(() => validatePrivateMember({ ...member, url: 'https://example.invalid' }), /champ/);
assert.throws(() => validatePrivateMember({ ...member, id: '../private' }), /identifiant/);
assert.throws(() => validatePrivateMember({ ...member, caciExpiry: '2026-02-30' }), /date valide/);
assert.throws(() => validatePrivateMember({ ...member, updatedAt: '2026-02-30T12:00:00.000Z' }), /modification/);
assert.throws(() => validatePrivateMember({ ...member, role: 'superadmin' }), /statut/);
assert.throws(() => validatePrivateDocument({ ...document, visibility: 'public' }), /champ/);
assert.throws(() => validatePrivateDocument({ ...document, filename: '../dossier.png' }), /nom du fichier/);
assert.throws(() => validatePrivateDocument({ ...document, filePath: 'https://example.invalid/file.png' }), /dossier privé/);
assert.throws(() => validatePrivateDocument({ ...document, size: PRIVATE_CLUB_MAX_FILE_BYTES + 1 }), /5 Mio/);
assert.throws(() => validatePrivateDocument({ ...document, mimeType: 'text/html' }), /extension/);
assert.equal(validatePrivateFile(pngBytes, filePath), 'image/png');
assert.throws(() => validatePrivateFile(Buffer.from('<html>Not a PNG</html>'), filePath), /véritable/);
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
assert.equal(validatePrivateFile(pdf, filePath.replace('.png', '.pdf')), 'application/pdf');
assert.throws(() => validatePrivateFile(Buffer.from('%PDF-1.7 incomplete'), filePath.replace('.png', '.pdf')), /véritable/);

{
  const api = backend({ empty: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  assert.deepEqual(initial.members, []); assert.deepEqual(initial.documents, []); assert.deepEqual(initial.participation, emptyClubParticipation());
  const result = await client.saveMember(member, initial);
  assert.ok(result.url.startsWith(`https://github.com/${PRIVATE_CLUB_REPOSITORY}/commit/`));
  const loaded = await client.load();
  assert.equal(loaded.members[0].firstName, member.firstName);
  assert.equal(loaded.members[0].archived, false);
  await client.archiveMember(member.id, true, loaded);
  const archived = await client.load(); assert.equal(archived.members[0].archived, true);
  await client.archiveMember(member.id, false, archived);
  assert.equal((await client.load()).members[0].archived, false);
  client.destroy();
  const count = api.calls.length;
  await assert.rejects(() => client.load(), error => error.code === 'authentication');
  assert.equal(api.calls.length, count, 'Destroy must prevent all further credential transmission.');
}
{
  const api = backend({ unrelated: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await client.saveMember({ ...initial.members[0], phone: 'Test' }, initial);
  assert.equal(api.bytes('README.md').toString(), 'Unrelated update');
  assert.equal((await client.load()).members[0].phone, 'Test');
  assert.equal(api.writes().at(-1).body.force, false);
}
{
  const api = backend({ conflict: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await assert.rejects(() => client.saveMember({ ...member, phone: 'Test' }, initial), error => error instanceof PrivateClubError && error.code === 'conflict');
  assert.equal(api.writes().length, 0, 'Conflict must be detected before a private upload.');
}
{
  const api = backend({ race: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await assert.rejects(() => client.saveMember(member, initial), error => error.code === 'conflict' && !error.message.includes(token));
  assert.equal(api.head(), initial.headSha);
  assert.equal(api.writes().at(-1).body.force, false);
}
{
  const api = backend();
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await client.saveDocument(document, png, initial);
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1, 'File and document metadata must share a single branch update.');
  const loaded = await client.load();
  assert.equal(loaded.documents[0].title, document.title);
  const download = await client.downloadDocument(document.id, loaded);
  assert.equal(download.type, 'image/png');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pngBytes);
  await client.archiveDocument(document.id, true, loaded);
  const archived = await client.load(); assert.equal(archived.documents[0].archived, true);
  assert.equal(archived.fileShas[filePath], loaded.fileShas[filePath], 'Archiving must preserve file data.');
  await client.archiveDocument(document.id, false, archived);
  assert.equal((await client.load()).documents[0].archived, false);
}
{
  const api = backend();
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await assert.rejects(() => client.saveDocument(document, Buffer.from('invalid').toString('base64'), initial));
  assert.equal(api.writes().length, 0);
  await assert.rejects(() => client.saveDocument(document, null, initial), /Sélectionnez/);
  assert.equal(api.writes().length, 0);
}
{
  const api = backend({ withDocument: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  api.changeFile(PRIVATE_CLUB_DOCUMENTS_PATH, serialize('documents', [{ ...document, title: 'Modified elsewhere' }]));
  await assert.rejects(() => client.downloadDocument(document.id, initial), error => error.code === 'conflict');
  const fresh = await client.load();
  api.changeFile(filePath, Buffer.from(pngBytes).fill(0, 40, 44));
  await assert.rejects(() => client.downloadDocument(document.id, fresh), error => error.code === 'conflict');
}
for (const options of [{ privateRepo: false }, { hasPages: true }, { permissions: { push: false } }, { permissions: null, login: 'SomeoneElse' }, { symlink: true }, { externalRef: true }, { badBlobSize: true }]) {
  const api = backend(options);
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await assert.rejects(() => client.load()); assert.equal(api.writes().length, 0);
  if (options.privateRepo === false || options.hasPages) assert.ok(!api.calls.some(call => call.path.includes('/git/')), 'A public or published repository must never expose private content to the client.');
}
{
  const api = backend({ permissions: null });
  assert.equal((await new GitHubPrivateClubClient(token, api.fetcher).connect()).login, 'Leshippocampesdurobec');
}
{
  const classic = 'ghp_' + 'c'.repeat(36);
  const api = backend({ token: classic, login: 'AuthorizedCollaborator', permissions: { push: true } });
  const client = new GitHubPrivateClubClient(classic, api.fetcher);
  const snapshot = await client.load();
  await client.saveMember({ ...member, phone: 'Test collaborator' }, snapshot);
  assert.equal((await client.load()).members[0].phone, 'Test collaborator');
  const forbidden = backend({ token: classic, login: 'UnauthorizedCollaborator', permissions: { push: false } });
  await assert.rejects(() => new GitHubPrivateClubClient(classic, forbidden.fetcher).connect(), error => error.code === 'permission');
}
{
  const api = backend({ withDocument: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load(); api.setPrivate(false);
  const count = api.calls.length;
  await assert.rejects(() => client.downloadDocument(document.id, initial), error => error.code === 'privacy');
  await assert.rejects(() => client.saveMember(member, initial), error => error.code === 'privacy');
  assert.ok(api.calls.slice(count).every(call => call.path === `/repos/${PRIVATE_CLUB_REPOSITORY}`));
  assert.equal(api.writes().length, 0);
}
{
  const api = backend({ flipAfterUpload: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const initial = await client.load();
  await assert.rejects(() => client.saveDocument(document, png, initial), error => error.code === 'privacy');
  assert.equal(api.writes().length, 1, 'A visibility change during upload must stop further mutations.');
  assert.equal(api.head(), initial.headSha);
}
{
  const api = backend({ errorStatus: 401 });
  await assert.rejects(() => new GitHubPrivateClubClient(token, api.fetcher).connect(), error => error.code === 'authentication' && !error.message.includes(token));
}

const diplomaIdA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const diplomaIdB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const alternateDiplomaId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const memberIdB = '44444444-4444-4444-8444-444444444444';
const memberIdC = '55555555-5555-4555-8555-555555555555';
const memberIdD = '66666666-6666-4666-8666-666666666666';
const diplomaA = validatePrivateDiploma({ id: diplomaIdA, name: 'Diplôme fictif A', category: 'Apnée', description: 'Exemple sans valeur de certification.' });
const diplomaB = validatePrivateDiploma({ id: diplomaIdB, name: 'Diplôme fictif B', category: 'Autre' });

assert.deepEqual(validatePrivateMember({ id: memberId, firstName: 'Test', lastName: 'Fictif', level: 'Ancien niveau', training: ['Préparation fictive'] }).diplomaIds, [], 'Legacy levels and preparations must never invent a diploma.');
assert.throws(() => validatePrivateMember({ ...member, birthDate: '2000-02-30' }), /date valide/);
assert.throws(() => validatePrivateMember({ ...member, diplomaIds: ['../catalogue'] }), /identifiant/);
assert.throws(() => validatePrivateDiploma({ ...diplomaA, name: ' ' }), /obligatoire/);
assert.throws(() => validatePrivateDiploma({ ...diplomaA, permissions: 'admin' }), /champ/);
assert.deepEqual(validatePrivateMember({ ...member, diplomaIds: [diplomaIdA, diplomaIdA] }).diplomaIds, [diplomaIdA]);
assert.equal(matchesMemberDiplomas({ diplomaIds: [diplomaIdA, diplomaIdB] }, [diplomaIdA], 'any'), true);
assert.equal(matchesMemberDiplomas({ diplomaIds: [diplomaIdA] }, [diplomaIdA, diplomaIdB], 'any'), true);
assert.equal(matchesMemberDiplomas({ diplomaIds: [diplomaIdA] }, [diplomaIdA, diplomaIdB], 'all'), false);
assert.equal(matchesMemberDiplomas({ diplomaIds: [diplomaIdA, diplomaIdB] }, [diplomaIdA, diplomaIdB], 'all'), true);
assert.equal(matchesMemberDiplomas({ diplomaIds: [] }, [diplomaIdA], 'any'), false);
assert.equal(matchesMemberDiplomas({ diplomaIds: [] }, [], 'all'), true);

{
  const legacy = { id: memberId, firstName: 'Ancien', lastName: 'Fictif', level: 'Niveau non converti' };
  const api = backend({ members: [legacy], memberVersion: 1 });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const loaded = await client.load();
  assert.deepEqual(loaded.diplomas, []); assert.deepEqual(loaded.members[0].diplomaIds, []);
  assert.equal(loaded.members[0].level, legacy.level); assert.equal(loaded.members[0].birthDate, '');
  assert.equal(loaded.members[0].secondaryPhone, '');
  await client.saveMember(loaded.members[0], loaded);
  assert.equal(JSON.parse(api.bytes(PRIVATE_CLUB_MEMBERS_PATH)).version, 2);
  assert.equal((await client.load()).members[0].level, legacy.level);
}
{
  const api = backend({ empty: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await client.saveDiploma(diplomaA, await client.load());
  await client.saveDiploma(diplomaB, await client.load());
  await client.saveMember({ ...member, diplomaIds: [diplomaIdA, diplomaIdB] }, await client.load());
  const withDiplomas = await client.load();
  assert.deepEqual(withDiplomas.members[0].diplomaIds, [diplomaIdA, diplomaIdB]);
  await client.saveDiploma({ ...withDiplomas.diplomas[0], name: 'Libellé modifié' }, withDiplomas);
  const renamed = await client.load();
  assert.equal(renamed.diplomas[0].name, 'Libellé modifié');
  assert.deepEqual(renamed.members[0].diplomaIds, [diplomaIdA, diplomaIdB], 'Renaming a diploma preserves all assignments through its stable id.');
  await client.saveMember({ ...renamed.members[0], diplomaIds: [diplomaIdB] }, renamed);
  const fewer = await client.load();
  assert.deepEqual(fewer.members[0].diplomaIds, [diplomaIdB]);
  const writes = api.writes().length;
  await assert.rejects(() => client.saveMember({ ...fewer.members[0], diplomaIds: [alternateDiplomaId] }, fewer), /absent du catalogue/);
  await assert.rejects(() => client.saveDiploma({ ...fewer.diplomas[0], id: alternateDiplomaId, name: ' LIBELLÉ   MODIFIÉ ', category: 'apnee' }, fewer), /existe déjà/);
  assert.equal(api.writes().length, writes, 'Invalid references and duplicate diploma labels must be rejected before writes.');
}
{
  const active = { ...member, diplomaIds: [diplomaIdA, diplomaIdB], phone: 'Test privé' };
  const archived = { ...member, id: memberIdB, firstName: 'Autre', archived: true, diplomaIds: [diplomaIdA] };
  const api = backend({ members: [active, archived], diplomas: [diplomaA, diplomaB] });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await client.deleteDiploma(diplomaIdA, await client.load());
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1, 'Catalogue deletion and all member updates must share one branch change.');
  const tree = api.writes().find(call => call.path.endsWith('/git/trees'));
  assert.deepEqual(new Set(tree.body.tree.map(entry => entry.path)), new Set([PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_DIPLOMAS_PATH]));
  const loaded = await client.load();
  assert.deepEqual(loaded.diplomas.map(diploma => diploma.id), [diplomaIdB]);
  assert.deepEqual(loaded.members[0].diplomaIds, [diplomaIdB]); assert.deepEqual(loaded.members[1].diplomaIds, []);
  assert.equal(loaded.members[1].archived, true); assert.equal(loaded.members[0].phone, active.phone);
  assert.equal(api.calls.some(call => call.method === 'DELETE'), false, 'This removes the current diploma, not private Git history.');
}
for (const changedRegister of ['members', 'diplomas']) {
  const api = backend({ members: [{ ...member, diplomaIds: [diplomaIdA] }], diplomas: [diplomaA] });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const opened = await client.load();
  api.changeFile(changedRegister === 'members' ? PRIVATE_CLUB_MEMBERS_PATH : PRIVATE_CLUB_DIPLOMAS_PATH,
    serialize(changedRegister, changedRegister === 'members' ? [{ ...member, diplomaIds: [diplomaIdA], phone: 'Autre modification' }] : [{ ...diplomaA, name: 'Autre libellé' }]));
  await assert.rejects(() => client.deleteDiploma(diplomaIdA, opened), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0, 'Concurrent changes in either register must stop a cascading delete.');
}
{
  const api = backend({ members: [{ ...member, diplomaIds: [diplomaIdA] }] });
  await assert.rejects(() => new GitHubPrivateClubClient(token, api.fetcher).load(), /absent du catalogue/);
  assert.equal(api.writes().length, 0);
}
{
  // The actual import may have no diploma information. A populated legacy level stays separate.
  const api = backend({ empty: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const payload = validatePrivateMemberImport({ version: 1, diplomas: [], members: [{ ...member, level: 'Information source non qualifiée', diplomaIds: [] }] });
  const result = await client.importMembers(payload, await client.load());
  assert.equal(result.added, 1); assert.equal(result.newDiplomas, 0);
  const loaded = await client.load();
  assert.deepEqual(loaded.diplomas, []); assert.deepEqual(loaded.members[0].diplomaIds, []);
  assert.equal(loaded.members[0].level, payload.members[0].level);
}
{
  const api = backend({ empty: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const payload = validatePrivateMemberImport({ version: 1, diplomas: [diplomaA, diplomaB], members: [
    { ...member, birthDate: '1990-01-01', licenseNumber: 'TEST 0001', diplomaIds: [diplomaIdA, diplomaIdB] },
    { ...member, id: memberIdB, firstName: 'Camille', birthDate: '1992-02-02', licenseNumber: 'TEST 0002', diplomaIds: [diplomaIdB] },
  ] });
  const initial = await client.load();
  const namesakes = validatePrivateMemberImport({ version: 1, diplomas: [], members: [{ ...member, birthDate: '1970-01-01' }, { ...member, id: memberIdB, birthDate: '2000-01-01' }] });
  assert.equal(previewPrivateMemberImport(namesakes, initial).added, 2, 'Namesakes with different birth dates and a shared email must remain distinct.');
  assert.deepEqual(previewPrivateMemberImport(payload, initial), { added: 2, skipped: 0, newDiplomas: 2, matchedDiplomas: 0 });
  const imported = await client.importMembers(payload, initial);
  assert.equal(imported.added, 2, 'Shared family email must not merge different people.');
  assert.equal(imported.newDiplomas, 2); assert.equal(imported.changed, true);
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1, 'Importing members and catalogue must be atomic.');
  const loaded = await client.load();
  assert.equal(loaded.members.length, 2); assert.equal(loaded.diplomas.length, 2);
  const writes = api.writes().length;
  const repeated = await client.importMembers(payload, loaded);
  assert.equal(repeated.changed, false); assert.equal(repeated.added, 0); assert.equal(repeated.skipped, 2);
  assert.equal(repeated.matchedDiplomas, 2); assert.equal(api.writes().length, writes, 'Repeated import must not create duplicates or an empty commit.');
  await client.saveMember({ ...loaded.members[0], phone: 'Modification admin à conserver' }, loaded);
  const edited = await client.load();
  const duplicates = validatePrivateMemberImport({ ...payload, members: [
    { ...payload.members[0], id: memberIdC, licenseNumber: 'test0001' },
    { ...payload.members[1], id: memberIdD, licenseNumber: '', email: '' },
  ] });
  const duplicateResult = await client.importMembers(duplicates, edited);
  assert.equal(duplicateResult.skipped, 2, 'Stable licence and name + birth date must deduplicate even with new UUIDs.');
  assert.equal((await client.load()).members[0].phone, 'Modification admin à conserver');
  const mappedPayload = validatePrivateMemberImport({ version: 1, diplomas: [{ ...diplomaA, id: alternateDiplomaId, category: 'apnee', name: 'DIPLÔME FICTIF A' }], members: [{ ...member, id: memberIdC, firstName: 'Morgan', diplomaIds: [alternateDiplomaId] }] });
  const mappedResult = await client.importMembers(mappedPayload, await client.load());
  assert.equal(mappedResult.newDiplomas, 0); assert.equal(mappedResult.matchedDiplomas, 1);
  assert.deepEqual((await client.load()).members.find(item => item.id === memberIdC).diplomaIds, [diplomaIdA], 'Existing same-name catalogue entries are reused with stable references.');
  const beforeInvalid = api.writes().length;
  const beforeInvalidSnapshot = await client.load();
  await assert.rejects(() => client.importMembers({ version: 1, diplomas: [], members: [{ ...member, diplomaIds: [diplomaIdA] }] }, beforeInvalidSnapshot), /absent du catalogue/);
  assert.equal(api.writes().length, beforeInvalid);
}
{
  const api = backend({ empty: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await client.saveMember({ ...member, diplomaIds: [diplomaIdA] }, await client.load(), [diplomaA]);
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1, 'Creating a diploma in a member form and assigning it must be atomic.');
  const loaded = await client.load();
  assert.deepEqual(loaded.members[0].diplomaIds, [diplomaIdA]);
  assert.equal(loaded.diplomas[0].id, diplomaIdA);
}
{
  const api = backend({ members: [{ ...member, diplomaIds: [diplomaIdA] }, { ...member, id: memberIdB, firstName: 'Autre', diplomaIds: [] }, { ...member, id: memberIdC, firstName: 'Non sélectionné', diplomaIds: [] }], diplomas: [diplomaA, diplomaB] });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const result = await client.assignDiplomas([memberId, memberIdB], [diplomaIdB], 'add', await client.load());
  assert.equal(result.updatedMembers, 2); assert.equal(result.changed, true);
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1, 'Batch assignment must publish one atomic private commit.');
  const assigned = await client.load();
  assert.deepEqual(assigned.members[0].diplomaIds, [diplomaIdA, diplomaIdB], 'Batch addition preserves previously acquired diplomas.');
  assert.deepEqual(assigned.members[1].diplomaIds, [diplomaIdB]); assert.deepEqual(assigned.members[2].diplomaIds, []);
  const beforeRepeated = api.writes().length;
  const repeated = await client.assignDiplomas([memberId, memberIdB], [diplomaIdB], 'add', assigned);
  assert.equal(repeated.changed, false); assert.equal(repeated.updatedMembers, 0); assert.equal(api.writes().length, beforeRepeated);
  await client.assignDiplomas([memberId, memberIdB], [diplomaIdB], 'remove', assigned);
  const removed = await client.load();
  assert.deepEqual(removed.members[0].diplomaIds, [diplomaIdA], 'Batch removal must preserve every other diploma.');
  assert.deepEqual(removed.members[1].diplomaIds, []);
  const beforeInvalid = api.writes().length;
  await assert.rejects(() => client.assignDiplomas([memberIdD], [diplomaIdA], 'add', removed), /absent du registre/);
  await assert.rejects(() => client.assignDiplomas([memberId], [alternateDiplomaId], 'add', removed), /absent du catalogue/);
  assert.equal(api.writes().length, beforeInvalid);
  api.changeFile(PRIVATE_CLUB_MEMBERS_PATH, serialize('members', removed.members.map(item => item.id === memberId ? { ...item, phone: 'Modification concurrente' } : item), 2));
  await assert.rejects(() => client.assignDiplomas([memberId], [diplomaIdB], 'add', removed), error => error.code === 'conflict');
  assert.equal(api.writes().length, beforeInvalid, 'A stale multi-member selection cannot overwrite concurrent edits.');
}
{
  const api = backend({ members: [{ ...member, role: 'admin' }], login: 'OnlyPublicEditor', permissions: { pull: false, push: false } });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await assert.rejects(() => client.load(), error => error.code === 'permission');
  assert.ok(!api.calls.some(call => call.path.includes('/git/')), 'An admin label in a dossier cannot grant private GitHub access or load any member.');
  assert.equal(api.writes().length, 0);
}

const calendarUserId = '77777777-7777-4777-8777-777777777777';
const trainingDiploma = { ...diplomaA, grantsTrainingAccess: true };
const calendarMember = { ...member, calendarUserId, calendarEnabled: true, calendarCordir: true, diplomaIds: [diplomaIdA, diplomaIdB] };
const deniedCalendar = { members: false, cordir: false, training: false };
const rawPrivateEvent = { id: 'evenement-prive-fictif', title: 'Rendez-vous privé fictif', date: '2027-01-10', startTime: '19:30', endTime: '20:30', category: 'Vie du club', description: 'Contenu confidentiel fictif.', audience: 'cordir' };
const privateEvent = validatePrivateCalendarEvent(rawPrivateEvent);

assert.equal(member.calendarUserId, ''); assert.equal(member.calendarEnabled, false); assert.equal(member.calendarCordir, false);
assert.equal(diplomaA.grantsTrainingAccess, false, 'Legacy diplomas never implicitly grant access.');
assert.throws(() => validatePrivateMember({ ...member, calendarUserId: 'exemple@example.invalid' }), /identifiant/);
assert.throws(() => validatePrivateMember({ ...member, calendarEnabled: 'true' }), /case à cocher/);
assert.throws(() => validatePrivateDiploma({ ...diplomaA, grantsTrainingAccess: 1 }), /case à cocher/);
assert.deepEqual(getMemberCalendarAccess(calendarMember, [trainingDiploma, diplomaB]), { members: true, cordir: true, training: true });
assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, calendarCordir: false }, [trainingDiploma, diplomaB]), { members: true, cordir: false, training: true });
assert.deepEqual(getMemberCalendarAccess(calendarMember, [diplomaA, diplomaB]), { members: true, cordir: true, training: false });
assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, diplomaIds: [diplomaIdB] }, [trainingDiploma, diplomaB]), { members: true, cordir: true, training: false }, 'Only an assigned, explicitly flagged diploma can grant training access.');
for (const override of [{ calendarEnabled: false }, { calendarUserId: '' }, { archived: true }]) assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, ...override }, [trainingDiploma, diplomaB]), deniedCalendar);
assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, role: 'member', status: 'pending', level: '', training: [] }, [trainingDiploma, diplomaB]), { members: true, cordir: true, training: true }, 'Eligibility does not infer a rule from imported status, role, level or preparations.');
assert.deepEqual(getMemberCalendarAccess({ ...member, role: 'admin', level: 'Entraîneur', groups: ['Cordir'] }, [trainingDiploma]), deniedCalendar);
assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, diplomaIds: [diplomaIdA, alternateDiplomaId] }, [trainingDiploma]), deniedCalendar, 'An unknown diploma reference fails closed for both private audiences.');

{
  const legacy = { id: memberId, firstName: 'Ancien', lastName: 'Fictif' };
  const api = backend({ members: [legacy], diplomas: [{ id: diplomaIdA, name: 'Diplôme existant' }] });
  const snapshot = await new GitHubPrivateClubClient(token, api.fetcher).load();
  assert.deepEqual(snapshot.calendarEvents, []);
  assert.equal(snapshot.members[0].calendarUserId, ''); assert.equal(snapshot.members[0].calendarEnabled, false); assert.equal(snapshot.members[0].calendarCordir, false);
  assert.equal(snapshot.diplomas[0].grantsTrainingAccess, false);
}
{
  const api = backend(), client = new GitHubPrivateClubClient(token, api.fetcher);
  let snapshot = await client.load();
  await client.saveMember({ ...snapshot.members[0], calendarUserId: '', calendarEnabled: true, calendarCordir: true }, snapshot);
  snapshot = await client.load();
  assert.equal(snapshot.members[0].calendarUserId, '');
  assert.equal(snapshot.members[0].calendarEnabled, true); assert.equal(snapshot.members[0].calendarCordir, true);
  assert.deepEqual(getMemberCalendarAccess(snapshot.members[0], snapshot.diplomas), deniedCalendar, 'Saved prepared rights grant no effective access without an account UUID.');

  await client.saveMember({ ...snapshot.members[0], calendarUserId }, snapshot);
  snapshot = await client.load();
  assert.equal(snapshot.members[0].calendarUserId, calendarUserId);
  assert.deepEqual(getMemberCalendarAccess(snapshot.members[0], snapshot.diplomas), { members: true, cordir: true, training: false }, 'Binding a valid account activates prepared member/CODIR rights without inventing training access.');

  await client.saveMember({ ...snapshot.members[0], calendarUserId: '' }, snapshot);
  snapshot = await client.load();
  assert.equal(snapshot.members[0].calendarUserId, '');
  assert.equal(snapshot.members[0].calendarEnabled, true); assert.equal(snapshot.members[0].calendarCordir, true);
  assert.deepEqual(getMemberCalendarAccess(snapshot.members[0], snapshot.diplomas), deniedCalendar, 'Removing the account UUID revokes effective access while retaining the prepared checkboxes.');

  for (const invalidAccount of ['dursty', 'not-an-account-uuid@example.invalid']) {
    const calls = api.calls.length, writes = api.writes().length;
    await assert.rejects(() => client.saveMember({ ...snapshot.members[0], calendarUserId: invalidAccount }, snapshot), error => error instanceof PrivateClubError && error.code === 'validation');
    assert.equal(api.calls.length, calls, 'An invalid username or email must fail validation before any network request.');
    assert.equal(api.writes().length, writes, 'Invalid account identifiers cannot write prepared rights or member data.');
  }
}
{
  const sameIdentity = { ...member, id: memberIdB, calendarUserId };
  const duplicated = backend({ members: [{ ...member, calendarUserId }, sameIdentity] });
  await assert.rejects(() => new GitHubPrivateClubClient(token, duplicated.fetcher).load(), /déjà lié/);
  const api = backend({ members: [{ ...member, calendarUserId }] });
  const client = new GitHubPrivateClubClient(token, api.fetcher), snapshot = await client.load();
  await assert.rejects(() => client.saveMember(sameIdentity, snapshot), /déjà lié/);
  assert.equal(api.writes().length, 0, 'One authenticated user cannot be linked to two member records, including through an admin write.');
}
{
  const api = backend({ members: [calendarMember], diplomas: [trainingDiploma, diplomaB] });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  await client.saveDiploma(diplomaA, await client.load());
  let current = await client.load();
  assert.equal(getMemberCalendarAccess(current.members[0], current.diplomas).training, false, 'Removing a catalogue grant revokes eligibility.');
  await client.saveDiploma(trainingDiploma, current);
  await client.assignDiplomas([memberId], [diplomaIdA], 'remove', await client.load());
  current = await client.load();
  assert.equal(getMemberCalendarAccess(current.members[0], current.diplomas).training, false, 'Removing the last granting assignment revokes eligibility.');
  await client.assignDiplomas([memberId], [diplomaIdA], 'add', current);
  current = await client.load();
  assert.equal(getMemberCalendarAccess(current.members[0], current.diplomas).training, true);
  await client.deleteDiploma(diplomaIdA, current);
  current = await client.load();
  assert.deepEqual(getMemberCalendarAccess(current.members[0], current.diplomas), { members: true, cordir: true, training: false }, 'Atomic diploma deletion revokes training while preserving independent Cordir access.');
  await client.archiveMember(memberId, true, current);
  current = await client.load();
  assert.deepEqual(getMemberCalendarAccess(current.members[0], current.diplomas), deniedCalendar);
}
for (const override of [{ calendarUserId }, { calendarEnabled: true }, { calendarCordir: true }]) {
  assert.throws(() => validatePrivateMemberImport({ version: 1, members: [{ ...member, ...override }], diplomas: [] }), /import ne peut pas attribuer/);
}
assert.throws(() => validatePrivateMemberImport({ version: 1, members: [], diplomas: [trainingDiploma] }), /import ne peut pas attribuer/);
{
  const api = backend({ members: [calendarMember], diplomas: [trainingDiploma, diplomaB] });
  const client = new GitHubPrivateClubClient(token, api.fetcher);
  const payload = validatePrivateMemberImport({ version: 1, members: [{ ...member, diplomaIds: [diplomaIdA] }, { ...member, id: memberIdB, firstName: 'Autre', diplomaIds: [diplomaIdA] }], diplomas: [diplomaA] });
  const imported = await client.importMembers(payload, await client.load());
  assert.equal(imported.added, 1); assert.equal(imported.skipped, 1);
  const current = await client.load();
  assert.equal(current.members[0].calendarUserId, calendarUserId); assert.equal(current.members[0].calendarEnabled, true); assert.equal(current.diplomas[0].grantsTrainingAccess, true);
  assert.deepEqual(getMemberCalendarAccess(current.members[1], current.diplomas), deniedCalendar, 'An import cannot enable a new account even when matching an existing diploma that grants access.');
}

assert.equal(privateEvent.audience, 'cordir'); assert.equal(privateEvent.startTime, '19:30'); assert.equal(privateEvent.updatedAt, '');
for (const audience of [undefined, 'public', '', 'all']) assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, audience }), /agenda privé/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, id: undefined }), /identifiant/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, date: '2027-02-29' }), /date valide/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, startTime: '24:00' }), /heure valide/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, endTime: '18:00' }), /postérieure/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, date: '2027-03-28', startTime: '02:30', endTime: '04:00' }), /n’existe pas/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, date: '2026-10-25', startTime: '02:30', endTime: '04:00' }), /ambiguë/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, sourceUrl: 'javascript:alert(1)' }), /HTTPS/);
assert.throws(() => validatePrivateCalendarEvent({ ...rawPrivateEvent, members: [] }), /champ/);
{
  const api = backend();
  const client = new GitHubPrivateClubClient(token, api.fetcher), initial = await client.load();
  const memberBytes = api.bytes(PRIVATE_CLUB_MEMBERS_PATH);
  await client.saveCalendarEvent(privateEvent, initial);
  const content = JSON.parse(api.bytes(PRIVATE_CLUB_CALENDAR_PATH));
  assert.equal(content.version, 1); assert.deepEqual(Object.keys(content), ['version', 'events']);
  assert.equal(content.events[0].audience, 'cordir'); assert.ok(content.events[0].updatedAt);
  const eventWrites = api.writes().find(call => call.path.endsWith('/git/trees'));
  assert.deepEqual(eventWrites.body.tree.map(entry => entry.path), [PRIVATE_CLUB_CALENDAR_PATH], 'An agenda write must never touch a public file, member registry or catalogue.');
  assert.ok(api.writes().filter(call => call.path.endsWith('/git/commits')).every(call => !call.body.message.includes(privateEvent.title)), 'Private event titles must not enter commit summaries.');
  await client.saveCalendarEvent({ ...privateEvent, audience: 'training', title: 'Autre rendez-vous privé fictif' }, await client.load());
  const changed = await client.load(); assert.equal(changed.calendarEvents.length, 1); assert.equal(changed.calendarEvents[0].audience, 'training');
  const writes = api.writes().length;
  await assert.rejects(() => client.saveCalendarEvent({ ...privateEvent, audience: 'public' }, changed), /agenda privé/);
  assert.equal(api.writes().length, writes);
  await client.deleteCalendarEvent(privateEvent.id, changed);
  assert.deepEqual((await client.load()).calendarEvents, []);
  assert.deepEqual(api.bytes(PRIVATE_CLUB_MEMBERS_PATH), memberBytes);
}
for (const options of [{ calendarEvents: [privateEvent, { ...privateEvent, audience: 'training' }] }, { calendarEvents: [{ ...privateEvent, audience: 'public' }] }, { calendarEvents: [privateEvent], calendarVersion: 2 }]) {
  const api = backend(options);
  await assert.rejects(() => new GitHubPrivateClubClient(token, api.fetcher).load());
  assert.equal(api.writes().length, 0);
}
{
  const api = backend({ calendarEvents: [privateEvent] });
  const client = new GitHubPrivateClubClient(token, api.fetcher), initial = await client.load();
  api.changeFile(PRIVATE_CLUB_CALENDAR_PATH, serialize('events', [{ ...privateEvent, title: 'Modification concurrente fictive' }]));
  await assert.rejects(() => client.saveCalendarEvent(privateEvent, initial), error => error.code === 'conflict');
  await assert.rejects(() => client.deleteCalendarEvent(privateEvent.id, initial), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0, 'A stale calendar snapshot must never overwrite or delete a newer event.');
  const current = await client.load(); api.setPrivate(false);
  const calls = api.calls.length;
  await assert.rejects(() => client.saveCalendarEvent(privateEvent, current), error => error.code === 'privacy');
  assert.ok(api.calls.slice(calls).every(call => call.path === `/repos/${PRIVATE_CLUB_REPOSITORY}`));
}
{
  const api = backend({ race: true });
  const client = new GitHubPrivateClubClient(token, api.fetcher), initial = await client.load();
  await assert.rejects(() => client.saveCalendarEvent(privateEvent, initial), error => error.code === 'conflict');
  assert.equal(api.head(), initial.headSha, 'A concurrent branch update cannot publish the private event over another commit.');
}
assert.deepEqual(getMemberCalendarAccess({ ...calendarMember, calendarCordir: false, diplomaIds: [] }, []), { members: true, cordir: false, training: false }, 'Member access never implicitly grants CODIR or training.');
assert.equal(validatePrivateCalendarEvent({ ...rawPrivateEvent, audience: 'members' }).audience, 'members');
const outingId = '99999999-9999-4999-8999-999999999999';
const outing = validatePrivateCalendarEvent({ ...rawPrivateEvent, id: outingId, audience: 'members', calendarCategory: 'sortie' });
const outingSettings = { eventKey: `private:${outingId}`, enabled: true, totalCents: 5000, depositCents: 1000, currency: 'EUR', updatedAt: '' };
const registrationRequestId = '20000000-0000-4000-8000-000000000001';
const paymentRequestId = '20000000-0000-4000-8000-000000000002';
const reversalRequestId = '20000000-0000-4000-8000-000000000003';
const firstParticipation = registerOwnParticipation(saveParticipationSettings(emptyClubParticipation(), outingSettings, '2020-01-01T10:00:00.000Z'), { eventKey: outingSettings.eventKey, memberId, requestId: registrationRequestId, expectedTerms: { totalCents: outingSettings.totalCents, depositCents: outingSettings.depositCents } }, '2020-01-01T10:00:00.000Z');
const paymentInput = { registrationId: firstParticipation.registrationId, cycle: 1, amountCents: 1000, stage: 'deposit', paidOn: '2020-01-02', method: 'Chèque fictif', note: '', requestId: paymentRequestId };
{
  const api = backend({ calendarEvents: [{ ...outing, calendarCategory: 'formation' }] }), client = new GitHubPrivateClubClient(token, api.fetcher);
  await client.saveParticipationSettings(outingSettings, await client.load());
  assert.equal((await client.load()).participation.settings[0].enabled, true, 'Dated training and other non-holiday events may accept registrations too.');
  const holidayApi = backend({ calendarEvents: [{ ...outing, calendarCategory: 'ferie' }] }), holidayClient = new GitHubPrivateClubClient(token, holidayApi.fetcher);
  const holidaySnapshot = await holidayClient.load();
  await assert.rejects(() => holidayClient.saveParticipationSettings(outingSettings, holidaySnapshot), /non férié/);
  assert.equal(holidayApi.writes().length, 0);
}
{
  const api = backend({ calendarEvents: [outing] }), client = new GitHubPrivateClubClient(token, api.fetcher), before = await client.load();
  await client.saveParticipationSettings(outingSettings, before);
  const loaded = await client.load();
  assert.equal(loaded.participation.settings[0].eventKey, outingSettings.eventKey);
  assert.equal(loaded.participation.registrations.length, 0, 'Opening registration never invents attendees.');
  const tree = api.writes().find(call => call.path.endsWith('/git/trees'));
  assert.deepEqual(tree.body.tree.map(item => item.path), [PRIVATE_CLUB_PARTICIPATION_PATH]);
  await assert.rejects(() => client.saveParticipationSettings({ ...outingSettings, eventKey: 'private:88888888-8888-4888-8888-888888888888' }, loaded), /événement privé/);
  await client.deleteCalendarEvent(outing.id, loaded);
  const closed = await client.load();
  assert.equal(closed.participation.settings[0].enabled, false, 'Deleting an unused outing closes its registration in the same commit.');
  assert.equal(closed.calendarEvents.length, 0);
  assert.equal(api.writes().filter(call => call.path.endsWith('/git/commits')).length, 2);
}
{
  const api = backend({ calendarEvents: [outing], participation: firstParticipation.state });
  const client = new GitHubPrivateClubClient(token, api.fetcher), before = await client.load();
  const memberBytes = api.bytes(PRIVATE_CLUB_MEMBERS_PATH), eventsBytes = api.bytes(PRIVATE_CLUB_CALENDAR_PATH);
  const saved = await client.addPayment(paymentInput, before);
  assert.equal(saved.changed, true); assert.equal(saved.cycle, 1);
  let loaded = await client.load(), writes = api.writes().length;
  const duplicate = await client.addPayment(paymentInput, loaded);
  assert.equal(duplicate.changed, false); assert.equal(api.writes().length, writes, 'Idempotent payment retry creates no Git commit.');
  await assert.rejects(() => client.addPayment({ ...paymentInput, amountCents: 2000 }, loaded), error => error.code === 'conflict');
  await assert.rejects(() => client.deleteCalendarEvent(outing.id, loaded), /historique/);
  assert.equal(api.writes().length, writes);
  const entry = loaded.participation.ledger[0];
  const reversal = { paymentId: entry.id, paidOn: '2020-01-03', note: 'Correction de saisie fictive', requestId: reversalRequestId };
  await client.reversePayment(reversal, loaded);
  loaded = await client.load(); writes = api.writes().length;
  assert.equal(loaded.participation.ledger.length, 2);
  assert.equal(getRegistrationCycleSummary(loaded.participation, firstParticipation.registrationId).paidCents, 0);
  assert.equal((await client.reversePayment(reversal, loaded)).changed, false); assert.equal(api.writes().length, writes);
  const changedPaths = api.writes().filter(call => call.path.endsWith('/git/trees')).flatMap(call => call.body.tree.map(item => item.path));
  assert.deepEqual([...new Set(changedPaths)], [PRIVATE_CLUB_PARTICIPATION_PATH], 'Payments never modify member identities, event visibility or public content.');
  assert.deepEqual(api.bytes(PRIVATE_CLUB_MEMBERS_PATH), memberBytes); assert.deepEqual(api.bytes(PRIVATE_CLUB_CALENDAR_PATH), eventsBytes);
  assert.ok(api.calls.every(call => !call.path.includes('leshippocampesdurobec.github.io')), 'The admin private client never writes the public repository.');
}
{
  const cancelled = cancelOwnParticipation(firstParticipation.state, { eventKey: outingSettings.eventKey, memberId, registrationId: firstParticipation.registrationId, cycle: 1, requestId: reversalRequestId }, '2020-01-01T11:00:00.000Z').state;
  const api = backend({ calendarEvents: [outing], participation: cancelled }), client = new GitHubPrivateClubClient(token, api.fetcher);
  const snapshot = await client.load();
  await assert.rejects(() => client.deleteCalendarEvent(outing.id, snapshot), /historique/);
  assert.equal(api.writes().length, 0, 'Cancelled inscriptions still protect the outing and its history.');
}
{
  const api = backend({ calendarEvents: [outing], participation: firstParticipation.state }), client = new GitHubPrivateClubClient(token, api.fetcher), stale = await client.load();
  const updated = saveParticipationSettings(firstParticipation.state, { ...outingSettings, enabled: false });
  api.changeFile(PRIVATE_CLUB_PARTICIPATION_PATH, JSON.stringify(updated));
  await assert.rejects(() => client.addPayment(paymentInput, stale), error => error.code === 'conflict');
  await assert.rejects(() => client.saveParticipationSettings(outingSettings, stale), error => error.code === 'conflict');
  assert.equal(api.writes().length, 0);
  const current = await client.load(); api.setPrivate(false);
  const calls = api.calls.length;
  await assert.rejects(() => client.addPayment(paymentInput, current), error => error.code === 'privacy');
  assert.ok(api.calls.slice(calls).every(call => call.path === `/repos/${PRIVATE_CLUB_REPOSITORY}`), 'Revoked privacy stops all private content requests before a financial write.');
}
{
  const api = backend({ calendarEvents: [outing], participation: firstParticipation.state, race: true }), client = new GitHubPrivateClubClient(token, api.fetcher), snapshot = await client.load();
  await assert.rejects(() => client.addPayment(paymentInput, snapshot), error => error.code === 'conflict');
  assert.equal(api.head(), snapshot.headSha, 'Financial updates never force a concurrent Git history.');
  assert.equal(JSON.parse(api.bytes(PRIVATE_CLUB_PARTICIPATION_PATH)).ledger.length, 0);
}
for (const options of [{ privateRepo: false }, { hasPages: true }, { permissions: { push: false } }]) {
  const api = backend({ ...options, calendarEvents: [outing], participation: firstParticipation.state }), client = new GitHubPrivateClubClient(token, api.fetcher);
  await assert.rejects(() => client.addPayment(paymentInput, { fileShas: {} }));
  assert.equal(api.writes().length, 0);
}
{
  const orphaned = { ...firstParticipation.state, registrations: [{ ...firstParticipation.state.registrations[0], memberId: '88888888-8888-4888-8888-888888888888' }] };
  const api = backend({ participation: orphaned });
  await assert.rejects(() => new GitHubPrivateClubClient(token, api.fetcher).load(), /adhérent absent/);
}
console.log('Private club: private/admin authorization, members and diploma access, imports, private agendas, participation settings, immutable financial corrections, history preservation, privacy, conflicts and token cleanup passed. Synthetic fixtures only.');
