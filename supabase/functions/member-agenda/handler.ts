import { getMemberCalendarAccess, validatePrivateMember, validatePrivateDiploma, validatePrivateCalendarEvent } from '../../../lib/github-private-club.ts';
import { buildPrivateEventsCalendar } from '../../../lib/public-site-settings.mjs';
import { validateMemberCalendarConfig } from '../../../lib/member-calendar-config.mjs';

const REPOSITORY = 'Leshippocampesdurobec/Hippocampes-prive';
const GITHUB = `https://api.github.com/repos/${REPOSITORY}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{40}$/;
type Scope = 'cordir' | 'training';
interface Configuration { supabaseUrl: string; publishableKey: string; githubToken: string; allowedOrigin?: string }
class AccessFailure extends Error { readonly status: number; constructor(status: number) { super('Calendar access refused'); this.status = status; } }
function deny(status: number): never { throw new AccessFailure(status); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) deny(503);
  return value as Record<string, unknown>;
}
function items(value: unknown, maximum: number): unknown[] { if (!Array.isArray(value) || value.length > maximum) deny(503); return value; }
function calendarDay(value: string | null): string {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000') || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) deny(400);
  return value;
}

/** No database copy of the members, no role from user_metadata and no authorization cache. */
export function createMemberAgendaHandler(input: Configuration, fetcher: typeof fetch = fetch) {
  const allowedOrigin = input.allowedOrigin || 'https://leshippocampesdurobec.github.io';
  let configured = false;
  try {
    validateMemberCalendarConfig({ enabled: true, supabaseUrl: input.supabaseUrl, publishableKey: input.publishableKey });
    configured = /^https:\/\/[a-z0-9.-]+$/.test(allowedOrigin) && input.githubToken.length >= 20 && input.githubToken.length <= 1000 && !/\s/.test(input.githubToken);
  } catch { /* Missing setup always fails closed. */ }

  return async function handle(request: Request): Promise<Response> {
    const requestSignal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
    const origin = request.headers.get('Origin');
    const headers: Record<string, string> = {
      'Cache-Control': 'private, no-store', 'Pragma': 'no-cache', 'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      ...(origin === allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
    };
    const send = (value: object, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
    try {
      if (origin && origin !== allowedOrigin) deny(403);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Max-Age': '300' } });
      if (!configured) deny(503);
      if (request.method !== 'GET') deny(405);
      const requestUrl = new URL(request.url);
      const route = requestUrl.pathname.replace(/^\/functions\/v1\/member-agenda/, '').replace(/^\/member-agenda/, '');
      if (!['/session', '/events', '/export'].includes(route)) deny(404);
      const allowedKeys = route === '/export' ? ['scope', 'from', 'to', 'eventId'] : route === '/events' ? ['scope'] : [];
      for (const key of requestUrl.searchParams.keys()) if (!allowedKeys.includes(key) || requestUrl.searchParams.getAll(key).length !== 1) deny(400);
      const authorization = request.headers.get('Authorization') || '';
      if (!/^Bearer [A-Za-z0-9._-]{20,12000}$/.test(authorization)) deny(401);
      // Auth performs a real verification against the project; a decoded JWT is never sufficient.
      const authResponse = await fetcher(`${input.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: input.publishableKey, Authorization: authorization },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: requestSignal,
      });
      if ([401, 403].includes(authResponse.status)) deny(401);
      if (!authResponse.ok) deny(503);
      const authenticated = record(await boundedJson(authResponse));
      if (typeof authenticated.id !== 'string' || !UUID.test(authenticated.id) || typeof authenticated.email_confirmed_at !== 'string' || !authenticated.email_confirmed_at || authenticated.is_anonymous === true) deny(401);
      const subject = authenticated.id.toLowerCase();

      async function github(path: string, optional = false): Promise<unknown> {
        const response = await fetcher(GITHUB + path, {
          headers: { Authorization: `Bearer ${input.githubToken}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Hippocampes-Member-Agenda' },
          cache: 'no-store', credentials: 'omit', redirect: 'error', signal: requestSignal,
        });
        if (optional && response.status === 404) return null;
        if (!response.ok) deny(503);
        return boundedJson(response);
      }
      async function privacy() {
        const repository = record(await github(''));
        if (typeof repository.full_name !== 'string' || repository.full_name.toLowerCase() !== REPOSITORY.toLowerCase() || repository.private !== true || repository.visibility !== 'private' || repository.has_pages !== false) deny(503);
      }
      async function head() {
        const ref = record(await github('/git/ref/heads/main'));
        const object = record(ref.object);
        if (object.type !== 'commit' || typeof object.sha !== 'string' || !SHA.test(object.sha)) deny(503);
        return object.sha;
      }
      await privacy();
      const revision = await head();
      async function registry(path: 'club/members.json' | 'club/diplomas.json' | 'club/agenda-events.json', key: string, versions: number[], maximum: number): Promise<unknown[]> {
        await privacy();
        const raw = await github(`/contents/${path}?ref=${revision}`, true);
        if (raw === null) return [];
        const blob = record(raw);
        if (blob.type !== 'file' || blob.path !== path || blob.encoding !== 'base64' || typeof blob.content !== 'string' || typeof blob.size !== 'number' || blob.size < 1 || blob.size > 1024 * 1024 || blob.content.length > 1500000) deny(503);
        let data: Record<string, unknown>;
        try {
          const decoded = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), character => character.charCodeAt(0));
          if (decoded.byteLength !== blob.size) deny(503);
          data = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded)));
        } catch { return deny(503); }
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
      if (!member || !member.calendarEnabled || member.archived) deny(403);
      const access = getMemberCalendarAccess(member, diplomas);
      async function stillCurrent() {
        await privacy();
        if (await head() !== revision) deny(503);
      }
      if (route === '/session') { await stillCurrent(); return send(access); }
      const scope = requestUrl.searchParams.get('scope') as Scope;
      if (!['cordir', 'training'].includes(scope)) deny(400);
      if (!access[scope]) deny(403);
      const events = (await registry('club/agenda-events.json', 'events', [1], 150)).map(validatePrivateCalendarEvent);
      if (new Set(events.map(event => event.id)).size !== events.length) deny(503);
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
      return new Response(body, { headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="hippocampes-${scope}.ics"` } });
    } catch (error) {
      const status = error instanceof AccessFailure ? error.status : 503;
      // Never return upstream bodies, member details, raw exceptions or tokens.
      return send({ code: status === 401 ? 'authentication' : status === 403 ? 'forbidden' : status === 400 ? 'validation' : 'unavailable' }, status);
    }
  };
}
async function boundedJson(response: Response): Promise<unknown> {
  const body = await response.text();
  if (body.length > 1600000) deny(503);
  try { return JSON.parse(body); } catch { return deny(503); }
}
