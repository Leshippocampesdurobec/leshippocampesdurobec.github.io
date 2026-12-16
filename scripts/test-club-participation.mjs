import assert from 'node:assert/strict';
import {
  MAX_PARTICIPATION_CENTS, emptyClubParticipation, validateClubParticipation, validateEventKey, validateParticipationSettings,
  saveParticipationSettings, registerOwnParticipation, cancelOwnParticipation, addParticipationPayment, reverseParticipationPayment,
  getOwnParticipation, getRegistrationCycleSummary,
} from '../lib/club-participation.ts';

// Entirely synthetic. No network, private member data, signup or payment is used.
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const memberId = uid(1), otherMemberId = uid(2), eventKey = 'public:sortie-fictive';
const t0 = '2026-12-01T10:00:00.000Z', t1 = '2026-12-01T11:00:00.000Z', t2 = '2026-12-01T12:00:00.000Z', t3 = '2026-12-02T10:00:00.000Z';
const settings = validateParticipationSettings({ eventKey, enabled: true, totalCents: 12500, depositCents: 2500 });
const empty = emptyClubParticipation();
assert.deepEqual(validateClubParticipation(empty), empty);
assert.equal(validateEventKey(`private:${uid(9)}`), `private:${uid(9)}`);
for (const key of ['../members', 'public:../etc', 'private:public-id', 'training:sortie', 'public:X', 'private:../../etc', 'public:', 'public:a?x=1']) assert.throws(() => validateEventKey(key));
for (const values of [{ enabled: 'true' }, { totalCents: -1 }, { totalCents: 12.5 }, { totalCents: MAX_PARTICIPATION_CENTS + 1 }, { currency: 'USD' }, { totalCents: 100, depositCents: 101 }, { capacity: 35 }]) assert.throws(() => validateParticipationSettings({ ...settings, ...values }));
for (const missing of [{ totalCents: null }, { depositCents: null }, { totalCents: undefined }, { depositCents: undefined }]) {
  assert.throws(() => validateParticipationSettings({ ...settings, ...missing }), /tarif total et l’acompte/);
  assert.throws(() => saveParticipationSettings(empty, { ...settings, ...missing }, t0), /tarif total et l’acompte/);
}
assert.equal(validateParticipationSettings({ eventKey }).enabled, false, 'A setting never opens registration implicitly.');
assert.equal(validateParticipationSettings({ eventKey }).totalCents, null, 'Unknown prices remain null, not zero.');
assert.equal(getOwnParticipation(empty, eventKey, memberId).canRegister, false);
const expectedTerms = { totalCents: 12500, depositCents: 2500 };
assert.throws(() => registerOwnParticipation(empty, { eventKey, memberId, requestId: uid(101), expectedTerms }, t0), error => error.code === 'closed');
let state = saveParticipationSettings(empty, settings, t0);
assert.equal(empty.settings.length, 0, 'Domain functions never mutate their input.');
assert.deepEqual(getOwnParticipation(state, eventKey, memberId).terms, { totalCents: 12500, depositCents: 2500, currency: 'EUR' });
const firstInput = { eventKey, memberId, requestId: uid(101), expectedTerms };
assert.throws(() => registerOwnParticipation(state, { ...firstInput, expectedTerms: undefined }, t0), error => error.code === 'validation');
assert.throws(() => registerOwnParticipation(state, { ...firstInput, expectedTerms: { totalCents: null, depositCents: null } }, t0), /tarif ou l’acompte a changé/);
const first = registerOwnParticipation(state, firstInput, t0);
state = first.state;
assert.equal(first.changed, true); assert.equal(first.cycle, 1);
assert.equal(state.registrations.length, 1);
assert.equal(getOwnParticipation(state, eventKey, memberId).canCancel, true);
assert.equal(getOwnParticipation(state, eventKey, memberId).canRegister, false);
assert.equal(getOwnParticipation(state, eventKey, otherMemberId).ownRegistration, null, 'A member summary does not contain another member registration.');
const denied = getOwnParticipation(state, eventKey, memberId, false);
assert.equal(denied.ownRegistration, null); assert.equal(denied.terms, null); assert.equal(denied.canCancel, false);
assert.equal(registerOwnParticipation(state, firstInput, t1).changed, false, 'Retrying a committed request is a no-op.');
assert.throws(() => registerOwnParticipation(state, { ...firstInput, memberId: otherMemberId }, t1), error => error.code === 'conflict');
assert.throws(() => registerOwnParticipation(state, { ...firstInput, requestId: uid(102) }, t1), /déjà inscrit/);
assert.throws(() => registerOwnParticipation(state, { ...firstInput, amountCents: 1 }, t1), /champ/);

const payment = { registrationId: first.registrationId, cycle: 1, amountCents: 2500, stage: 'deposit', paidOn: '2026-12-01', method: 'Virement fictif', note: '', requestId: uid(201) };
state = addParticipationPayment(state, payment, t1).state;
assert.equal(addParticipationPayment(state, payment, t2).changed, false, 'Payment network retries do not duplicate money.');
assert.throws(() => addParticipationPayment(state, { ...payment, amountCents: 3000 }, t2), error => error.code === 'conflict');
assert.throws(() => addParticipationPayment(state, { ...payment, requestId: firstInput.requestId }, t2), error => error.code === 'conflict');
for (const invalid of [{ amountCents: 0 }, { amountCents: -10 }, { amountCents: 1.1 }, { paidOn: '2026-02-30' }, { stage: 'unapproved' }, { cycle: 2 }, { registrationId: uid(999) }, { isAdmin: true }]) assert.throws(() => addParticipationPayment(state, { ...payment, requestId: uid(202), ...invalid }, t2));
assert.equal(state.ledger.length, 1);
const originalPayment = state.ledger[0];
let summary = getRegistrationCycleSummary(state, first.registrationId, 1);
assert.equal(summary.paidCents, 2500); assert.equal(summary.balanceCents, 10000); assert.equal(summary.depositRemainingCents, 0);
assert.deepEqual(summary, getOwnParticipation(state, eventKey, memberId).ownRegistration, 'Admin and member finances use the same calculation.');
assert.equal(JSON.stringify(summary).includes('requestId'), false);

state = saveParticipationSettings(state, { ...settings, totalCents: 18000, depositCents: 3000 }, t2);
assert.equal(registerOwnParticipation(state, firstInput, t2).changed, false, 'A successful request replays with its original terms after an admin price change.');
assert.throws(() => registerOwnParticipation(state, { ...firstInput, expectedTerms: { totalCents: 18000, depositCents: 3000 } }, t2), error => error.code === 'conflict');
assert.throws(() => registerOwnParticipation(state, { ...firstInput, memberId: otherMemberId, requestId: uid(110) }, t2), /tarif ou l’acompte a changé/, 'A price change between display and submission must be reviewed before a new inscription.');
summary = getOwnParticipation(state, eventKey, memberId);
assert.equal(summary.terms.totalCents, 18000, 'Current terms reflect the administrator edit.');
assert.equal(summary.ownRegistration.totalCents, 12500, 'Existing registrations retain their agreed price.');
const cancellation = { eventKey, memberId, registrationId: first.registrationId, cycle: 1, requestId: uid(301) };
assert.throws(() => cancelOwnParticipation(state, { ...cancellation, memberId: otherMemberId }, t2), error => error.code === 'conflict');
state = cancelOwnParticipation(state, cancellation, t2).state;
assert.equal(state.ledger.length, 1, 'Cancellation does not delete payments or assume a refund.');
assert.equal(cancelOwnParticipation(state, cancellation, t3).changed, false);
assert.throws(() => cancelOwnParticipation(state, { ...cancellation, requestId: uid(302) }, t3), error => error.code === 'conflict');
const reregister = registerOwnParticipation(state, { eventKey, memberId, requestId: uid(103), expectedTerms: { totalCents: 18000, depositCents: 3000 } }, t3);
state = reregister.state;
assert.equal(reregister.registrationId, first.registrationId); assert.equal(reregister.cycle, 2);
assert.equal(state.registrations.length, 1); assert.equal(state.registrations[0].cycles.length, 2);
summary = getOwnParticipation(state, eventKey, memberId).ownRegistration;
assert.equal(summary.totalCents, 18000); assert.equal(summary.depositCents, 3000); assert.equal(summary.paidCents, 0, 'An old cycle payment is not silently transferred to a new registration.');
assert.equal(getRegistrationCycleSummary(state, first.registrationId, 1).paidCents, 2500);
assert.equal(cancelOwnParticipation(state, cancellation, t3).changed, false, 'An old cancellation retry targets its original cycle.');
assert.equal(registerOwnParticipation(state, firstInput, t3).changed, false, 'An old registration retry never creates another cycle.');
assert.throws(() => cancelOwnParticipation(state, { ...cancellation, requestId: uid(303) }, t3), error => error.code === 'conflict');
assert.equal(getOwnParticipation(state, eventKey, memberId).ownRegistration.status, 'registered');

const reversal = { paymentId: originalPayment.id, paidOn: '2026-12-02', note: 'Correction fictive de saisie', requestId: uid(401) };
state = reverseParticipationPayment(state, reversal, t3).state;
assert.equal(state.ledger.length, 2); assert.deepEqual(state.ledger[0], originalPayment, 'The original financial entry is retained.');
assert.equal(state.ledger[1].amountCents, originalPayment.amountCents);
assert.equal(getRegistrationCycleSummary(state, first.registrationId, 1).paidCents, 0);
assert.equal(reverseParticipationPayment(state, reversal, t3).changed, false);
assert.throws(() => reverseParticipationPayment(state, { ...reversal, note: 'Different payload' }, t3), error => error.code === 'conflict');
assert.throws(() => reverseParticipationPayment(state, { ...reversal, requestId: uid(402) }, t3), /déjà été corrigé/);
assert.throws(() => reverseParticipationPayment(state, { ...reversal, paymentId: state.ledger[1].id, requestId: uid(402) }, t3), /versement existant/);
assert.throws(() => validateClubParticipation({ ...state, ledger: [state.ledger[1], state.ledger[0]] }), /corriger|correction/);
assert.throws(() => validateClubParticipation({ ...state, ledger: [state.ledger[0], { ...state.ledger[1], amountCents: 1 }] }), /correction/);
assert.throws(() => validateClubParticipation({ ...state, registrations: [...state.registrations, { ...state.registrations[0], id: uid(91) }] }), /double/);
assert.throws(() => validateClubParticipation({ ...state, registrations: [{ ...state.registrations[0], cycles: [{ ...state.registrations[0].cycles[0], status: 'registered' }, state.registrations[0].cycles[1]] }] }), /annulation|historique/);
assert.throws(() => validateClubParticipation({ ...state, settings: [] }), /absent/);
assert.throws(() => validateClubParticipation({ ...state, version: 2 }), /format/);
assert.throws(() => validateClubParticipation({ ...state, settings: Array.from({ length: 301 }, (_, index) => ({ ...settings, eventKey: `public:test-${index}` })) }), /capacité/);
assert.throws(() => validateClubParticipation({ ...first.state, ledger: Array.from({ length: 5000 }, (_, index) => ({ ...originalPayment, id: uid(10000 + index), requestId: uid(20000 + index), note: 'x'.repeat(500) })) }), /1 Mio/, 'The byte ceiling also applies to an otherwise structurally valid register.');

state = addParticipationPayment(state, { ...payment, cycle: 2, amountCents: 20000, stage: 'balance', paidOn: '2026-12-02', requestId: uid(203) }, t3).state;
assert.equal(getRegistrationCycleSummary(state, first.registrationId).balanceCents, -2000, 'A real overpayment remains visible instead of disappearing.');
state = saveParticipationSettings(state, { ...settings, enabled: false }, t3);
assert.equal(getOwnParticipation(state, eventKey, memberId).canCancel, true, 'Closing new inscriptions never prevents cancellation of the current cycle.');
assert.throws(() => registerOwnParticipation(state, { eventKey, memberId: otherMemberId, requestId: uid(104), expectedTerms }, t3), error => error.code === 'closed');

const unknownKey = 'public:tarif-inconnu';
let unknown = saveParticipationSettings(empty, validateParticipationSettings({ eventKey: unknownKey, enabled: false }), t0);
assert.equal(getOwnParticipation(unknown, unknownKey, memberId).canRegister, false);
assert.throws(() => registerOwnParticipation(unknown, { eventKey: unknownKey, memberId, requestId: uid(501), expectedTerms: { totalCents: null, depositCents: null } }, t0), error => error.code === 'closed');
// A legacy unknown tariff remains readable, but new registrations cannot create this state.
unknown = validateClubParticipation({ ...unknown, registrations: [{ id: uid(504), eventKey: unknownKey, memberId, cycles: [{ cycle: 1, status: 'registered', registeredAt: t0, cancelledAt: '', registerRequestId: uid(501), cancelRequestId: '', totalCents: null, depositCents: null }] }] });
unknown = addParticipationPayment(unknown, { ...payment, registrationId: uid(504), amountCents: 1, requestId: uid(502) }, t1).state;
assert.equal(getOwnParticipation(unknown, unknownKey, memberId).ownRegistration.balanceCents, null, 'Unknown amounts never become a fabricated outstanding balance.');
const free = saveParticipationSettings(empty, validateParticipationSettings({ eventKey, enabled: true, totalCents: 0, depositCents: 0 }), t0);
assert.equal(getOwnParticipation(registerOwnParticipation(free, { eventKey, memberId, requestId: uid(503), expectedTerms: { totalCents: 0, depositCents: 0 } }, t0).state, eventKey, memberId).ownRegistration.balanceCents, 0);
console.log('Participation: strict private schema, default closure, stable IDs, idempotency, exact-cycle cancellation, history, price snapshots, shared financial summaries and append-only payment corrections passed. Synthetic fixtures only.');
