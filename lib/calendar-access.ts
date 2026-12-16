import rawConfiguration from '../github-pages/member-calendar.config.json' with { type: 'json' };
import { validateMemberCalendarConfig } from './member-calendar-config.mjs';
import { validateCalendarEventFields, type PublicEvent } from './public-site-settings.mjs';

export type CalendarScope = 'public' | 'cordir' | 'training';
export type PrivateCalendarScope = Exclude<CalendarScope, 'public'>;
export interface CalendarSession { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string }
export interface CalendarAccess { cordir: boolean; training: boolean }
export interface CalendarExportSelection { from?: string; to?: string; eventId?: string }
export class CalendarAccessError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 0) { super(message); this.name = 'CalendarAccessError'; this.code = code; this.status = status; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function configuration() {
  try { const config = validateMemberCalendarConfig(rawConfiguration); if (config.enabled) return config; } catch { /* Fail closed without exposing configuration details. */ }
  throw new CalendarAccessError('unconfigured', 'La connexion aux agendas privés n’est pas encore activée.');
}
export function isMemberCalendarConfigured(): boolean { try { configuration(); return true; } catch { return false; } }
function errorForStatus(status: number) {
  if (status === 401) return new CalendarAccessError('authentication', 'Connectez-vous avec votre compte adhérent pour ouvrir cet agenda.', status);
  if (status === 403) return new CalendarAccessError('forbidden', 'Votre compte n’est pas autorisé à consulter cet agenda.', status);
  if (status === 400) return new CalendarAccessError('validation', 'Les informations saisies ne permettent pas cette demande.', status);
  return new CalendarAccessError('unavailable', 'Le service des agendas privés est indisponible. Réessayez dans quelques instants.', status);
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
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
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
  if (typeof value.cordir !== 'boolean' || typeof value.training !== 'boolean') throw errorForStatus(503);
  return { cordir: value.cordir, training: value.training };
}
function scopeQuery(scope: PrivateCalendarScope) {
  if (!['cordir', 'training'].includes(scope)) throw errorForStatus(400);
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
