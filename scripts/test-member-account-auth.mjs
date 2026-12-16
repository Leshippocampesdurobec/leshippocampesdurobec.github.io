import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Node's type stripping does not resolve the application's extensionless import.
// This hook is intentionally restricted to that one existing browser import.
const calendarModule = new URL('../lib/calendar-access.ts', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === calendarModule && specifier === './club-participation') return nextResolve('./club-participation.ts', context);
    return nextResolve(specifier, context);
  },
});
const { createMemberAccountAuthClient, parseMemberAuthReturn, MEMBER_AUTH_RETURN_URL } = await import('../lib/member-account-auth.ts');
const { CalendarAccessError } = await import('../lib/calendar-access.ts');
hooks.deregister();

// Entirely fictional fixtures: no account, e-mail, repository or remote request.
const now = Date.parse('2026-12-16T12:00:00Z');
const config = Object.freeze({ enabled: true, supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', publishableKey: 'sb_publishable_' + 'synthetic'.repeat(4) });
const hash = 'a'.repeat(64);
const accessToken = 'synthetic.payload.signature';
const refreshToken = 'refresh_test_1234';
const user = Object.freeze({ id: '11111111-1111-4111-8111-111111111111', email: 'account-fixture@example.invalid', email_confirmed_at: '2026-12-16T11:30:00Z', is_anonymous: false, app_metadata: { admin: true }, user_metadata: { role: 'admin', cordir: true, training: true } });
const session = Object.freeze({ accessToken, refreshToken, expiresAt: now + 3600000, userId: user.id, email: user.email });
const action = Object.freeze({ kind: 'token_hash', purpose: 'invite', tokenHash: hash });
const sessionAction = Object.freeze({ kind: 'session', purpose: 'recovery', accessToken, refreshToken, expiresAt: session.expiresAt });
const tokenResponse = () => ({ access_token: accessToken, refresh_token: refreshToken, expires_in: 3600, token_type: 'bearer', user: structuredClone(user) });
const fragment = `access_token=${accessToken}&refresh_token=${refreshToken}&expires_in=3600&token_type=bearer&type=invite`;
let remoteCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { remoteCalls++; throw new Error('Remote requests are forbidden in this test.'); };

function fixture(responses = [], overrides = {}) {
  const calls = [];
  const client = createMemberAccountAuthClient({ configuration: config, now: () => now, ...overrides, fetcher: async (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, config.supabaseUrl, 'Only the configured Auth provider can receive credentials.');
    assert.ok(['/auth/v1/verify', '/auth/v1/user', '/auth/v1/recover'].includes(url.pathname), 'No membership, permissions, GitHub or signup endpoint is involved.');
    assert.equal(options.credentials, 'omit'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error'); assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.apikey, config.publishableKey);
    assert.equal(options.headers.Accept, 'application/json');
    if (options.body) assert.equal(options.headers['Content-Type'], 'application/json');
    calls.push({ url, options });
    assert.ok(responses.length, 'Unexpected additional network request.');
    const response = responses.shift();
    if (typeof response === 'function') return response(url, options);
    return response instanceof Response ? response : Response.json(response);
  } });
  return { client, calls };
}
function rejectsCode(promise, code) {
  return assert.rejects(promise, error => {
    assert.ok(error instanceof CalendarAccessError);
    assert.equal(error.code, code);
    for (const secret of ['PROVIDER_PRIVATE_DETAIL', accessToken, refreshToken, hash, user.email, config.publishableKey]) assert.ok(!error.message.includes(secret), 'Errors must not expose upstream account or credential data.');
    return true;
  });
}
function cleaned(result) {
  for (const secret of [hash, accessToken, refreshToken, 'PROVIDER_PRIVATE_DETAIL', 'SECRET_REDIRECT']) assert.ok(!result.cleanUrl.includes(secret), 'Callback secrets must leave the address bar even when invalid.');
}

try {
  const { client: parser, calls: parserCalls } = fixture();
  for (const ordinary of [
    'https://leshippocampesdurobec.github.io/',
    'https://leshippocampesdurobec.github.io/agenda/?scope=members#semaine',
    'http://localhost:5173/membres/?next=agenda&scope=members',
    'http://127.0.0.1:4173/activites/#sorties',
  ]) {
    assert.deepEqual(parser.parseMemberAuthReturn(ordinary), { action: null, cleanUrl: ordinary });
    assert.deepEqual(parseMemberAuthReturn(ordinary), { action: null, cleanUrl: ordinary });
  }
  for (const purpose of ['invite', 'recovery']) {
    for (const location of ['#', '?']) {
      const result = parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + location + `token_hash=${hash}&type=${purpose}`);
      assert.deepEqual(result, { action: { ...action, purpose }, cleanUrl: MEMBER_AUTH_RETURN_URL });
    }
  }
  assert.deepEqual(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL.slice(0, -1) + `#token_hash=${hash}&type=invite`), { action, cleanUrl: MEMBER_AUTH_RETURN_URL });
  assert.deepEqual(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + `?utm_source=club&token_hash=${hash}&type=invite#contact`), { action, cleanUrl: MEMBER_AUTH_RETURN_URL + '?utm_source=club#contact' });
  assert.deepEqual(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + `?scope=members&next=agenda#token_hash=${hash}&type=invite`), { action, cleanUrl: MEMBER_AUTH_RETURN_URL });
  assert.deepEqual(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + '#' + fragment), { action: { ...sessionAction, purpose: 'invite' }, cleanUrl: MEMBER_AUTH_RETURN_URL });
  const absoluteExpiry = Math.floor(session.expiresAt / 1000);
  assert.equal(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + '#' + fragment + `&expires_at=${absoluteExpiry}`).action.expiresAt, session.expiresAt);
  assert.equal(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('expires_in=3600', `expires_at=${absoluteExpiry}`)).action.expiresAt, session.expiresAt);
  assert.equal(parser.parseMemberAuthReturn(MEMBER_AUTH_RETURN_URL + '#' + fragment + '&sb=marker').action.kind, 'session');
  const invalidUrls = [
    MEMBER_AUTH_RETURN_URL + `?${fragment}`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=signup`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=magiclink`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=invite&type=recovery`,
    MEMBER_AUTH_RETURN_URL + `?token_hash=${hash}&token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL + `?type=invite#token_hash=${hash}`,
    MEMBER_AUTH_RETURN_URL + `?type=invite#${fragment}`,
    MEMBER_AUTH_RETURN_URL + `#TOKEN_HASH=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL + `#token%255fhash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&Type=invite`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=invite&access_token=${accessToken}`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=invite&redirect_to=https%3A%2F%2Fexample.invalid%2FSECRET_REDIRECT`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=invite&code=PROVIDER_PRIVATE_DETAIL`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}&type=invite&provider_token=PROVIDER_PRIVATE_DETAIL`,
    MEMBER_AUTH_RETURN_URL + `#token_hash=${hash}%0A&type=invite`,
    MEMBER_AUTH_RETURN_URL + '#token_hash=short&type=invite',
    MEMBER_AUTH_RETURN_URL + '#type=invite',
    MEMBER_AUTH_RETURN_URL + `#?token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL + `#/callback?token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL + `#/callback?token_hash=${hash}`,
    MEMBER_AUTH_RETURN_URL + '#/callback?' + fragment,
    MEMBER_AUTH_RETURN_URL + '?code=PROVIDER_PRIVATE_DETAIL&state=state&scope=scope',
    MEMBER_AUTH_RETURN_URL + '#error=access_denied&error_code=otp_expired&error_description=PROVIDER_PRIVATE_DETAIL&sb=',
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('expires_in=3600', 'expires_in=0'),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('expires_in=3600', 'expires_at=100'),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('expires_in=3600', 'expires_in=Infinity'),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('expires_in=3600', 'expires_in=1.5'),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace('token_type=bearer', 'token_type=Basic'),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace(`refresh_token=${refreshToken}&`, ''),
    MEMBER_AUTH_RETURN_URL + '#' + fragment.replace(accessToken, 'not-a-token'),
    MEMBER_AUTH_RETURN_URL.replace('https:', 'http:') + `#token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL.replace('/membres/', '/admin/') + `#token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL.replace('leshippocampesdurobec.github.io', 'example.invalid') + `#token_hash=${hash}&type=invite`,
    MEMBER_AUTH_RETURN_URL.replace('https://', 'https://name:password@') + `#token_hash=${hash}&type=invite`,
    `http://localhost:5173/membres/#token_hash=${hash}&type=invite`,
  ];
  for (const url of invalidUrls) {
    const result = parser.parseMemberAuthReturn(url);
    assert.deepEqual(result.action, { kind: 'invalid' }); cleaned(result);
  }
  assert.equal(parser.parseMemberAuthReturn(`http://localhost:5173/membres/#token_hash=${hash}&type=invite`).cleanUrl, 'http://localhost:5173/membres/');
  assert.equal(parserCalls.length, 0, 'Parsing must never consume the one-time token.');

  for (const configuration of [
    { enabled: false, supabaseUrl: '', publishableKey: '' },
    { ...config, enabled: false }, { ...config, publishableKey: 'sb_secret_forbidden' },
    { ...config, supabaseUrl: 'https://attacker.example.invalid' },
  ]) {
    const { client, calls } = fixture([], { configuration });
    await rejectsCode(client.verifyMemberAuthReturn(action), 'unconfigured');
    await rejectsCode(client.requestMemberPasswordReset(user.email), 'unconfigured');
    await rejectsCode(client.setMemberAccountPassword(session, 'Long synthetic password.'), 'unconfigured');
    assert.equal(calls.length, 0);
  }

  for (const purpose of ['invite', 'recovery']) {
    const { client, calls } = fixture([tokenResponse(), user]);
    assert.deepEqual(await client.verifyMemberAuthReturn({ ...action, purpose }), session);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url.pathname, '/auth/v1/verify'); assert.equal(calls[0].url.search, '');
    assert.equal(calls[0].options.method, 'POST'); assert.equal(calls[0].options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(calls[0].options.body), { token_hash: hash, type: purpose });
    assert.equal(calls[1].url.pathname, '/auth/v1/user'); assert.equal(calls[1].options.method, 'GET');
    assert.equal(calls[1].options.headers.Authorization, `Bearer ${accessToken}`);
  }
  {
    const { client, calls } = fixture([user]);
    const verified = await client.verifyMemberAuthReturn(sessionAction);
    assert.deepEqual(verified, session); assert.equal(calls.length, 1);
    assert.deepEqual(Object.keys(verified).sort(), ['accessToken', 'refreshToken', 'expiresAt', 'userId', 'email'].sort(), 'Provider metadata grants no club permission.');
  }
  for (const badAction of [
    null, { kind: 'invalid' }, { ...action, purpose: 'signup' }, { ...action, tokenHash: '' }, { ...action, tokenHash: 1234567890123456789012345 },
    { ...sessionAction, accessToken: 'invalid' }, { ...sessionAction, refreshToken: '' }, { ...sessionAction, expiresAt: now },
  ]) {
    const { client, calls } = fixture();
    await rejectsCode(client.verifyMemberAuthReturn(badAction), 'validation'); assert.equal(calls.length, 0);
  }
  for (const invalidUser of [
    { ...user, email_confirmed_at: null }, { ...user, email_confirmed_at: '' }, { ...user, email_confirmed_at: 'invalid' },
    { ...user, is_anonymous: true }, { ...user, is_anonymous: 'false' }, { ...user, id: 'dursty' },
    { ...user, email: '' }, { ...user, email: 'invalid-address' },
  ]) {
    const { client } = fixture([invalidUser]);
    await rejectsCode(client.verifyMemberAuthReturn(sessionAction), 'authentication');
  }
  {
    const { client, calls } = fixture([{ ...tokenResponse(), user: { ...user, email_confirmed_at: null } }]);
    await rejectsCode(client.verifyMemberAuthReturn(action), 'authentication'); assert.equal(calls.length, 1);
  }
  {
    const { client } = fixture([tokenResponse(), { ...user, id: '22222222-2222-4222-8222-222222222222' }]);
    await rejectsCode(client.verifyMemberAuthReturn(action), 'authentication');
  }
  {
    const { client, calls } = fixture([user, user]);
    const password = 'Long unchanged synthetic password. ';
    assert.equal(await client.setMemberAccountPassword(session, password), undefined);
    assert.deepEqual(calls.map(call => call.options.method), ['GET', 'PUT']);
    assert.equal(calls[0].options.body, undefined);
    assert.deepEqual(JSON.parse(calls[1].options.body), { password }, 'Only the password is changed; never email, metadata or rights.');
    assert.equal(calls[1].options.headers.Authorization, `Bearer ${accessToken}`);
  }
  for (const password of ['', 'short', 'x'.repeat(11), 'x'.repeat(1025), null]) {
    const { client, calls } = fixture();
    await rejectsCode(client.setMemberAccountPassword(session, password), 'validation'); assert.equal(calls.length, 0);
  }
  for (const password of ['x'.repeat(12), 'x'.repeat(1024)]) {
    const { client } = fixture([user, user]); await client.setMemberAccountPassword(session, password);
  }
  for (const invalidSession of [{ ...session, expiresAt: now }, { ...session, userId: 'invalid' }, { ...session, accessToken: 'invalid' }]) {
    const { client, calls } = fixture();
    await rejectsCode(client.setMemberAccountPassword(invalidSession, 'Long synthetic password.'), 'authentication'); assert.equal(calls.length, 0);
  }
  {
    const { client, calls } = fixture([{ ...user, id: '22222222-2222-4222-8222-222222222222' }]);
    await rejectsCode(client.setMemberAccountPassword(session, 'Long synthetic password.'), 'authentication'); assert.equal(calls.length, 1, 'An identity mismatch must stop before any password mutation.');
  }
  {
    const { client } = fixture([user, { ...user, email_confirmed_at: null }]);
    await rejectsCode(client.setMemberAccountPassword(session, 'Long synthetic password.'), 'authentication');
  }
  for (const email of [user.email, 'unknown-fixture@example.invalid']) {
    const { client, calls } = fixture([{}]);
    assert.equal(await client.requestMemberPasswordReset(` ${email} `), undefined);
    assert.equal(calls[0].url.pathname, '/auth/v1/recover');
    assert.deepEqual([...calls[0].url.searchParams], [['redirect_to', MEMBER_AUTH_RETURN_URL]]);
    assert.equal(calls[0].options.method, 'POST'); assert.equal(calls[0].options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(calls[0].options.body), { email });
  }
  for (const email of ['', 'invalid', 'bad\n@example.invalid']) {
    const { client, calls } = fixture();
    await rejectsCode(client.requestMemberPasswordReset(email), 'validation'); assert.equal(calls.length, 0);
  }
  for (const status of [400, 401, 403, 404, 422, 429, 500]) {
    const { client } = fixture([Response.json({ message: 'PROVIDER_PRIVATE_DETAIL', email: user.email }, { status })]);
    await rejectsCode(client.verifyMemberAuthReturn(action), [429, 500].includes(status) ? 'unavailable' : 'authentication');
  }
  {
    const { client } = fixture([user, Response.json({ message: 'PROVIDER_PRIVATE_DETAIL' }, { status: 422 })]);
    await rejectsCode(client.setMemberAccountPassword(session, 'Long synthetic password.'), 'validation');
  }
  for (const status of [400, 429]) {
    const { client } = fixture([Response.json({ message: 'PROVIDER_PRIVATE_DETAIL', email: user.email }, { status })]);
    await rejectsCode(client.requestMemberPasswordReset(user.email), 'unavailable');
  }
  for (const failure of [
    new Response('PROVIDER_PRIVATE_DETAIL', { status: 200 }),
    new Response('x'.repeat(262145), { status: 200 }),
    new Response('{}', { headers: { 'Content-Length': '262145' } }),
    () => { throw new Error('PROVIDER_PRIVATE_DETAIL'); },
  ]) {
    const { client } = fixture([failure]); await rejectsCode(client.verifyMemberAuthReturn(sessionAction), 'unavailable');
  }
  {
    const controller = new AbortController(); controller.abort('PROVIDER_PRIVATE_DETAIL');
    const { client, calls } = fixture();
    await assert.rejects(client.verifyMemberAuthReturn(action, controller.signal), error => error.name === 'AbortError' && !error.message.includes('PROVIDER_PRIVATE_DETAIL'));
    assert.equal(calls.length, 0);
  }
  assert.equal(remoteCalls, 0);
  console.log('Member account Auth: callback cleanup, explicit verification, confirmed identity, password reset/update and privacy checks passed (offline synthetic fixtures).');
} finally { globalThis.fetch = originalFetch; }
