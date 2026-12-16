import rawConfiguration from '../github-pages/member-calendar.config.json' with { type: 'json' };
import { validateMemberCalendarConfig } from './member-calendar-config.mjs';
import { CalendarAccessError, type CalendarSession } from './calendar-access.ts';

export type MemberAuthAction =
  | { kind: 'token_hash'; purpose: 'invite' | 'recovery'; tokenHash: string }
  | { kind: 'session'; purpose: 'invite' | 'recovery'; accessToken: string; refreshToken: string; expiresAt: number }
  | { kind: 'invalid' };
export interface MemberAuthReturn { action: MemberAuthAction | null; cleanUrl: string }
export interface MemberAccountAuthOptions {
  configuration?: unknown | (() => unknown);
  fetcher?: typeof fetch;
  now?: () => number;
}

export const MEMBER_AUTH_RETURN_URL = 'https://leshippocampesdurobec.github.io/membres/';
const RETURN_ORIGIN = new URL(MEMBER_AUTH_RETURN_URL).origin;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL = /[\u0000-\u0020\u007f]/;
const HASH_TOKEN = /^[A-Za-z0-9_-]{20,1024}$/;
const ACCESS_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const REFRESH_TOKEN = /^[A-Za-z0-9_.~-]{8,12000}$/;
const MAX_RESPONSE_BYTES = 256 * 1024;
const AUTH_KEYS = new Set([
  'token_hash', 'token', 'type', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
  'error', 'error_code', 'error_description', 'error_uri', 'code', 'code_verifier', 'code_challenge',
  'code_challenge_method', 'provider_token', 'provider_refresh_token', 'id_token',
  'redirect_to', 'redirect_uri', 'redirect_url', 'sb',
]);
const AUTH_CONTEXT_KEYS = new Set(['state', 'scope', 'next', 'provider']);
const CALLBACK_KEYS = new Set(['token_hash', 'type', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'sb']);

function normalizedKey(value: string): string {
  // Decode a second time for cleanup only. Such noncanonical field names are
  // rejected below, but must not leave a token behind in the address bar.
  let result = value;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { const decoded = decodeURIComponent(result); if (decoded === result) break; result = decoded; } catch { break; }
  }
  // A malformed hash-router callback such as #/route?access_token=... is
  // invalid, yet still needs cleanup instead of retaining the bearer token.
  return result.replace(/[\u0000-\u0020\u007f]/g, '').split(/[?&#]/).at(-1)!.toLowerCase();
}
function isAuthKey(key: string) { return AUTH_KEYS.has(normalizedKey(key)); }
function stripAuth(params: URLSearchParams): { changed: boolean; value: string } {
  const clean = new URLSearchParams(); let changed = false;
  for (const [key, value] of params) {
    if (AUTH_KEYS.has(normalizedKey(key)) || AUTH_CONTEXT_KEYS.has(normalizedKey(key))) changed = true;
    else clean.append(key, value);
  }
  return { changed, value: clean.toString() };
}
function validAccessToken(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 12000 && ACCESS_TOKEN.test(value);
}
function validRefreshToken(value: unknown): value is string {
  return typeof value === 'string' && REFRESH_TOKEN.test(value);
}
function positiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d{1,15}$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
function expiry(expiresAt: unknown, expiresIn: unknown, now: number): number | null {
  const absolute = expiresAt === undefined || expiresAt === null ? null : positiveInteger(expiresAt);
  const relative = expiresIn === undefined || expiresIn === null ? null : positiveInteger(expiresIn);
  if ((expiresAt !== undefined && expiresAt !== null && absolute === null) || (expiresIn !== undefined && expiresIn !== null && relative === null)) return null;
  const result = absolute !== null ? absolute * 1000 : relative !== null ? now + relative * 1000 : NaN;
  return Number.isSafeInteger(result) && result > now ? result : null;
}
function parseReturn(input: string, now: number): MemberAuthReturn {
  let url: URL;
  try { url = new URL(input); } catch {
    return { action: { kind: 'invalid' }, cleanUrl: MEMBER_AUTH_RETURN_URL };
  }
  const rawFragment = url.hash.slice(1);
  const query = url.searchParams;
  const fragment = new URLSearchParams(rawFragment.replace(/^\?/, ''));
  const queryAuth = [...query].filter(([key]) => isAuthKey(key));
  const fragmentAuth = [...fragment].filter(([key]) => isAuthKey(key));
  if (!queryAuth.length && !fragmentAuth.length) return { action: null, cleanUrl: input };

  const cleanedQuery = stripAuth(query), cleanedFragment = stripAuth(fragment);
  if (cleanedQuery.changed) url.search = cleanedQuery.value;
  if (cleanedFragment.changed) url.hash = cleanedFragment.value;
  const validLocation = url.origin === RETURN_ORIGIN && url.protocol === 'https:' && !url.username && !url.password && (url.pathname === '/membres/' || url.pathname === '/membres');
  // Never preserve URL credentials when cleaning an invalid callback.
  url.username = ''; url.password = '';
  if (validLocation) url.pathname = '/membres/';
  if (input.length > 65536) { url.search = ''; url.hash = ''; }
  const cleanUrl = ['https:', 'http:'].includes(url.protocol) ? url.href : MEMBER_AUTH_RETURN_URL;
  const invalid = (): MemberAuthReturn => ({ action: { kind: 'invalid' }, cleanUrl });
  if (!validLocation || input.length > 65536 || CONTROL.test(input) || rawFragment.startsWith('?') || (queryAuth.length && fragmentAuth.length)) return invalid();

  const fields = queryAuth.length ? queryAuth : fragmentAuth;
  const seen = new Set<string>();
  for (const [key, value] of fields) {
    const name = normalizedKey(key);
    if (name !== key || seen.has(name) || !CALLBACK_KEYS.has(name) || CONTROL.test(value)) return invalid();
    seen.add(name);
  }
  const values = new Map(fields);
  const purpose = values.get('type');
  if (purpose !== 'invite' && purpose !== 'recovery') return invalid();
  if (values.has('sb') && !/^[A-Za-z0-9_-]{0,80}$/.test(values.get('sb')!)) return invalid();
  if (values.has('token_hash')) {
    const tokenHash = values.get('token_hash')!;
    if (!HASH_TOKEN.test(tokenHash) || [...values.keys()].some(key => !['token_hash', 'type', 'sb'].includes(key))) return invalid();
    return { action: { kind: 'token_hash', purpose, tokenHash }, cleanUrl };
  }
  const accessToken = values.get('access_token'), refreshToken = values.get('refresh_token');
  const expiresAt = expiry(values.get('expires_at'), values.get('expires_in'), now);
  if (queryAuth.length || !validAccessToken(accessToken) || !validRefreshToken(refreshToken) || expiresAt === null || (values.has('token_type') && values.get('token_type') !== 'bearer')) return invalid();
  return { action: { kind: 'session', purpose, accessToken, refreshToken, expiresAt }, cleanUrl };
}

function validation(message = 'Ce lien est incomplet ou invalide. Demandez un nouveau lien au club.') {
  return new CalendarAccessError('validation', message, 400);
}
function authentication(status = 401) {
  return new CalendarAccessError('authentication', 'Ce lien a expiré ou ne permet pas de confirmer votre compte. Demandez un nouveau lien.', status);
}
function unavailable(status = 503) {
  return new CalendarAccessError('unavailable', status === 429 ? 'Trop de demandes rapprochées. Patientez avant de réessayer.' : 'Le service de connexion est momentanément indisponible. Réessayez dans un instant.', status);
}
function aborted() { return new DOMException('La demande a été annulée.', 'AbortError'); }
function emailValue(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 254 && value === value.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !CONTROL.test(value) ? value : null;
}
function confirmedUser(value: unknown): { userId: string; email: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw authentication();
  const user = value as Record<string, unknown>;
  const email = emailValue(user.email);
  if (typeof user.id !== 'string' || !UUID.test(user.id) || !email || typeof user.email_confirmed_at !== 'string' || user.email_confirmed_at.length > 40 || !Number.isFinite(Date.parse(user.email_confirmed_at)) || (user.is_anonymous !== undefined && user.is_anonymous !== false)) throw authentication();
  return { userId: user.id.toLowerCase(), email };
}
function matchesUser(user: { userId: string; email: string }, expected: { userId: string; email: string }) {
  if (user.userId !== expected.userId.toLowerCase() || user.email.toLowerCase() !== expected.email.toLowerCase()) throw authentication();
}

/** Injectable only for local tests. Production uses the validated public config. */
export function createMemberAccountAuthClient(options: MemberAccountAuthOptions = {}) {
  const now = options.now || Date.now;
  const fetcher = options.fetcher || globalThis.fetch.bind(globalThis);
  function configuration() {
    try {
      const source = options.configuration === undefined ? rawConfiguration : typeof options.configuration === 'function' ? options.configuration() : options.configuration;
      const config = validateMemberCalendarConfig(source);
      if (config.enabled) return config;
    } catch { /* No configuration details or keys in errors. */ }
    throw new CalendarAccessError('unconfigured', 'La connexion à l’espace membre n’est pas encore activée.');
  }
  async function request(path: string, method: 'GET' | 'POST' | 'PUT', body?: object, token?: string, signal?: AbortSignal, operation: 'verify' | 'password' | 'recover' = 'verify'): Promise<Response> {
    const config = configuration();
    if (signal?.aborted) throw aborted();
    let response: Response;
    try {
      response = await fetcher(`${config.supabaseUrl}/auth/v1${path}`, {
        method,
        headers: { apikey: config.publishableKey, Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      });
    } catch {
      if (signal?.aborted) throw aborted();
      throw unavailable();
    }
    if (!response.ok) {
      // Never copy the provider's error body, which can contain account details.
      if (operation === 'password' && [400, 422].includes(response.status)) throw validation('Ce mot de passe ne satisfait pas les règles du service. Choisissez un autre mot de passe.');
      if (operation !== 'recover' && [400, 401, 403, 404, 422].includes(response.status)) throw authentication(response.status);
      throw unavailable(response.status);
    }
    return response;
  }
  async function json(response: Response, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const length = Number(response.headers.get('Content-Length'));
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw unavailable();
    const reader = response.body?.getReader();
    if (!reader) throw unavailable();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        if (signal?.aborted) throw aborted();
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > MAX_RESPONSE_BYTES) { void reader.cancel().catch(() => undefined); throw unavailable(); }
        chunks.push(next.value);
      }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      if (signal?.aborted) throw aborted();
      throw unavailable();
    } finally { reader.releaseLock(); }
    throw unavailable();
  }
  function sessionInput(session: CalendarSession) {
    if (!session || !validAccessToken(session.accessToken) || !validRefreshToken(session.refreshToken) || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= now() || typeof session.userId !== 'string' || !UUID.test(session.userId) || !emailValue(session.email)) throw authentication();
  }
  async function verifyMemberAuthReturn(action: MemberAuthAction, signal?: AbortSignal): Promise<CalendarSession> {
    if (!action || (action.kind !== 'token_hash' && action.kind !== 'session') || (action.purpose !== 'invite' && action.purpose !== 'recovery')) throw validation();
    if (action.kind === 'token_hash') {
      if (typeof action.tokenHash !== 'string' || !HASH_TOKEN.test(action.tokenHash)) throw validation();
      // GoTrue forbids combining token_hash with email, phone or redirect_to.
      const value = await json(await request('/verify', 'POST', { token_hash: action.tokenHash, type: action.purpose }, undefined, signal), signal);
      const user = confirmedUser(value.user);
      const expiresAt = expiry(value.expires_at, value.expires_in, now());
      if (!validAccessToken(value.access_token) || !validRefreshToken(value.refresh_token) || expiresAt === null || (value.token_type !== undefined && value.token_type !== 'bearer')) throw authentication();
      const checkedUser = confirmedUser(await json(await request('/user', 'GET', undefined, value.access_token, signal), signal));
      matchesUser(checkedUser, user);
      return { accessToken: value.access_token, refreshToken: value.refresh_token, expiresAt, ...checkedUser };
    }
    if (!validAccessToken(action.accessToken) || !validRefreshToken(action.refreshToken) || !Number.isSafeInteger(action.expiresAt) || action.expiresAt <= now()) throw validation();
    const user = confirmedUser(await json(await request('/user', 'GET', undefined, action.accessToken, signal), signal));
    return { accessToken: action.accessToken, refreshToken: action.refreshToken, expiresAt: action.expiresAt, ...user };
  }
  async function requestMemberPasswordReset(email: string, signal?: AbortSignal): Promise<void> {
    if (typeof email !== 'string' || !emailValue(email.trim())) throw validation('Renseignez une adresse e-mail valide.');
    // Fixed allowlisted destination: never use a URL supplied by the caller.
    await request(`/recover?${new URLSearchParams({ redirect_to: MEMBER_AUTH_RETURN_URL })}`, 'POST', { email: email.trim() }, undefined, signal, 'recover');
  }
  async function setMemberAccountPassword(session: CalendarSession, password: string, signal?: AbortSignal): Promise<void> {
    if (typeof password !== 'string' || [...password].length < 12 || [...password].length > 1024) throw validation('Choisissez un mot de passe de 12 à 1 024 caractères.');
    sessionInput(session);
    const before = confirmedUser(await json(await request('/user', 'GET', undefined, session.accessToken, signal), signal));
    matchesUser(before, session);
    const after = confirmedUser(await json(await request('/user', 'PUT', { password }, session.accessToken, signal, 'password'), signal));
    matchesUser(after, session);
  }
  return {
    parseMemberAuthReturn: (url: string) => parseReturn(url, now()),
    verifyMemberAuthReturn, requestMemberPasswordReset, setMemberAccountPassword,
  };
}

// These functions only establish a temporary Auth session. Membership and club
// permissions remain checked separately against the private register by uid.
export function parseMemberAuthReturn(url: string): MemberAuthReturn { return parseReturn(url, Date.now()); }
export function verifyMemberAuthReturn(action: MemberAuthAction, signal?: AbortSignal): Promise<CalendarSession> { return createMemberAccountAuthClient().verifyMemberAuthReturn(action, signal); }
export function requestMemberPasswordReset(email: string, signal?: AbortSignal): Promise<void> { return createMemberAccountAuthClient().requestMemberPasswordReset(email, signal); }
export function setMemberAccountPassword(session: CalendarSession, password: string, signal?: AbortSignal): Promise<void> { return createMemberAccountAuthClient().setMemberAccountPassword(session, password, signal); }
