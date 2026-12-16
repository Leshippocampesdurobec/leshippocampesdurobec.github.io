/** Private participation data. Authentication, event visibility and Git CAS are enforced by callers. */
export const PRIVATE_CLUB_PARTICIPATION_PATH = 'club/participation.json';
export const MAX_PARTICIPATION_BYTES = 1024 * 1024;
export const MAX_PARTICIPATION_CENTS = 100_000_000;
const MAX_SETTINGS = 300;
const MAX_REGISTRATIONS = 2000;
const MAX_LEDGER = 5000;
const MAX_CYCLES = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ParticipationSettings {
  eventKey: string; enabled: boolean; totalCents: number | null; depositCents: number | null; currency: 'EUR'; updatedAt: string;
}
export interface RegistrationCycle {
  cycle: number; status: 'registered' | 'cancelled'; registeredAt: string; cancelledAt: string;
  registerRequestId: string; cancelRequestId: string; totalCents: number | null; depositCents: number | null;
}
export interface ClubRegistration { id: string; eventKey: string; memberId: string; cycles: RegistrationCycle[] }
export type PaymentStage = 'deposit' | 'balance' | 'other';
export interface PaymentLedgerEntry {
  id: string; registrationId: string; cycle: number; kind: 'payment' | 'reversal'; amountCents: number; stage: PaymentStage;
  paidOn: string; method: string; note: string; reversesId: string; requestId: string; createdAt: string;
}
export interface ClubParticipationState { version: 1; settings: ParticipationSettings[]; registrations: ClubRegistration[]; ledger: PaymentLedgerEntry[] }
export interface ExpectedParticipationTerms { totalCents: number | null; depositCents: number | null }
export interface RegisterOwnParticipationInput { eventKey: string; memberId: string; requestId: string; expectedTerms: ExpectedParticipationTerms }
export interface CancelOwnParticipationInput { eventKey: string; memberId: string; requestId: string; registrationId: string; cycle: number }
export interface AddPaymentInput {
  registrationId: string; cycle: number; amountCents: number; stage: PaymentStage; paidOn: string; method: string; note: string; requestId: string;
}
export interface ReversePaymentInput { paymentId: string; paidOn: string; note: string; requestId: string }
export interface ParticipationMutation { state: ClubParticipationState; changed: boolean; registrationId: string; cycle: number }
export interface OwnRegistration {
  id: string; cycle: number; status: 'registered' | 'cancelled'; registeredAt: string; cancelledAt: string;
  totalCents: number | null; depositCents: number | null; paidCents: number; balanceCents: number | null; depositRemainingCents: number | null;
}
export interface ParticipationTerms { totalCents: number | null; depositCents: number | null; currency: 'EUR' }
export interface OwnParticipationSummary { eventKey: string; terms: ParticipationTerms | null; ownRegistration: OwnRegistration | null; canRegister: boolean; canCancel: boolean; reason: string }

export class ClubParticipationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = 'ClubParticipationError'; this.code = code; }
}
function invalid(message = 'Les informations de participation sont invalides.'): never { throw new ClubParticipationError('validation', message); }
function conflict(message: string): never { throw new ClubParticipationError('conflict', message); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('La participation contient un champ non pris en charge.');
}
function uuid(value: unknown, optional = false): string {
  if (optional && (value === '' || value === undefined)) return '';
  if (typeof value !== 'string' || !UUID.test(value)) invalid('L’identifiant de participation est invalide.');
  return value.toLowerCase();
}
function text(value: unknown, maximum: number): string {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) invalid('Le texte de suivi est invalide ou trop long.');
  return value.trim();
}
function timestamp(value: unknown, optional = false): string {
  if (optional && (value === '' || value === undefined)) return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) || value.startsWith('0000')) invalid('La date du suivi est invalide.');
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== value.slice(0, 19)) invalid('La date du suivi est invalide.');
  return parsed.toISOString();
}
function day(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) invalid('Renseignez une date de versement valide.');
  const parsed = new Date(value + 'T12:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) invalid('Renseignez une date de versement valide.');
  return value;
}
function cents(value: unknown, nullable = false): number | null {
  if (nullable && (value === null || value === undefined)) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (nullable ? 0 : 1) || value > MAX_PARTICIPATION_CENTS) invalid('Le montant doit être un nombre entier de centimes dans la limite autorisée.');
  return value;
}
function prices(raw: Record<string, unknown>) {
  const totalCents = cents(raw.totalCents, true), depositCents = cents(raw.depositCents, true);
  if (totalCents !== null && depositCents !== null && depositCents > totalCents) invalid('L’acompte prévu ne peut pas dépasser le tarif total.');
  return { totalCents, depositCents };
}
function cycleNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > MAX_CYCLES) invalid('Le cycle d’inscription est invalide.');
  return value;
}
function array(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) invalid('Le registre des participations dépasse la capacité autorisée.');
  return value;
}
function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length) invalid(`Le registre contient ${label} en double.`);
}
export function validateEventKey(value: unknown): string {
  if (typeof value !== 'string' || value.length > 127) invalid('La référence d’événement est invalide.');
  if (/^public:[a-z0-9][a-z0-9_-]{0,119}$/.test(value)) return value;
  if (value.startsWith('private:') && UUID.test(value.slice(8)) && value === value.toLowerCase()) return value;
  return invalid('La référence d’événement doit désigner un événement public ou privé identifié.');
}
export function validateParticipationSettings(value: unknown): ParticipationSettings {
  const raw = object(value); fields(raw, ['eventKey', 'enabled', 'totalCents', 'depositCents', 'currency', 'updatedAt']);
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('L’ouverture des inscriptions est invalide.');
  if (raw.currency !== undefined && raw.currency !== 'EUR') invalid('Les montants du club sont exprimés en euros.');
  const amounts = prices(raw);
  if (raw.enabled === true && (amounts.totalCents === null || amounts.depositCents === null)) invalid('Renseignez le tarif total et l’acompte avant d’ouvrir les inscriptions. Indiquez 0 si l’événement est gratuit ou sans acompte.');
  return { eventKey: validateEventKey(raw.eventKey), enabled: raw.enabled === true, ...amounts, currency: 'EUR', updatedAt: timestamp(raw.updatedAt, true) };
}
function validateCycle(value: unknown): RegistrationCycle {
  const raw = object(value);
  fields(raw, ['cycle', 'status', 'registeredAt', 'cancelledAt', 'registerRequestId', 'cancelRequestId', 'totalCents', 'depositCents']);
  if (raw.status !== 'registered' && raw.status !== 'cancelled') invalid('Le statut d’inscription est invalide.');
  const registeredAt = timestamp(raw.registeredAt), cancelledAt = timestamp(raw.cancelledAt, true);
  const cancelRequestId = uuid(raw.cancelRequestId, true);
  if (raw.status === 'cancelled' ? !cancelledAt || !cancelRequestId || cancelledAt < registeredAt : Boolean(cancelledAt || cancelRequestId)) invalid('L’historique d’annulation est incohérent.');
  return { cycle: cycleNumber(raw.cycle), status: raw.status, registeredAt, cancelledAt, registerRequestId: uuid(raw.registerRequestId), cancelRequestId, ...prices(raw) };
}
function validateRegistration(value: unknown): ClubRegistration {
  const raw = object(value); fields(raw, ['id', 'eventKey', 'memberId', 'cycles']);
  const cycles = array(raw.cycles, MAX_CYCLES).map(validateCycle);
  if (!cycles.length || cycles.some((cycle, index) => cycle.cycle !== index + 1 || index < cycles.length - 1 && cycle.status !== 'cancelled' || index > 0 && cycle.registeredAt < cycles[index - 1].cancelledAt)) invalid('L’historique des inscriptions est incohérent.');
  return { id: uuid(raw.id), eventKey: validateEventKey(raw.eventKey), memberId: uuid(raw.memberId), cycles };
}
function validateLedgerEntry(value: unknown): PaymentLedgerEntry {
  const raw = object(value);
  fields(raw, ['id', 'registrationId', 'cycle', 'kind', 'amountCents', 'stage', 'paidOn', 'method', 'note', 'reversesId', 'requestId', 'createdAt']);
  if (raw.kind !== 'payment' && raw.kind !== 'reversal') invalid('Le type de mouvement est invalide.');
  if (!['deposit', 'balance', 'other'].includes(String(raw.stage))) invalid('Choisissez une étape de versement valide.');
  const reversesId = uuid(raw.reversesId, true);
  if (raw.kind === 'reversal' ? !reversesId : Boolean(reversesId)) invalid('Le mouvement de correction est invalide.');
  return {
    id: uuid(raw.id), registrationId: uuid(raw.registrationId), cycle: cycleNumber(raw.cycle), kind: raw.kind,
    amountCents: cents(raw.amountCents) as number, stage: raw.stage as PaymentStage, paidOn: day(raw.paidOn), method: text(raw.method, 80), note: text(raw.note, 500),
    reversesId, requestId: uuid(raw.requestId), createdAt: timestamp(raw.createdAt),
  };
}
export function emptyClubParticipation(): ClubParticipationState { return { version: 1, settings: [], registrations: [], ledger: [] }; }
export function validateClubParticipation(value: unknown): ClubParticipationState {
  const raw = object(value); fields(raw, ['version', 'settings', 'registrations', 'ledger']);
  if (raw.version !== 1) invalid('Le format du registre des participations n’est pas pris en charge.');
  const settings = array(raw.settings, MAX_SETTINGS).map(validateParticipationSettings);
  const registrations = array(raw.registrations, MAX_REGISTRATIONS).map(validateRegistration);
  const ledger = array(raw.ledger, MAX_LEDGER).map(validateLedgerEntry);
  unique(settings.map(item => item.eventKey), 'des réglages d’événement');
  unique(registrations.map(item => item.id), 'des identifiants d’inscription');
  unique(registrations.map(item => `${item.eventKey}/${item.memberId}`), 'des inscriptions pour le même adhérent et le même événement');
  unique(ledger.map(item => item.id), 'des identifiants de versement');
  const requestIds = registrations.flatMap(item => item.cycles.flatMap(cycle => [cycle.registerRequestId, cycle.cancelRequestId].filter(Boolean)));
  unique([...requestIds, ...ledger.map(item => item.requestId)], 'des clés de demande');
  const settingsKeys = new Set(settings.map(item => item.eventKey));
  if (registrations.some(item => !settingsKeys.has(item.eventKey))) invalid('Une inscription est rattachée à un événement absent des réglages.');
  const registrationsById = new Map(registrations.map(item => [item.id, item]));
  const seenEntries = new Map<string, PaymentLedgerEntry>(), reversed = new Set<string>();
  for (const entry of ledger) {
    const registration = registrationsById.get(entry.registrationId), cycle = registration?.cycles[entry.cycle - 1];
    if (!cycle || entry.createdAt < cycle.registeredAt) invalid('Un versement est rattaché à une inscription absente ou incohérente.');
    if (entry.kind === 'reversal') {
      const original = seenEntries.get(entry.reversesId);
      if (!original || original.kind !== 'payment' || reversed.has(original.id) || original.registrationId !== entry.registrationId || original.cycle !== entry.cycle || original.amountCents !== entry.amountCents || original.stage !== entry.stage || original.method !== entry.method || entry.createdAt < original.createdAt) invalid('Une correction doit annuler exactement un versement existant, une seule fois.');
      reversed.add(original.id);
    }
    seenEntries.set(entry.id, entry);
  }
  const result: ClubParticipationState = { version: 1, settings, registrations, ledger };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > MAX_PARTICIPATION_BYTES) invalid('Le registre des participations dépasse 1 Mio. Aucun historique ne sera supprimé automatiquement.');
  return result;
}

/** Server callers must first derive the member UUID from the verified account, and verify event visibility. */
function requestInput(value: unknown): Pick<RegisterOwnParticipationInput, 'eventKey' | 'memberId' | 'requestId'> {
  const raw = object(value); fields(raw, ['eventKey', 'memberId', 'requestId']);
  return { eventKey: validateEventKey(raw.eventKey), memberId: uuid(raw.memberId), requestId: uuid(raw.requestId) };
}
type PreviousRequest = { kind: 'register' | 'cancel'; registration: ClubRegistration; cycle: RegistrationCycle } | { kind: 'payment'; entry: PaymentLedgerEntry };
function previousRequest(state: ClubParticipationState, requestId: string): PreviousRequest | undefined {
  for (const registration of state.registrations) for (const cycle of registration.cycles) {
    if (cycle.registerRequestId === requestId) return { kind: 'register', registration, cycle };
    if (cycle.cancelRequestId === requestId) return { kind: 'cancel', registration, cycle };
  }
  const entry = state.ledger.find(item => item.requestId === requestId);
  return entry ? { kind: 'payment', entry } : undefined;
}
function mutation(state: ClubParticipationState, changed: boolean, registrationId: string, cycle: number): ParticipationMutation {
  return { state: changed ? validateClubParticipation(state) : state, changed, registrationId, cycle };
}
export function registerOwnParticipation(value: ClubParticipationState, input: RegisterOwnParticipationInput, now = new Date().toISOString()): ParticipationMutation {
  const state = validateClubParticipation(value), raw = object(input); fields(raw, ['eventKey', 'memberId', 'requestId', 'expectedTerms']);
  const expected = object(raw.expectedTerms); fields(expected, ['totalCents', 'depositCents']);
  if (!Object.hasOwn(expected, 'totalCents') || !Object.hasOwn(expected, 'depositCents') || expected.totalCents === undefined || expected.depositCents === undefined) invalid('Relisez le tarif et l’acompte avant de confirmer l’inscription.');
  const checked = { ...requestInput({ eventKey: raw.eventKey, memberId: raw.memberId, requestId: raw.requestId }), expectedTerms: prices(expected) }, at = timestamp(now);
  const previous = previousRequest(state, checked.requestId);
  if (previous) {
    if (previous.kind !== 'register' || previous.registration.memberId !== checked.memberId || previous.registration.eventKey !== checked.eventKey || previous.cycle.totalCents !== checked.expectedTerms.totalCents || previous.cycle.depositCents !== checked.expectedTerms.depositCents) conflict('Cette clé de demande a déjà servi à une autre opération ou à d’autres conditions.');
    return mutation(state, false, previous.registration.id, previous.cycle.cycle);
  }
  const settings = state.settings.find(item => item.eventKey === checked.eventKey);
  if (!settings?.enabled) throw new ClubParticipationError('closed', 'Les inscriptions ne sont pas ouvertes pour cet événement.');
  if (settings.totalCents === null || settings.depositCents === null) invalid('Le tarif total et l’acompte doivent être précisés avant toute nouvelle inscription.');
  if (settings.totalCents !== checked.expectedTerms.totalCents || settings.depositCents !== checked.expectedTerms.depositCents) conflict('Le tarif ou l’acompte a changé. Rechargez les conditions et confirmez-les avant de vous inscrire.');
  const existing = state.registrations.find(item => item.memberId === checked.memberId && item.eventKey === checked.eventKey);
  if (existing?.cycles.at(-1)?.status === 'registered') conflict('Vous êtes déjà inscrit à cet événement. Rechargez votre inscription.');
  const cycle: RegistrationCycle = { cycle: (existing?.cycles.length ?? 0) + 1, status: 'registered', registeredAt: at, cancelledAt: '', registerRequestId: checked.requestId, cancelRequestId: '', totalCents: settings.totalCents, depositCents: settings.depositCents };
  const registration: ClubRegistration = { id: existing?.id ?? crypto.randomUUID(), eventKey: checked.eventKey, memberId: checked.memberId, cycles: [...(existing?.cycles ?? []), cycle] };
  state.registrations = existing ? state.registrations.map(item => item.id === existing.id ? registration : item) : [...state.registrations, registration];
  return mutation(state, true, registration.id, cycle.cycle);
}
export function cancelOwnParticipation(value: ClubParticipationState, input: CancelOwnParticipationInput, now = new Date().toISOString()): ParticipationMutation {
  const state = validateClubParticipation(value), raw = object(input); fields(raw, ['eventKey', 'memberId', 'requestId', 'registrationId', 'cycle']);
  const checked = { ...requestInput({ eventKey: raw.eventKey, memberId: raw.memberId, requestId: raw.requestId }), registrationId: uuid(raw.registrationId), cycle: cycleNumber(raw.cycle) }, at = timestamp(now);
  const previous = previousRequest(state, checked.requestId);
  if (previous) {
    if (previous.kind !== 'cancel' || previous.registration.memberId !== checked.memberId || previous.registration.eventKey !== checked.eventKey || previous.registration.id !== checked.registrationId || previous.cycle.cycle !== checked.cycle) conflict('Cette clé de demande a déjà servi à une autre opération.');
    return mutation(state, false, checked.registrationId, checked.cycle);
  }
  const registration = state.registrations.find(item => item.id === checked.registrationId && item.memberId === checked.memberId && item.eventKey === checked.eventKey);
  const current = registration?.cycles.at(-1);
  if (!registration || !current || current.cycle !== checked.cycle || current.status !== 'registered') conflict('Cette inscription a changé. Rechargez-la avant de demander son annulation.');
  registration.cycles = registration.cycles.map(cycle => cycle.cycle === checked.cycle ? { ...cycle, status: 'cancelled', cancelledAt: at, cancelRequestId: checked.requestId } : cycle);
  return mutation(state, true, registration.id, checked.cycle);
}
export function saveParticipationSettings(value: ClubParticipationState, input: ParticipationSettings, now = new Date().toISOString()): ClubParticipationState {
  const state = validateClubParticipation(value), settings = { ...validateParticipationSettings(input), updatedAt: timestamp(now) };
  state.settings = state.settings.some(item => item.eventKey === settings.eventKey) ? state.settings.map(item => item.eventKey === settings.eventKey ? settings : item) : [...state.settings, settings];
  // Existing cycles keep the amounts agreed at registration; edits apply to later registrations.
  return validateClubParticipation(state);
}
function paymentInput(input: unknown): AddPaymentInput {
  const raw = object(input); fields(raw, ['registrationId', 'cycle', 'amountCents', 'stage', 'paidOn', 'method', 'note', 'requestId']);
  if (!['deposit', 'balance', 'other'].includes(String(raw.stage))) invalid('Choisissez une étape de versement valide.');
  return { registrationId: uuid(raw.registrationId), cycle: cycleNumber(raw.cycle), amountCents: cents(raw.amountCents) as number, stage: raw.stage as PaymentStage, paidOn: day(raw.paidOn), method: text(raw.method, 80), note: text(raw.note, 500), requestId: uuid(raw.requestId) };
}
/** Admin-only entry point: browser GitHub metadata gates and the GitHub API enforce administrator access. */
export function addParticipationPayment(value: ClubParticipationState, input: AddPaymentInput, now = new Date().toISOString()): ParticipationMutation {
  const state = validateClubParticipation(value), checked = paymentInput(input), at = timestamp(now), previous = previousRequest(state, checked.requestId);
  if (previous) {
    if (previous.kind !== 'payment' || previous.entry.kind !== 'payment' || Object.entries(checked).some(([key, val]) => previous.entry[key as keyof PaymentLedgerEntry] !== val)) conflict('Cette clé de demande a déjà servi à un autre versement ou à une autre opération.');
    return mutation(state, false, checked.registrationId, checked.cycle);
  }
  if (!state.registrations.find(item => item.id === checked.registrationId)?.cycles.some(item => item.cycle === checked.cycle)) invalid('Choisissez une inscription existante pour ce versement.');
  state.ledger.push({ id: crypto.randomUUID(), ...checked, kind: 'payment', reversesId: '', createdAt: at });
  return mutation(state, true, checked.registrationId, checked.cycle);
}
/** Correcting a manual entry appends an exact reversal. It never deletes a payment or initiates a refund. */
export function reverseParticipationPayment(value: ClubParticipationState, input: ReversePaymentInput, now = new Date().toISOString()): ParticipationMutation {
  const state = validateClubParticipation(value), raw = object(input); fields(raw, ['paymentId', 'paidOn', 'note', 'requestId']);
  const checked: ReversePaymentInput = { paymentId: uuid(raw.paymentId), paidOn: day(raw.paidOn), note: text(raw.note, 500), requestId: uuid(raw.requestId) }, at = timestamp(now);
  const previous = previousRequest(state, checked.requestId);
  if (previous) {
    if (previous.kind !== 'payment' || previous.entry.kind !== 'reversal' || previous.entry.reversesId !== checked.paymentId || previous.entry.paidOn !== checked.paidOn || previous.entry.note !== checked.note) conflict('Cette clé de demande a déjà servi à une autre correction ou opération.');
    return mutation(state, false, previous.entry.registrationId, previous.entry.cycle);
  }
  const original = state.ledger.find(item => item.id === checked.paymentId);
  if (!original || original.kind !== 'payment') invalid('Choisissez un versement existant à corriger.');
  if (state.ledger.some(item => item.reversesId === original.id)) conflict('Ce versement a déjà été corrigé. Rechargez le suivi.');
  state.ledger.push({ ...original, id: crypto.randomUUID(), kind: 'reversal', paidOn: checked.paidOn, note: checked.note, reversesId: original.id, requestId: checked.requestId, createdAt: at });
  return mutation(state, true, original.registrationId, original.cycle);
}
function cycleSummary(state: ClubParticipationState, registration: ClubRegistration | undefined, cycle: RegistrationCycle | undefined): OwnRegistration | null {
  if (!registration || !cycle) return null;
  const paidCents = state.ledger.filter(item => item.registrationId === registration.id && item.cycle === cycle.cycle).reduce((total, entry) => total + (entry.kind === 'payment' ? entry.amountCents : -entry.amountCents), 0);
  return { id: registration.id, cycle: cycle.cycle, status: cycle.status, registeredAt: cycle.registeredAt, cancelledAt: cycle.cancelledAt, totalCents: cycle.totalCents, depositCents: cycle.depositCents, paidCents, balanceCents: cycle.totalCents === null ? null : cycle.totalCents - paidCents, depositRemainingCents: cycle.depositCents === null ? null : Math.max(0, cycle.depositCents - paidCents) };
}
/** Administration and member summaries share exactly the same per-cycle calculation. */
export function getRegistrationCycleSummary(value: ClubParticipationState, registrationId: string, cycle?: number): OwnRegistration | null {
  const state = validateClubParticipation(value), checkedId = uuid(registrationId), checkedCycle = cycle === undefined ? undefined : cycleNumber(cycle);
  const registration = state.registrations.find(item => item.id === checkedId);
  return cycleSummary(state, registration, checkedCycle === undefined ? registration?.cycles.at(-1) : registration?.cycles.find(item => item.cycle === checkedCycle));
}
export function getOwnParticipation(value: ClubParticipationState, eventKey: string, memberId: string, eligible = true): OwnParticipationSummary {
  const state = validateClubParticipation(value), key = validateEventKey(eventKey), checkedMember = uuid(memberId);
  if (!eligible) return { eventKey: key, terms: null, ownRegistration: null, canRegister: false, canCancel: false, reason: 'Cet événement n’est pas accessible à votre compte.' };
  const settings = state.settings.find(item => item.eventKey === key), registration = state.registrations.find(item => item.eventKey === key && item.memberId === checkedMember), cycle = registration?.cycles.at(-1);
  const active = cycle?.status === 'registered', exhausted = (registration?.cycles.length ?? 0) >= MAX_CYCLES;
  const terms: ParticipationTerms | null = settings ? { totalCents: settings.totalCents, depositCents: settings.depositCents, currency: 'EUR' } : null;
  return { eventKey: key, terms, ownRegistration: cycleSummary(state, registration, cycle), canRegister: Boolean(settings?.enabled && settings.totalCents !== null && settings.depositCents !== null && !active && !exhausted), canCancel: Boolean(active), reason: active ? 'Vous êtes inscrit à cet événement.' : !settings?.enabled ? 'Les inscriptions ne sont pas ouvertes pour cet événement.' : exhausted ? 'Le nombre maximal de réinscriptions est atteint. Contactez un administrateur.' : cycle ? 'Votre inscription précédente a été annulée. Vous pouvez vous réinscrire.' : 'Les inscriptions sont ouvertes.' };
}
