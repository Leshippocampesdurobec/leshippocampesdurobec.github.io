import assert from 'node:assert/strict';
import { createMemberAgendaHandler } from '../supabase/functions/member-agenda/handler.ts';
import { validateMemberCalendarConfig } from '../lib/member-calendar-config.mjs';
import { validateSiteSettings, validateCalendarEventFields, buildEventsCalendar, buildPrivateEventsCalendar } from '../lib/public-site-settings.mjs';
import { validatePrivateMember, validatePrivateDiploma, validatePrivateCalendarEvent } from '../lib/github-private-club.ts';
import { readFile } from 'node:fs/promises';

// Fictional fixtures, local fetch only. These tests never contact GitHub or Supabase.
const config = { supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', publishableKey: 'sb_publishable_' + 'synthetic'.repeat(4), githubToken: 'github_pat_' + 'synthetic'.repeat(8) };
const subject = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const diplomaId = '33333333-3333-4333-8333-333333333333';
const head = 'a'.repeat(40);
const sessionToken = 'synthetic.session.' + 'x'.repeat(40);
const member = validatePrivateMember({ id: memberId, firstName: 'Membre', lastName: 'Fictif', email: 'fiche-privee@example.invalid', notes: 'PRIVATE_MEMBER_NOTE', calendarUserId: subject, calendarEnabled: true, calendarCordir: true, diplomaIds: [diplomaId] });
const diploma = validatePrivateDiploma({ id: diplomaId, name: 'Diplôme fictif de test', grantsTrainingAccess: true });
const fields = validateCalendarEventFields({ id: 'evenement-fictif', title: 'Rendez-vous fictif', date: '2027-01-15', startTime: '19:00', endTime: '20:00', category: 'Vie du club', calendarCategory: 'club', description: 'Description fictive', status: 'confirmed' });
const event = audience => validatePrivateCalendarEvent({ ...fields, id: { cordir: '44444444-4444-4444-8444-444444444444', training: '55555555-5555-4555-8555-555555555555', members: '77777777-7777-4777-8777-777777777777' }[audience], audience, title: `${audience.toUpperCase()}_PRIVATE_SENTINEL`, updatedAt: '2026-12-16T12:00:00Z' });

function fixture(overrides = {}) {
  const state = { members: [structuredClone(member)], diplomas: [structuredClone(diploma)], events: [event('members'), event('cordir'), event('training')], privateRepo: true, hasPages: false, authStatus: 200, confirmed: true, headChanged: false, githubStatus: 200, ...overrides };
  const calls = [];
  let headReads = 0;
  const fetcher = async (target, options) => {
    const url = new URL(target);
    calls.push({ host: url.host, path: url.pathname, query: url.search });
    assert.equal(options.cache, 'no-store'); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    if (url.origin === config.supabaseUrl) {
      assert.equal(url.pathname, '/auth/v1/user');
      assert.equal(options.headers.Authorization, `Bearer ${sessionToken}`);
      assert.equal(options.headers.apikey, config.publishableKey);
      return Response.json({ id: subject, email_confirmed_at: state.confirmed ? '2026-12-16T12:00:00Z' : null, user_metadata: { cordir: true, training: true, admin: true } }, { status: state.authStatus });
    }
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(options.headers.Authorization, `Bearer ${config.githubToken}`);
    assert.equal(options.method || 'GET', 'GET', 'The calendar service must never write to GitHub.');
    if (state.githubStatus !== 200) return Response.json({ message: 'UPSTREAM_PRIVATE_DETAIL_' + config.githubToken }, { status: state.githubStatus });
    const root = '/repos/Leshippocampesdurobec/Hippocampes-prive';
    if (url.pathname === root) return Response.json({ full_name: 'Leshippocampesdurobec/Hippocampes-prive', private: state.privateRepo, visibility: state.privateRepo ? 'private' : 'public', has_pages: state.hasPages, archived: state.archived ?? false, disabled: state.disabled ?? false });
    if (url.pathname === root + '/git/ref/heads/main') { headReads++; return Response.json({ object: { type: 'commit', sha: state.headChanged && headReads > 1 ? 'b'.repeat(40) : head } }); }
    const path = url.pathname.slice((root + '/contents/').length);
    assert.equal(url.searchParams.get('ref'), head, 'Read every register from the same immutable revision.');
    const registry = path === 'club/members.json' ? { version: 2, members: state.members } : path === 'club/diplomas.json' ? { version: 1, diplomas: state.diplomas } : path === 'club/agenda-events.json' ? { version: 1, events: state.events } : null;
    assert.ok(registry, 'Never read documents or unrelated private files.');
    const bytes = Buffer.from(JSON.stringify(registry));
    return Response.json({ type: 'file', path, encoding: 'base64', size: bytes.length, content: bytes.toString('base64') });
  };
  const handler = createMemberAgendaHandler(config, fetcher);
  const request = (path, options = {}) => handler(new Request(config.supabaseUrl + '/functions/v1/member-agenda' + path, { ...options, headers: { Origin: 'https://leshippocampesdurobec.github.io', Authorization: `Bearer ${sessionToken}`, ...options.headers } }));
  return { state, calls, request };
}

assert.equal(validateMemberCalendarConfig({ enabled: false, supabaseUrl: '', publishableKey: '' }).enabled, false);
assert.throws(() => validateMemberCalendarConfig({ enabled: true, ...config }), /invalide/);
assert.throws(() => validateMemberCalendarConfig({ enabled: true, supabaseUrl: config.supabaseUrl, publishableKey: 'sb_secret_forbidden' }), /clé publique/);
assert.throws(() => validateMemberCalendarConfig({ enabled: true, supabaseUrl: 'https://attacker.example', publishableKey: config.publishableKey }), /HTTPS/);
const rawPublic = JSON.parse(await readFile(new URL('../github-pages/content/site-settings.json', import.meta.url), 'utf8'));
const publicSettings = validateSiteSettings(rawPublic);
assert.equal(publicSettings.events.length, 45);
const mixedSettings = structuredClone(rawPublic); mixedSettings.events[0].audience = 'cordir';
assert.throws(() => validateSiteSettings(mixedSettings), /privé/);
assert.throws(() => buildEventsCalendar([event('cordir')]), /privé/);
assert.throws(() => buildPrivateEventsCalendar([event('cordir'), event('training')]), /même agenda/);

{
  const app = fixture();
  const response = await app.request('/session');
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { members: true, cordir: true, training: true, displayName: 'Membre Fictif' });
  const memberFeed = await app.request('/events?scope=members');
  assert.equal(memberFeed.status, 200);
  const memberBody = await memberFeed.text();
  assert.ok(memberBody.includes('MEMBERS_PRIVATE_SENTINEL')); assert.ok(!memberBody.includes('CORDIR_PRIVATE_SENTINEL')); assert.ok(!memberBody.includes('TRAINING_PRIVATE_SENTINEL'));
  const memberExport = await app.request('/export?scope=members');
  assert.equal(memberExport.status, 200); assert.ok((await memberExport.text()).includes('CLASS:PRIVATE'));
  const feed = await app.request('/events?scope=cordir');
  assert.equal(feed.status, 200); assert.equal(feed.headers.get('Cache-Control'), 'private, no-store');
  const body = await feed.text();
  assert.ok(body.includes('CORDIR_PRIVATE_SENTINEL')); assert.ok(!body.includes('TRAINING_PRIVATE_SENTINEL'));
  for (const secret of ['fiche-privee@example.invalid', 'PRIVATE_MEMBER_NOTE', config.githubToken, subject, memberId]) assert.ok(!body.includes(secret));
  const exported = await app.request('/export?scope=training&from=2027-01-01&to=2027-01-31');
  assert.equal(exported.status, 200); const ics = await exported.text();
  assert.ok(ics.includes('TRAINING_PRIVATE_SENTINEL')); assert.ok(ics.includes('CLASS:PRIVATE')); assert.ok(!ics.includes('CORDIR_PRIVATE_SENTINEL'));
  app.state.diplomas[0].grantsTrainingAccess = false;
  assert.equal((await app.request('/events?scope=training')).status, 403, 'A diploma change revokes access without waiting for token expiry.');
  assert.equal((await app.request('/export?scope=training')).status, 403);
  assert.equal((await app.request('/events?scope=cordir')).status, 200, 'Cordir is independent from training access.');
  app.state.members[0].calendarCordir = false;
  assert.equal((await app.request('/events?scope=cordir')).status, 403);
}
for (const override of [{ members: [{ ...member, calendarEnabled: false }] }, { members: [{ ...member, archived: true }] }, { members: [{ ...member, calendarUserId: '' }] }, { members: [] }]) {
  const app = fixture(override); assert.equal((await app.request('/session')).status, 403);
  assert.ok(!app.calls.some(call => call.path.endsWith('/club/agenda-events.json')));
}
{
  const app = fixture({ members: [{ ...member, diplomaIds: [] }] });
  assert.equal((await app.request('/events?scope=training')).status, 403);
}
{
  const app = fixture({ members: [{ ...member, calendarCordir: false, diplomaIds: [], role: 'admin', level: 'entraîneur' }] });
  assert.deepEqual(await (await app.request('/session')).json(), { members: true, cordir: false, training: false, displayName: 'Membre Fictif' }, 'Descriptive roles and user metadata never grant access.');
  assert.equal((await app.request('/events?scope=members')).status, 200);
}
for (const override of [{ privateRepo: false }, { hasPages: true }, { archived: true }, { disabled: true }, { headChanged: true }, { githubStatus: 403 }, { githubStatus: 429 }, { members: [member, { ...member, id: '66666666-6666-4666-8666-666666666666', archived: true }] }]) {
  const response = await fixture(override).request('/events?scope=cordir');
  assert.equal(response.status, 503); const body = await response.text();
  assert.ok(!body.includes('SENTINEL')); assert.ok(!body.includes(config.githubToken)); assert.ok(!body.includes('UPSTREAM'));
}
for (const override of [{ authStatus: 401 }, { confirmed: false }]) {
  const app = fixture(override); assert.equal((await app.request('/events?scope=cordir')).status, 401);
  assert.ok(!app.calls.some(call => call.host === 'api.github.com'));
}
{
  const app = fixture();
  assert.equal((await app.request('/events?scope=public')).status, 400);
  assert.equal((await app.request('/events?scope=cordir&memberId=' + memberId)).status, 400);
  assert.equal((await app.request('/events?scope=cordir', { method: 'POST' })).status, 405);
  assert.equal((await app.request('/events?scope=cordir', { headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await app.request('/export?scope=cordir&from=2027-02-31')).status, 400);
  const response = await app.request('/export?scope=cordir&eventId=' + event('training').id);
  assert.equal(response.status, 404, 'An export cannot cross an audience boundary.');
}
console.log('Agendas : identité vérifiée, droits par diplôme, révocation, confidentialité, exports et source publique contrôlés sur données fictives.');
