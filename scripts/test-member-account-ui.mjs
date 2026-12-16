import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Rendering checks for the account-return entry point, with no member provider
// and no real project. Domain tests cover verification and password mutations.
const root = fileURLToPath(new URL('../', import.meta.url));
const temporaryDirectory = await mkdtemp(join(tmpdir(), 'hippocampes-account-ui-'));
const originalFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = async () => { calls++; throw new Error('No network is allowed in account UI checks.'); };

try {
  for (const enabled of [false, true]) {
    const configuration = enabled ? { enabled: true, supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', publishableKey: 'sb_publishable_' + 'synthetic'.repeat(4) } : { enabled: false, supabaseUrl: '', publishableKey: '' };
    const server = await createServer({
      root, configFile: false, envDir: temporaryDirectory,
      cacheDir: join(temporaryDirectory, enabled ? 'enabled' : 'disabled'),
      server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom',
      plugins: [{
        name: 'synthetic-member-auth-configuration', enforce: 'pre',
        load(id) { return id.split('?')[0].replace(/\\/g, '/').endsWith('/github-pages/member-calendar.config.json') ? JSON.stringify(configuration) : null; },
      }],
    });
    try {
      const { default: Setup } = await server.ssrLoadModule('/app/members/MemberAccountSetup.tsx');
      const { default: AccessPanel } = await server.ssrLoadModule('/app/members/MemberAccessPanel.tsx');
      const { MemberSessionProvider } = await server.ssrLoadModule('/app/members/MemberSessionProvider.tsx');
      const tokenHash = 'synthetic-hash-that-must-never-be-rendered';
      const accessToken = 'synthetic-access-token-that-must-never-be-rendered';
      const refreshToken = 'synthetic-refresh-token-that-must-never-be-rendered';
      const actions = [
        { kind: 'token_hash', purpose: 'invite', tokenHash },
        { kind: 'token_hash', purpose: 'recovery', tokenHash },
        { kind: 'session', purpose: 'recovery', accessToken, refreshToken, expiresAt: Date.now() + 60_000 },
        { kind: 'invalid' },
      ];
      for (const action of actions) {
        // This deliberately runs outside MemberSessionProvider: a recovery
        // session must not require permission to enter the private club.
        const html = renderToStaticMarkup(createElement(Setup, { action, onReturn: () => assert.fail('Navigation must follow an explicit action.') }));
        assert.match(html, /<main\b/);
        assert.match(html, /<h1\b/);
        assert.doesNotMatch(html, /<input\b/ , 'No password form is available before the link is verified.');
        assert.ok(!html.includes(tokenHash) && !html.includes(accessToken) && !html.includes(refreshToken), 'Authentication tokens must not enter rendered markup.');
        if (enabled && action.kind !== 'invalid') assert.match(html, />\s*Continuer\s*<\//, 'A valid-looking return requires an explicit verification button.');
        else assert.doesNotMatch(html, />\s*Continuer\s*<\//, 'An invalid return or disabled service must not offer verification.');
        if (!enabled) assert.match(html, /en cours d’activation/);
      }
      const login = renderToStaticMarkup(createElement(MemberSessionProvider, null, createElement(AccessPanel)));
      if (enabled) {
        assert.match(login, /autoComplete="current-password"/i);
        assert.match(login, /Mot de passe oublié/);
        assert.doesNotMatch(login, /Si cette adresse possède un compte/, 'Recovery must not claim a sent request before an action succeeds.');
      } else {
        assert.doesNotMatch(login, /<form\b/);
        assert.doesNotMatch(login, /Mot de passe oublié/);
      }
      assert.equal(calls, 0, 'Initial account and login rendering must be entirely offline.');
    } finally { await server.close(); }
  }
  console.log('Member account UI: standalone return page, disabled/invalid states, explicit verification entry and token-free markup passed. Synthetic offline rendering checks.');
} finally {
  globalThis.fetch = originalFetch;
  await rm(temporaryDirectory, { recursive: true, force: true });
}
