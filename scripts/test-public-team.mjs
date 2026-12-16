import assert from 'node:assert/strict';
import { emptyPublicTeam, MAX_PUBLIC_TEAM_MEMBERS, validatePublicTeam } from '../lib/public-team.mjs';

const ordered = { version: 1, members: [
  { name: 'Camille Exemple', roles: ['Présidence', 'Encadrement'] },
  { name: 'Alex Fictif', roles: ['Trésorerie'] },
] };
assert.deepEqual(validatePublicTeam(ordered), ordered, 'Publication preserves the assigned person and role order.');
assert.notEqual(validatePublicTeam(ordered), ordered, 'Validated output is detached from the input.');
assert.deepEqual(validatePublicTeam({ version: 1, members: [{ name: '  Camille   Exemple  ', roles: ['  Présidence  '] }] }), { version: 1, members: [{ name: 'Camille Exemple', roles: ['Présidence'] }] });
assert.deepEqual(validatePublicTeam({ version: 1, members: [{ name: 'Camille\nExemple', roles: ['Responsable\tmatériel'] }] }), { version: 1, members: [{ name: 'Camille Exemple', roles: ['Responsable matériel'] }] }, 'Imported whitespace is displayed on a single line.');
assert.deepEqual(validatePublicTeam(emptyPublicTeam()), { version: 1, members: [] });
const empty = emptyPublicTeam();
empty.members.push(ordered.members[0]);
assert.equal(emptyPublicTeam().members.length, 0, 'An empty publication never inherits another draft.');

for (const extra of ['id', 'memberId', 'email', 'phone', 'address', 'notes', 'diplomaIds', 'calendarUserId', 'roleIds', 'status']) {
  assert.throws(() => validatePublicTeam({ ...ordered, members: [{ ...ordered.members[0], [extra]: 'private-fixture' }] }), /informations qui ne sont pas publiques/, `Private member field ${extra} must be rejected.`);
}
for (const extra of ['roles', 'diplomas', 'privateMembers', 'credentials', 'updatedAt']) {
  assert.throws(() => validatePublicTeam({ ...ordered, [extra]: [] }), /informations qui ne sont pas publiques/, `Extra root field ${extra} must be rejected.`);
}
for (const bad of [null, [], {}, { version: 2, members: [] }, { version: 1, members: {} }, { version: 1, members: [null] }]) {
  assert.throws(() => validatePublicTeam(bad));
}
for (const member of [
  { name: '', roles: ['Trésorerie'] },
  { name: ' ', roles: ['Trésorerie'] },
  { name: 'x'.repeat(162), roles: ['Trésorerie'] },
  { name: 'Camille\u0000Exemple', roles: ['Trésorerie'] },
  { name: 'Camille Exemple', roles: [] },
  { name: 'Camille Exemple', roles: [''] },
  { name: 'Camille Exemple', roles: ['x'.repeat(121)] },
  { name: 'Camille Exemple', roles: ['Présidence', ' PRESIDENCE '] },
  { name: 'Camille Exemple', roles: [{ id: 'secret', name: 'Trésorerie' }] },
  { name: 'Camille Exemple', roles: Array.from({ length: 51 }, (_, index) => `Rôle ${index}`) },
  { name: 'Camille Exemple', roles: Array(1) },
]) assert.throws(() => validatePublicTeam({ version: 1, members: [member] }));
assert.throws(() => validatePublicTeam({ version: 1, members: Array(1) }));
assert.throws(() => validatePublicTeam({ version: 1, members: Array.from({ length: MAX_PUBLIC_TEAM_MEMBERS + 1 }, () => ordered.members[0]) }));
assert.equal(validatePublicTeam({ version: 1, members: [ordered.members[0], ordered.members[0]] }).members.length, 2, 'Two people with the same public name remain distinct cards without exposing private identifiers.');
console.log('Public team: ordered names and role labels, legacy empty state, private-field rejection, duplicate role and size limits passed. Fictional data only.');
