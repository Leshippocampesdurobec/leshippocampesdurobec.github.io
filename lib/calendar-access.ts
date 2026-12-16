import rawConfiguration from '../github-pages/member-calendar.config.json' with { type: 'json' };
import { validateMemberCalendarConfig } from './member-calendar-config.mjs';
import { validateCalendarEventFields, type PublicEvent } from './public-site-settings.mjs';
import { validateEventKey, MAX_PARTICIPATION_CENTS, type OwnParticipationSummary, type OwnRegistration } from './club-participation';
export type { OwnParticipationSummary, OwnRegistration } from './club-participation';

export type CalendarScope = 'public' | 'members' | 'cordir' | 'training';
export type PrivateCalendarScope = Exclude<CalendarScope, 'public'>;
export interface CalendarSession { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string }
export interface CalendarAccess { members: boolean; cordir: boolean; training: boolean; displayName: string }
export interface CalendarExportSelection { from?: string; to?: string; eventId?: string }
export interface MyParticipation { eventKey: string; event: PublicEvent | null; summary: OwnParticipationSummary }
export class CalendarAccessError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 0) { super(message); this.name = 'CalendarAccessError'; this.code = code; this.status = status; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function configuration() {
  try { const config = validateMemberCalendarConfig(rawConfiguration); if (config.enabled) return config; } catch { /* Fail closed without exposing configuration details. */ }
  throw new CalendarAccessError('unconfigured', 'La connexion à l’espace membre n’est pas encore activée.');
}
export function isMemberCalendarConfigured(): boolean { try { configuration(); return true; } catch { return false; } }
function errorForStatus(status: number) {
  if (status === 401) return new CalendarAccessError('authentication', 'Connectez-vous avec votre compte adhérent pour continuer.', status);
  if (status === 403) return new CalendarAccessError('forbidden', 'Votre compte n’est pas autorisé à effectuer cette demande.', status);
  if (status === 409) return new CalendarAccessError('conflict', 'La situation a changé. Actualisez votre inscription avant de réessayer.', status);
  if (status === 400) return new CalendarAccessError('validation', 'Les informations saisies ne permettent pas cette demande.', status);
  return new CalendarAccessError('unavailable', 'Le service des membres est indisponible. Vérifiez votre situation avant de réessayer une inscription.', status);
}
async function request(path: string, options: { token?: string; body?: object; method?: string; signal?: AbortSignal; auth?: boolean } = {}): Promise<Response> {
  const config = configuration();
  const base = options.auth ? `${config.supabaseUrl}/auth/v1` : `${config.supabaseUrl}/functions/v1/member-agenda`;
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: options.method || (options.body ? 'POST' : 'GET'),
      headers: { apikey: config.publishableKey, ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}), ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(options.body && !options.auth ? 35000 : 15000)]) : AbortSignal.timeout(options.body && !options.auth ? 35000 : 15000),
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw errorForStatus(503);
  }
  if (!response.ok) throw errorForStatus(response.status);
  return response;
}
async function json(response: Response): Promise<Record<string, unknown>> {
  const body = await response.text();
  if (body.length > 1024 * 1024) throw errorForStatus(503);
  try { const value: unknown = JSON.parse(body); if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>; } catch { /* Sanitized below. */ }
  throw errorForStatus(503);
}
function sessionFromResponse(value: Record<string, unknown>): CalendarSession {
  const user = value.user as Record<string, unknown> | undefined;
  if (!user || typeof user.id !== 'string' || !UUID.test(user.id) || typeof user.email !== 'string' || typeof value.access_token !== 'string' || typeof value.refresh_token !== 'string' || value.access_token.length > 12000 || value.refresh_token.length > 12000) throw errorForStatus(503);
  const expiresAt = typeof value.expires_at === 'number' ? value.expires_at * 1000 : Date.now() + Number(value.expires_in) * 1000;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw errorForStatus(401);
  return { accessToken: value.access_token, refreshToken: value.refresh_token, expiresAt, userId: user.id, email: user.email };
}
export async function signInMemberCalendar(email: string, password: string, signal?: AbortSignal): Promise<CalendarSession> {
  if (!email.trim() || !password) throw new CalendarAccessError('validation', 'Renseignez votre adresse e-mail et votre mot de passe.', 400);
  try { return sessionFromResponse(await json(await request('/token?grant_type=password', { auth: true, body: { email: email.trim(), password }, signal }))); }
  catch (error) {
    if (error instanceof CalendarAccessError && [400, 401, 403, 422].includes(error.status)) throw new CalendarAccessError('authentication', 'Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe, ou contactez le club.', 401);
    throw error;
  }
}
export async function refreshMemberCalendarSession(session: CalendarSession, signal?: AbortSignal): Promise<CalendarSession> {
  let next: CalendarSession;
  try { next = sessionFromResponse(await json(await request('/token?grant_type=refresh_token', { auth: true, body: { refresh_token: session.refreshToken }, signal }))); }
  catch (error) { if (error instanceof CalendarAccessError && [400, 401, 403, 422].includes(error.status)) throw errorForStatus(401); throw error; }
  if (next.userId !== session.userId) throw errorForStatus(401);
  return next;
}
export async function signOutMemberCalendar(session: CalendarSession): Promise<void> {
  await request('/logout?scope=local', { auth: true, token: session.accessToken, method: 'POST' });
}
export async function fetchMemberCalendarAccess(session: CalendarSession, signal?: AbortSignal): Promise<CalendarAccess> {
  const value = await json(await request('/session', { token: session.accessToken, signal }));
  if (typeof value.members !== 'boolean' || typeof value.cordir !== 'boolean' || typeof value.training !== 'boolean' || typeof value.displayName !== 'string' || value.displayName.length > 170) throw errorForStatus(503);
  return { members: value.members, cordir: value.cordir, training: value.training, displayName: value.displayName };
}
function scopeQuery(scope: PrivateCalendarScope) {
  if (!['members', 'cordir', 'training'].includes(scope)) throw errorForStatus(400);
  return new URLSearchParams({ scope });
}
export async function fetchMemberCalendarEvents(session: CalendarSession, scope: PrivateCalendarScope, signal?: AbortSignal): Promise<PublicEvent[]> {
  const value = await json(await request(`/events?${scopeQuery(scope)}`, { token: session.accessToken, signal }));
  if (value.scope !== scope || !Array.isArray(value.events) || value.events.length > 150) throw errorForStatus(503);
  try {
    const events = value.events.map(event => {
      if (!event || typeof event !== 'object' || event.audience !== scope) throw errorForStatus(503);
      return validateCalendarEventFields(event);
    });
    if (new Set(events.map(event => event.id)).size !== events.length) throw errorForStatus(503);
    return events;
  } catch { throw errorForStatus(503); }
}
export async function exportMemberCalendar(session: CalendarSession, scope: PrivateCalendarScope, selection: CalendarExportSelection, signal?: AbortSignal): Promise<string> {
  const query = scopeQuery(scope);
  for (const [key, value] of Object.entries(selection)) {
    if (!['from', 'to', 'eventId'].includes(key) || typeof value !== 'string' || value.length > 120) throw errorForStatus(400);
    if (value) query.set(key, value);
  }
  const response = await request(`/export?${query}`, { token: session.accessToken, signal });
  const calendar = await response.text();
  if (calendar.length > 1024 * 1024 || !calendar.startsWith('BEGIN:VCALENDAR\r\n') || !calendar.endsWith('END:VCALENDAR\r\n')) throw errorForStatus(503);
  return calendar;
}

function ownSummary(value: unknown, expectedKey?: string): OwnParticipationSummary {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    const data = value as Record<string, unknown>;
    const eventKey = validateEventKey(data.eventKey);
    if (expectedKey && eventKey !== expectedKey) throw new Error();
    if (typeof data.canRegister !== 'boolean' || typeof data.canCancel !== 'boolean' || typeof data.reason !== 'string' || data.reason.length > 500) throw new Error();
    const amount = (input: unknown, nullable = true, signed = false): number | null => {
      if (nullable && input === null) return null;
      if (typeof input !== 'number' || !Number.isSafeInteger(input) || (!signed && input < 0) || Math.abs(input) > MAX_PARTICIPATION_CENTS * 5000) throw new Error();
      return input;
    };
    const timestamp = (input: unknown, optional = false): string => {
      if (optional && input === '') return '';
      if (typeof input !== 'string' || input.length > 40 || !Number.isFinite(Date.parse(input))) throw new Error();
      return input;
    };
    let ownRegistration: OwnRegistration | null = null;
    if (data.ownRegistration !== null) {
      if (!data.ownRegistration || typeof data.ownRegistration !== 'object' || Array.isArray(data.ownRegistration)) throw new Error();
      const own = data.ownRegistration as Record<string, unknown>;
      if (typeof own.id !== 'string' || !UUID.test(own.id) || !Number.isInteger(own.cycle) || Number(own.cycle) < 1 || Number(own.cycle) > 50 || !['registered', 'cancelled'].includes(String(own.status))) throw new Error();
      ownRegistration = {
        id: own.id, cycle: Number(own.cycle), status: own.status as OwnRegistration['status'],
        registeredAt: timestamp(own.registeredAt), cancelledAt: timestamp(own.cancelledAt, true),
        totalCents: amount(own.totalCents), depositCents: amount(own.depositCents), paidCents: amount(own.paidCents, false)!,
        balanceCents: amount(own.balanceCents, true, true), depositRemainingCents: amount(own.depositRemainingCents),
      };
    }
    let terms: OwnParticipationSummary['terms'] = null;
    if (data.terms !== null) {
      if (!data.terms || typeof data.terms !== 'object' || Array.isArray(data.terms)) throw new Error();
      const source = data.terms as Record<string, unknown>;
      if (source.currency !== 'EUR') throw new Error();
      terms = { totalCents: amount(source.totalCents), depositCents: amount(source.depositCents), currency: 'EUR' };
    }
    return { eventKey, ownRegistration, terms, canRegister: data.canRegister, canCancel: data.canCancel, reason: data.reason };
  } catch { throw errorForStatus(503); }
}
function participationKey(input: string): string {
  try { return validateEventKey(input); } catch { throw errorForStatus(400); }
}
export async function fetchOwnParticipation(session: CalendarSession, eventKey: string, signal?: AbortSignal): Promise<OwnParticipationSummary> {
  const key = participationKey(eventKey);
  return ownSummary(await json(await request(`/participation?${new URLSearchParams({ eventKey: key })}`, { token: session.accessToken, signal })), key);
}
export async function fetchMyParticipations(session: CalendarSession, signal?: AbortSignal): Promise<MyParticipation[]> {
  const data = await json(await request('/my-participations', { token: session.accessToken, signal }));
  if (!Array.isArray(data.items) || data.items.length > 2000) throw errorForStatus(503);
  try {
    const result = data.items.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error();
      const eventKey = validateEventKey(item.eventKey);
      const event = item.event === null ? null : validateCalendarEventFields(item.event);
      if (event && eventKey.slice(eventKey.indexOf(':') + 1) !== event.id) throw new Error();
      return { eventKey, event, summary: ownSummary(item.summary, eventKey) };
    });
    if (new Set(result.map(item => item.eventKey)).size !== result.length) throw new Error();
    return result;
  } catch { throw errorForStatus(503); }
}
export async function registerSelf(session: CalendarSession, input: { eventKey: string; requestId: string; expectedTerms: { totalCents: number | null; depositCents: number | null } }, signal?: AbortSignal): Promise<OwnParticipationSummary> {
  const eventKey = participationKey(input.eventKey);
  if (!UUID.test(input.requestId)) throw errorForStatus(400);
  return ownSummary(await json(await request('/register', { token: session.accessToken, body: { eventKey, requestId: input.requestId, expectedTerms: input.expectedTerms }, signal })), eventKey);
}
export async function cancelSelf(session: CalendarSession, input: { eventKey: string; registrationId: string; cycle: number; requestId: string }, signal?: AbortSignal): Promise<OwnParticipationSummary> {
  const eventKey = participationKey(input.eventKey);
  if (!UUID.test(input.registrationId) || !UUID.test(input.requestId) || !Number.isInteger(input.cycle) || input.cycle < 1 || input.cycle > 50) throw errorForStatus(400);
  return ownSummary(await json(await request('/cancel', { token: session.accessToken, body: { eventKey, registrationId: input.registrationId, cycle: input.cycle, requestId: input.requestId }, signal })), eventKey);
}
