import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Exercise the real form's controlled inputs and server-rendered markup. These
// records are fictional; no browser, repository, account or network is used.
const root = fileURLToPath(new URL('../', import.meta.url));
const temporaryDirectory = await mkdtemp(join(tmpdir(), 'hippocampes-member-access-'));
const originalFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = async () => {
  networkCalls++;
  throw new Error('Network access is forbidden in the member access form test.');
};
let server;

function* elements(value, ancestors = []) {
  if (Array.isArray(value)) {
    for (const child of value) yield* elements(child, ancestors);
  } else if (isValidElement(value)) {
    yield { element: value, ancestors };
    yield* elements(value.props.children, [...ancestors, value]);
  }
}
function single(tree, predicate, description) {
  const found = [...elements(tree)].filter(({ element }) => predicate(element));
  assert.equal(found.length, 1, `Expected one ${description}.`);
  return found[0];
}
function hasClass(element, name) {
  return String(element.props.className || '').split(/\s+/).includes(name);
}
function textContent(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(textContent).join('');
  return isValidElement(value) ? textContent(value.props.children) : '';
}
function namedInput(tree, name) {
  return single(tree, element => element.type === 'input' && element.props.name === name, `input named ${name}`);
}
function assertActionable(control) {
  assert.notEqual(control.element.props.disabled, true, 'A draft account must not disable the control.');
  assert.notEqual(control.element.props['aria-disabled'], true);
  assert.ok(!control.ancestors.some(element => element.type === 'fieldset' && element.props.disabled), 'The control must not be inside a disabled fieldset.');
  assert.equal(typeof control.element.props.onChange, 'function');
}
function statusFor(tree, title) {
  const heading = single(tree, element => element.type === 'strong' && textContent(element) === title, `${title} status heading`);
  return single(heading.ancestors.at(-1), element => hasClass(element, 'pvc-right-status'), `${title} status`).element;
}
function assertPending(tree, title) {
  const status = statusFor(tree, title);
  assert.ok(hasClass(status, 'pvc-right-pending'), `${title} must visibly remain pending.`);
  assert.ok(!hasClass(status, 'pvc-right-enabled'), `${title} must not look usable yet.`);
  return textContent(status);
}
function inputMarkup(html, name) {
  const found = [...html.matchAll(/<input\b[^>]*>/g)].map(match => match[0]).filter(tag => tag.includes(`name="${name}"`));
  assert.equal(found.length, 1);
  return found[0];
}

try {
  server = await createServer({
    root,
    configFile: false,
    envDir: temporaryDirectory,
    cacheDir: join(temporaryDirectory, 'vite-cache'),
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: 'custom',
  });
  const { MemberCalendarAccessFields } = await server.ssrLoadModule('/app/admin/PrivateClubPanel.tsx');
  const { validatePrivateMember, validatePrivateDiploma, getMemberCalendarAccess } = await server.ssrLoadModule('/lib/github-private-club.ts');
  assert.equal(typeof MemberCalendarAccessFields, 'function');

  const member = Object.freeze(validatePrivateMember({
    id: '11111111-1111-4111-8111-111111111111',
    firstName: 'Membre', lastName: 'Fictif', email: 'member-ui@example.invalid',
    status: 'active', notes: 'Synthetic UI fixture.', updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  const trainerDiploma = validatePrivateDiploma({
    id: '22222222-2222-4222-8222-222222222222', name: 'Diplôme fictif',
    grantsTrainingAccess: true, updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const linkedId = '33333333-3333-4333-8333-333333333333';
  const denied = { members: false, cordir: false, training: false };
  function view(value, { configured = false, diplomas = [] } = {}) {
    const changes = [];
    const tree = MemberCalendarAccessFields({ value, diplomas, connectionConfigured: configured, onChange: next => changes.push(next) });
    return { tree, html: renderToStaticMarkup(tree), changes };
  }
  function changeInput(rendered, name, target) {
    const control = namedInput(rendered.tree, name);
    assertActionable(control);
    const previousCount = rendered.changes.length;
    control.element.props.onChange({ target });
    assert.equal(rendered.changes.length, previousCount + 1, 'One interaction must produce one draft update.');
    return rendered.changes.at(-1);
  }

  // Both permissions are editable before a member account exists. Their native
  // checkbox states and callbacks must agree, including deselection.
  const initial = view(member);
  for (const name of ['calendarEnabled', 'calendarCordir']) {
    const input = namedInput(initial.tree, name).element;
    assert.equal(input.props.type, 'checkbox');
    assert.equal(input.props.checked, false);
    assert.doesNotMatch(inputMarkup(initial.html, name), /\s(?:disabled|checked)(?:=|\s|>)/);
    const changed = changeInput(initial, name, { checked: true });
    assert.deepEqual(changed, { ...member, [name]: true }, 'Changing a permission must preserve the rest of the record.');
    const selected = view(changed);
    assert.equal(namedInput(selected.tree, name).element.props.checked, true);
    assert.match(inputMarkup(selected.html, name), /\schecked(?:=|\s|>)/);
    assert.deepEqual(changeInput(selected, name, { checked: false }), member);
  }
  assert.deepEqual(getMemberCalendarAccess(member, []), denied);

  // CODIR is a saved choice even when the account id is malformed. The draft
  // must not silently convert that choice into an effective permission.
  const malformed = Object.freeze({ ...member, calendarUserId: 'synthetic-login', calendarEnabled: true, calendarCordir: true });
  const invalid = view(malformed, { configured: true });
  assert.equal(namedInput(invalid.tree, 'calendarCordir').element.props.checked, true);
  assert.match(assertPending(invalid.tree, 'CODIR'), /préparé/i);
  assert.match(assertPending(invalid.tree, 'Membre du club'), /compte/i);
  assert.deepEqual(getMemberCalendarAccess(malformed, []), denied);
  assert.throws(() => validatePrivateMember(malformed), error => error.code === 'validation');
  const invalidInput = namedInput(invalid.tree, 'calendarUserId');
  assert.equal(invalidInput.element.props['aria-invalid'], true);
  assert.ok(invalidInput.ancestors.some(element => element.type === 'details'), 'Technical account association is separate from permission choices.');
  const errorId = invalidInput.element.props['aria-describedby'];
  assert.ok(errorId);
  assert.equal(single(invalid.tree, element => element.props.id === errorId, 'associated account error').element.props.role, 'alert');

  // Clearing an account manually and using the recovery button must preserve
  // both choices, produce a saveable record and leave access closed.
  const unlinked = { ...malformed, calendarUserId: '' };
  assert.deepEqual(changeInput(invalid, 'calendarUserId', { value: '  ' }), unlinked);
  const accountDetails = single(invalid.tree, element => element.type === 'details', 'account association section').element;
  const remove = single(accountDetails, element => element.type === 'button', 'invalid account recovery button').element;
  assert.equal(remove.props.type, 'button', 'Removing a bad account id must not submit the form.');
  assert.notEqual(remove.props.disabled, true);
  const previousCount = invalid.changes.length;
  remove.props.onClick();
  assert.equal(invalid.changes.length, previousCount + 1);
  assert.deepEqual(invalid.changes.at(-1), unlinked);
  assert.deepEqual(validatePrivateMember(unlinked), unlinked);
  assert.deepEqual(getMemberCalendarAccess(unlinked, []), denied);
  assert.deepEqual(malformed, { ...member, calendarUserId: 'synthetic-login', calendarEnabled: true, calendarCordir: true }, 'Form handlers must not mutate the incoming record.');
  const unlinkedView = view(unlinked, { configured: true });
  assertPending(unlinkedView.tree, 'CODIR');
  assert.notEqual(namedInput(unlinkedView.tree, 'calendarUserId').element.props['aria-invalid'], true);

  // Even with a valid linked id and a trainer diploma, an inactive service
  // must be shown as preparation rather than an already usable connection.
  const linked = { ...unlinked, calendarUserId: linkedId, diplomaIds: [trainerDiploma.id] };
  const unavailable = view(linked, { diplomas: [trainerDiploma] });
  for (const title of ['Membre du club', 'CODIR', 'Entraînement']) {
    assert.match(assertPending(unavailable.tree, title), /connexion/i);
  }
  const serviceNotice = single(unavailable.tree, element => hasClass(element, 'pvc-access-preparation'), 'connection availability notice').element;
  assert.match(textContent(serviceNotice), /connexion.*(?:pas|non).*activ/i);
  assert.deepEqual(changeInput(unavailable, 'calendarUserId', { value: '' }), { ...linked, calendarUserId: '' });
  const associated = view(linked, { configured: true, diplomas: [trainerDiploma] });
  for (const title of ['Membre du club', 'CODIR', 'Entraînement']) {
    assert.ok(hasClass(statusFor(associated.tree, title), 'pvc-right-enabled'), `${title} should distinguish an eligible linked account from preparation.`);
  }

  // Archived records and a disabled base membership keep their choices but
  // never display an effective CODIR/trainer permission.
  for (const draft of [{ ...linked, archived: true }, { ...linked, calendarEnabled: false }]) {
    const rendered = view(draft, { configured: true, diplomas: [trainerDiploma] });
    assertPending(rendered.tree, 'CODIR');
    assertPending(rendered.tree, 'Entraînement');
    assert.equal(namedInput(rendered.tree, 'calendarCordir').element.props.checked, true);
    assert.deepEqual(getMemberCalendarAccess(draft, [trainerDiploma]), denied);
  }
  assert.equal(networkCalls, 0, 'Form rendering and interactions must stay entirely offline.');
  console.log('Member access form: editable choices, account recovery, pending/service states and access boundaries passed. Synthetic, offline checks only.');
} finally {
  try { await server?.close(); }
  finally {
    globalThis.fetch = originalFetch;
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
