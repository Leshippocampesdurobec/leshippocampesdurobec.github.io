/** The public team contains only display names and their ordered role labels. */
export const PUBLIC_TEAM_SOURCE_PATH = 'github-pages/content/team.json';
export const PUBLIC_TEAM_FEED_PATH = '/content/public-team.json';
export const MAX_PUBLIC_TEAM_MEMBERS = 2000;
export const MAX_PUBLIC_TEAM_ROLES = 50;

function fail(message) { throw new Error(`L’équipe du club : ${message}`); }
function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('le contenu est invalide.');
  if (Object.keys(value).some(key => !allowed.includes(key))) fail('le contenu contient des informations qui ne sont pas publiques.');
  return value;
}
function label(value, maximum) {
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) fail(`les noms et rôles doivent être des textes de ${maximum} caractères maximum.`);
  const result = value.trim().replace(/\s+/gu, ' ').normalize('NFC');
  if (!result) fail('chaque nom et chaque rôle doit être renseigné.');
  return result;
}
function roleKey(value) { return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr'); }

export function emptyPublicTeam() { return { version: 1, members: [] }; }

/** Preserve the administrator's ordering. Never infer names, roles or other data. */
export function validatePublicTeam(raw) {
  const value = object(raw, ['version', 'members']);
  if (value.version !== 1) fail('ce format de publication n’est pas pris en charge.');
  if (!Array.isArray(value.members) || value.members.length > MAX_PUBLIC_TEAM_MEMBERS) fail(`la liste doit contenir au maximum ${MAX_PUBLIC_TEAM_MEMBERS} personnes.`);
  return {
    version: 1,
    members: Array.from(value.members, rawMember => {
      const member = object(rawMember, ['name', 'roles']);
      if (!Array.isArray(member.roles) || member.roles.length < 1 || member.roles.length > MAX_PUBLIC_TEAM_ROLES) fail(`chaque personne doit avoir entre 1 et ${MAX_PUBLIC_TEAM_ROLES} rôles.`);
      const roles = Array.from(member.roles, value => label(value, 120));
      if (new Set(roles.map(roleKey)).size !== roles.length) fail('un rôle est attribué plusieurs fois à la même personne.');
      return { name: label(member.name, 161), roles };
    }),
  };
}
