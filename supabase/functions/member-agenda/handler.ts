import { getMemberCalendarAccess, validatePrivateMember, validatePrivateDiploma, validatePrivateCalendarEvent } from '../../../lib/github-private-club.ts';
import { buildPrivateEventsCalendar, validateSiteSettings, validateCalendarEventFields, type PublicEvent } from '../../../lib/public-site-settings.mjs';
import { validateMemberCalendarConfig } from '../../../lib/member-calendar-config.mjs';
import {
  PRIVATE_CLUB_PARTICIPATION_PATH, MAX_PARTICIPATION_BYTES, ClubParticipationError,
  emptyClubParticipation, validateClubParticipation, validateEventKey, getOwnParticipation,
  registerOwnParticipation, cancelOwnParticipation, type ClubParticipationState, type OwnParticipationSummary,
} from '../../../lib/club-participation.ts';

const REPOSITORY = 'Leshippocampesdurobec/Hippocampes-prive';
const PUBLIC_REPOSITORY = 'Leshippocampesdurobec/leshippocampesdurobec.github.io';
const GITHUB = `https://api.github.com/repos/${REPOSITORY}`;
const PUBLIC_GITHUB = `https://api.github.com/repos/${PUBLIC_REPOSITORY}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{40}$/;
type Scope = 'members' | 'cordir' | 'training';
interface Configuration { supabaseUrl: string; publishableKey: string; githubToken: string; githubWriteToken?: string; allowedOrigin?: string }
class AccessFailure extends Error { readonly status: number; constructor(status: number) { super('Member access refused'); this.status = status; } }
function deny(status: number): never { throw new AccessFailure(status); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) deny(503);
  return value as Record<string, unknown>;
}
function items(value: unknown, maximum: number): unknown[] { if (!Array.isArray(value) || value.length > maximum) deny(503); return value; }
function sha(value: unknown): string { if (typeof value !== 'string' || !SHA.test(value)) deny(503); return value; }
function calendarDay(value: string | null): string {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000') || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) deny(400);
  return value;
}
function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function usableToken(value?: string) { return typeof value === 'string' && value.length >= 20 && value.length <= 1000 && !/\s/.test(value); }
function base64(bytes: Uint8Array) { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); }

/** Verified identity, fresh private permissions and one fixed registration file. No member database copy. */
export function createMemberAgendaHandler(input: Configuration, fetcher: typeof fetch = fetch) {
  const allowedOrigin = input.allowedOrigin || 'https://leshippocampesdurobec.github.io';
  let configured = false;
  try {
    validateMemberCalendarConfig({ enabled: true, supabaseUrl: input.supabaseUrl, publishableKey: input.publishableKey });
    configured = /^https:\/\/[a-z0-9.-]+$/.test(allowedOrigin) && usableToken(input.githubToken);
  } catch { /* Missing setup always fails closed. */ }

  return async function handle(request: Request): Promise<Response> {
    const requestSignal = AbortSignal.any([request.signal, AbortSignal.timeout(request.method === 'POST' ? 30000 : 15000)]);
    const origin = request.headers.get('Origin');
    const headers: Record<string, string> = {
      'Cache-Control': 'private, no-store', 'Pragma': 'no-cache', 'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      ...(origin === allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
    };
    const send = (value: object, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
    try {
      if (origin && origin !== allowedOrigin) deny(403);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Max-Age': '300' } });
      if (!configured) deny(503);
      const requestUrl = new URL(request.url);
      const route = requestUrl.pathname.replace(/^\/functions\/v1\/member-agenda/, '').replace(/^\/member-agenda/, '');
      const mutation = ['/register', '/cancel'].includes(route);
      if (!['/session', '/events', '/export', '/participation', '/my-participations', '/register', '/cancel'].includes(route)) deny(404);
      if (request.method !== (mutation ? 'POST' : 'GET')) deny(405);
      const allowedKeys = route === '/export' ? ['scope', 'from', 'to', 'eventId'] : route === '/events' ? ['scope'] : route === '/participation' ? ['eventKey'] : [];
      for (const key of requestUrl.searchParams.keys()) if (!allowedKeys.includes(key) || requestUrl.searchParams.getAll(key).length !== 1) deny(400);
      let payload: Record<string, unknown> = {};
      if (mutation) {
        if (!usableToken(input.githubWriteToken)) deny(503);
        if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') deny(400);
        if (Number(request.headers.get('Content-Length') || 0) > 2048) deny(400);
        const body = await boundedRequestBody(request, requestSignal);
        try { const parsed = JSON.parse(body); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) deny(400); payload = parsed; } catch { deny(400); }
        const keys = route === '/register' ? ['eventKey', 'requestId', 'expectedTerms'] : ['eventKey', 'registrationId', 'cycle', 'requestId'];
        if (Object.keys(payload).length !== keys.length || Object.keys(payload).some(key => !keys.includes(key))) deny(400);
        if (typeof payload.requestId !== 'string' || !UUID.test(payload.requestId)) deny(400);
        if (route === '/cancel' && (typeof payload.registrationId !== 'string' || !UUID.test(payload.registrationId) || !Number.isInteger(payload.cycle) || Number(payload.cycle) < 1 || Number(payload.cycle) > 50)) deny(400);
      }
      const authorization = request.headers.get('Authorization') || '';
      if (!/^Bearer [A-Za-z0-9._-]{20,12000}$/.test(authorization)) deny(401);
      // A decoded JWT or user_metadata cannot authorize access; the Auth project verifies it.
      const authResponse = await fetcher(`${input.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: input.publishableKey, Authorization: authorization },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: requestSignal,
      });
      if ([401, 403].includes(authResponse.status)) deny(401);
      if (!authResponse.ok) deny(503);
      const authenticated = record(await boundedJson(authResponse));
      if (typeof authenticated.id !== 'string' || !UUID.test(authenticated.id) || typeof authenticated.email_confirmed_at !== 'string' || !authenticated.email_confirmed_at || authenticated.is_anonymous === true) deny(401);
      const subject = authenticated.id.toLowerCase();

      async function github(path: string, options: { optional?: boolean; public?: boolean; method?: string; body?: object } = {}): Promise<unknown> {
        const response = await fetcher((options.public ? PUBLIC_GITHUB : GITHUB) + path, {
          method: options.method || 'GET',
          headers: { Authorization: `Bearer ${options.method ? input.githubWriteToken : input.githubToken}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Hippocampes-Member-Space', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
          body: options.body ? JSON.stringify(options.body) : undefined,
          cache: 'no-store', credentials: 'omit', redirect: 'error', signal: requestSignal,
        });
        if (options.optional && response.status === 404) return null;
        if (options.method && [409, 422].includes(response.status)) deny(409);
        if (!response.ok) deny(503);
        return boundedJson(response);
      }
      async function privacy() {
        const repository = record(await github(''));
        if (typeof repository.full_name !== 'string' || repository.full_name.toLowerCase() !== REPOSITORY.toLowerCase() || repository.private !== true || repository.visibility !== 'private' || repository.has_pages !== false || repository.archived === true || repository.disabled === true) deny(503);
      }
      async function head(isPublic = false) {
        const ref = record(await github('/git/ref/heads/main', { public: isPublic }));
        const object = record(ref.object);
        if (object.type !== 'commit') deny(503);
        return sha(object.sha);
      }
      await privacy();
      const revision = await head();
      async function file(path: string, ref = revision, isPublic = false): Promise<unknown | null> {
        if (!isPublic) await privacy();
        const raw = await github(`/contents/${path}?ref=${ref}`, { optional: true, public: isPublic });
        if (raw === null) return null;
        const blob = record(raw);
        if (blob.type !== 'file' || blob.path !== path || blob.encoding !== 'base64' || typeof blob.content !== 'string' || typeof blob.size !== 'number' || blob.size < 1 || blob.size > MAX_PARTICIPATION_BYTES || blob.content.length > 1500000) deny(503);
        try {
          const decoded = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), character => character.charCodeAt(0));
          if (decoded.byteLength !== blob.size) deny(503);
          return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
        } catch { return deny(503); }
      }
      async function registry(path: 'club/members.json' | 'club/diplomas.json' | 'club/agenda-events.json', key: string, versions: number[], maximum: number): Promise<unknown[]> {
        const raw = await file(path);
        if (raw === null) return [];
        const data = record(raw);
        if (!versions.includes(Number(data.version)) || typeof data.version !== 'number' || Object.keys(data).some(field => field !== 'version' && field !== key)) deny(503);
        return items(data[key], maximum);
      }
      const [rawMembers, rawDiplomas] = await Promise.all([
        registry('club/members.json', 'members', [1, 2], 2000), registry('club/diplomas.json', 'diplomas', [1], 500),
      ]);
      const members = rawMembers.map(validatePrivateMember);
      const diplomas = rawDiplomas.map(validatePrivateDiploma);
      if (new Set(members.map(member => member.id)).size !== members.length || new Set(diplomas.map(diploma => diploma.id)).size !== diplomas.length) deny(503);
      const userIds = members.map(member => member.calendarUserId).filter(Boolean);
      if (new Set(userIds).size !== userIds.length) deny(503);
      const member = members.find(candidate => candidate.calendarUserId === subject);
      if (!member) deny(403);
      const access = getMemberCalendarAccess(member, diplomas);
      if (!access.members) deny(403);
      async function stillCurrent(expected = revision, conflictStatus = 503) {
        await privacy();
        if (await head() !== expected) deny(conflictStatus);
      }
      if (route === '/session') { await stillCurrent(); return send({ ...access, displayName: `${member.firstName} ${member.lastName}`.trim() }); }

      const events = (await registry('club/agenda-events.json', 'events', [1], 150)).map(validatePrivateCalendarEvent);
      if (new Set(events.map(event => event.id)).size !== events.length) deny(503);
      if (route === '/events' || route === '/export') {
        const scope = requestUrl.searchParams.get('scope') as Scope;
        if (!['members', 'cordir', 'training'].includes(scope)) deny(400);
        if (!access[scope]) deny(403);
        const permitted = events.filter(event => event.audience === scope);
        if (route === '/events') { await stillCurrent(); return send({ scope, events: permitted }); }
        const from = calendarDay(requestUrl.searchParams.get('from'));
        const to = calendarDay(requestUrl.searchParams.get('to'));
        if (from && to && from > to) deny(400);
        const eventId = requestUrl.searchParams.get('eventId');
        if (eventId && !/^[a-z0-9][a-z0-9_-]{0,119}$/.test(eventId)) deny(400);
        const selected = permitted.filter(event => event.date && (!eventId || event.id === eventId) && (!from || (event.endDate || event.date) >= from) && (!to || event.date <= to));
        if (eventId && !selected.length) deny(404);
        const body = buildPrivateEventsCalendar(selected);
        await stillCurrent();
        return new Response(body, { headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="hippocampes-${scope === 'cordir' ? 'codir' : scope}.ics"` } });
      }

      let participation: ClubParticipationState;
      try { participation = validateClubParticipation(await file(PRIVATE_CLUB_PARTICIPATION_PATH) ?? emptyClubParticipation()); } catch { return deny(503); }
      const publicRevision = await head(true);
      let publicEvents: PublicEvent[];
      try { publicEvents = validateSiteSettings(await file('github-pages/content/site-settings.json', publicRevision, true)).events; } catch { return deny(503); }
      const resolveEvent = (key: string): PublicEvent | null => {
        const [kind, id] = key.split(':');
        if (kind === 'public') return publicEvents.find(event => event.id === id) || null;
        const event = events.find(candidate => candidate.id === id);
        return event && access[event.audience] ? validateCalendarEventFields(event) : null;
      };
      const openDate = (event: PublicEvent | null) => Boolean(event?.date && (event.endDate || event.date) >= today() && event.calendarCategory !== 'ferie');
      function summary(state: ClubParticipationState, key: string): OwnParticipationSummary {
        const event = resolveEvent(key);
        // A member may retain their own financial summary after an event is removed, never its hidden content.
        const own = getOwnParticipation(state, key, member!.id);
        if (!event) return { ...own, terms: null, canRegister: false, canCancel: false, reason: 'Cet événement n’est plus accessible. Contactez le club pour votre inscription.' };
        if (!openDate(event)) return { ...own, canRegister: false, canCancel: false, reason: event.date ? 'Cet événement est terminé. Votre suivi reste consultable.' : 'Une date précise est nécessaire avant de s’inscrire.' };
        return own;
      }
      async function readStillCurrent() { await stillCurrent(); if (await head(true) !== publicRevision) deny(503); }
      if (route === '/my-participations') {
        const own = participation.registrations.filter(entry => entry.memberId === member.id).map(entry => ({ eventKey: entry.eventKey, event: resolveEvent(entry.eventKey), summary: summary(participation, entry.eventKey) }));
        await readStillCurrent(); return send({ items: own });
      }
      let key: string;
      try { key = validateEventKey(mutation ? payload.eventKey : requestUrl.searchParams.get('eventKey')); } catch { return deny(400); }
      const event = resolveEvent(key);
      if (route === '/participation') {
        if (!event && !participation.registrations.some(entry => entry.eventKey === key && entry.memberId === member.id)) deny(403);
        const own = summary(participation, key);
        await readStillCurrent(); return send(own);
      }
      if (!event) deny(403);
      if (!openDate(event)) deny(409);
      const updated = route === '/register'
        ? registerOwnParticipation(participation, { eventKey: key, memberId: member.id, requestId: String(payload.requestId), expectedTerms: payload.expectedTerms as { totalCents: number | null; depositCents: number | null } })
        : cancelOwnParticipation(participation, { eventKey: key, memberId: member.id, registrationId: String(payload.registrationId), cycle: Number(payload.cycle), requestId: String(payload.requestId) });
      if (!updated.changed) { await readStillCurrent(); return send(summary(participation, key)); }
      const bytes = new TextEncoder().encode(JSON.stringify(updated.state, null, 2) + '\n');
      if (bytes.length > MAX_PARTICIPATION_BYTES) deny(503);
      // Git Data compare-and-swap: the new commit has exactly the verified main head as its parent.
      const commit = record(await github(`/git/commits/${revision}`));
      const baseTree = sha(record(commit.tree).sha);
      await privacy();
      const blob = record(await github('/git/blobs', { method: 'POST', body: { content: base64(bytes), encoding: 'base64' } }));
      await privacy();
      const tree = record(await github('/git/trees', { method: 'POST', body: { base_tree: baseTree, tree: [{ path: PRIVATE_CLUB_PARTICIPATION_PATH, mode: '100644', type: 'blob', sha: sha(blob.sha) }] } }));
      await privacy();
      const next = record(await github('/git/commits', { method: 'POST', body: { message: 'Mettre à jour une participation du club', tree: sha(tree.sha), parents: [revision] } }));
      const nextSha = sha(next.sha);
      await stillCurrent(revision, 409);
      if (await head(true) !== publicRevision) deny(409);
      await privacy();
      const updatedRef = record(await github('/git/refs/heads/main', { method: 'PATCH', body: { sha: nextSha, force: false } }));
      if (sha(record(updatedRef.object).sha) !== nextSha) deny(503);
      await stillCurrent(nextSha);
      return send(summary(updated.state, key));
    } catch (error) {
      const status = error instanceof AccessFailure ? error.status : error instanceof ClubParticipationError ? error.code === 'validation' ? 400 : 409 : 503;
      // No upstream bodies, member details, raw exceptions, tokens or other participants are returned.
      return send({ code: status === 401 ? 'authentication' : status === 403 ? 'forbidden' : status === 400 ? 'validation' : status === 409 ? 'conflict' : 'unavailable' }, status);
    }
  };
}
async function boundedJson(response: Response): Promise<unknown> {
  const body = await response.text();
  if (body.length > 1600000) deny(503);
  try { return JSON.parse(body); } catch { return deny(503); }
}

async function boundedRequestBody(request: Request, signal: AbortSignal): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) deny(400);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0, text = '';
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      if (signal.aborted) deny(400);
      const chunk = await reader.read();
      if (signal.aborted) deny(400);
      if (chunk.done) return text + decoder.decode();
      length += chunk.value.byteLength;
      if (length > 2048) { await reader.cancel(); deny(400); }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } catch (error) { if (error instanceof AccessFailure) throw error; return deny(400); }
  finally { signal.removeEventListener('abort', abort); reader.releaseLock(); }
}
