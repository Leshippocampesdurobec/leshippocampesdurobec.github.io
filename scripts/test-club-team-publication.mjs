import assert from 'node:assert/strict';
import { validatePrivateMember, validatePrivateRole, PrivateClubError } from '../lib/github-private-club.ts';
import { projectPublicTeam, samePublicTeam, publishCurrentClubTeam } from '../lib/club-team-publication.ts';

// Fictional records only. No account, repository, email or network is used.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const role = (n, name, order) => validatePrivateRole({ id: uuid(n), name, order, description: 'Private catalogue note', updatedAt: '' });
const president = role(1, 'Présidence', 0), secretary = role(2, 'Secrétariat', 1), equipment = role(3, 'Matériel', 2);
const member = (n, firstName, lastName, roleIds = [], extra = {}) => validatePrivateMember({ id: uuid(n), firstName, lastName, roleIds, email: `member${n}@example.invalid`, address: 'Private fictional address', notes: 'Private administrative note', phone: '0000000000', ...extra });
const snapshot = {
  members: [
    member(11, 'Alex', 'Zéphyr', [equipment.id, president.id]),
    member(12, 'Sam', 'Bernard', [secretary.id]),
    member(13, 'Jo', 'Albert', [president.id]),
    member(14, 'Cam', 'Martin', [president.id], { archived: true }),
    member(15, 'Lou', 'Robert', [], { role: 'admin' }),
    member(16, 'Noa', 'Garnier', [equipment.id], { status: 'inactive' }),
  ],
  roles: [equipment, president, secretary],
  headSha: 'a'.repeat(40), treeSha: 'b'.repeat(40), fileShas: {}, diplomas: [], documents: [], calendarEvents: [], participation: {},
};
const projected = projectPublicTeam(snapshot);
assert.deepEqual(projected, { version: 1, members: [
  { name: 'Jo Albert', roles: ['Présidence'] },
  { name: 'Alex Zéphyr', roles: ['Présidence', 'Matériel'] },
  { name: 'Sam Bernard', roles: ['Secrétariat'] },
  { name: 'Noa Garnier', roles: ['Matériel'] },
] });
assert.equal(projected.members.filter(person => person.name === 'Alex Zéphyr').length, 1, 'Multiple roles produce one card.');
const publicText = JSON.stringify(projected);
for (const forbidden of ['example.invalid', 'Private', 'roleIds', 'diplomaIds', 'calendar', 'phone', 'address', uuid(11), uuid(1)]) assert.ok(!publicText.includes(forbidden));
assert.deepEqual(projectPublicTeam({ members: snapshot.members.map(person => ({ ...person, roleIds: [] })), roles: [] }), { version: 1, members: [] });
assert.deepEqual(projectPublicTeam({ members: [{ id: uuid(30), firstName: 'Legacy', lastName: 'Person', role: 'treasurer' }], roles: [] }), { version: 1, members: [] }, 'Legacy descriptive roles never publish a person.');
assert.throws(() => projectPublicTeam({ ...snapshot, roles: [president] }), /absent du catalogue/);
assert.throws(() => projectPublicTeam({ ...snapshot, roles: [...snapshot.roles, president] }), /doublon/);
const reordered = projectPublicTeam({ ...snapshot, roles: snapshot.roles.map(item => ({ ...item, order: item.id === equipment.id ? 0 : item.order + 1 })) });
assert.deepEqual(reordered.members.map(person => person.name), ['Noa Garnier', 'Alex Zéphyr', 'Jo Albert', 'Sam Bernard']);
assert.deepEqual(reordered.members[1].roles, ['Matériel', 'Présidence']);
assert.ok(samePublicTeam(projected, structuredClone(projected)));
assert.equal(samePublicTeam(projected, reordered), false);
const homonyms = projectPublicTeam({ roles: [president], members: [member(21, 'Alex', 'Exemple', [president.id]), member(22, 'Alex', 'Exemple', [president.id])] });
assert.equal(homonyms.members.length, 2, 'Homonyms must not be collapsed into one person.');

const saved = { sha: 'c'.repeat(40), url: 'https://example.invalid/fictional-commit', changed: true };
let reads = 0, guards = 0;
const privateClient = { async load() { reads++; return snapshot; }, async assertTeamSourceCurrent(value) { assert.equal(value, snapshot); guards++; } };
const received = [];
const publicClient = { async publishTeam(team, guard) { await guard(); received.push(structuredClone(team)); return { ...saved, team }; } };
const result = await publishCurrentClubTeam(privateClient, publicClient, snapshot);
assert.equal(result.snapshot, snapshot); assert.deepEqual(received, [projected]); assert.equal(reads, 0); assert.equal(guards, 2);

// A stale source is retried once with a newly read source, never the old form.
const newer = { ...snapshot, members: snapshot.members.map(person => person.id === uuid(11) ? { ...person, firstName: 'Ariel' } : person) };
let attempts = 0, reloads = 0;
const stalePrivate = { async load() { reloads++; return newer; }, async assertTeamSourceCurrent(value) { if (value === snapshot) throw new PrivateClubError('conflict', 'Source changed'); } };
const retried = await publishCurrentClubTeam(stalePrivate, { async publishTeam(team, guard) { attempts++; await guard(); return { ...saved, team }; } }, snapshot);
assert.equal(attempts, 2); assert.equal(reloads, 1); assert.equal(retried.snapshot, newer);
assert.ok(retried.team.members.some(person => person.name === 'Ariel Zéphyr'));

// Also repair a change noticed immediately after a public write.
let postCommitChecks = 0, postCommitWrites = 0;
const changedAfterWrite = await publishCurrentClubTeam({
  async load() { return newer; },
  async assertTeamSourceCurrent(value) { postCommitChecks++; if (value === snapshot && postCommitChecks > 1) throw new PrivateClubError('conflict', 'Source changed after publication'); },
}, { async publishTeam(team, guard) { await guard(); postCommitWrites++; return { ...saved, team }; } }, snapshot);
assert.equal(postCommitWrites, 2); assert.equal(changedAfterWrite.snapshot, newer);

for (const code of ['permission', 'authentication', 'validation', 'network']) {
  let retryReads = 0, publicationCalls = 0;
  await assert.rejects(() => publishCurrentClubTeam({ async load() { retryReads++; return snapshot; }, async assertTeamSourceCurrent() {} }, {
    async publishTeam() { publicationCalls++; throw new PrivateClubError(code, 'Fictional failure'); },
  }, snapshot), /Fictional failure/);
  assert.equal(retryReads, 0); assert.equal(publicationCalls, 1, 'Permission and network failures are not retried automatically.');
}
let repeatedConflicts = 0;
await assert.rejects(() => publishCurrentClubTeam({ async load() { return newer; }, async assertTeamSourceCurrent() { throw new PrivateClubError('conflict', 'Still changing'); } }, {
  async publishTeam(team, guard) { repeatedConflicts++; await guard(); return { ...saved, team }; },
}, snapshot), /Still changing/);
assert.equal(repeatedConflicts, 2, 'Concurrent changes have a bounded retry.');
let connected = true, disconnectedWrites = 0;
await assert.rejects(() => publishCurrentClubTeam(privateClient, { async publishTeam(team, guard) { connected = false; await guard(); disconnectedWrites++; return { ...saved, team }; } }, snapshot, () => connected), /connexion a été fermée/);
assert.equal(disconnectedWrites, 0);
await assert.rejects(() => publishCurrentClubTeam({ async load() { assert.fail('A closed session must not load private registers.'); }, async assertTeamSourceCurrent() {} }, publicClient, undefined, () => false), /connexion a été fermée/);
console.log('Club team publication: explicit public fields, role/member order, cumulative roles, archived exclusion, legacy compatibility, concurrent edits, bounded retry and closed-session guards passed. Fictional data; no network.');
