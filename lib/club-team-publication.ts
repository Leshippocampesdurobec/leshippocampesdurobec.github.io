import { validatePrivateMember, validatePrivateRole, type PrivateClubSnapshot, type GitHubPrivateClubClient, type PrivateRole } from './github-private-club.ts';
import { validatePublicTeam, type PublicTeam } from './public-team.mjs';
import type { GitHubAdminClient } from './github-admin.ts';

export type TeamPublicationState = {
  state: 'idle' | 'pending' | 'publishing' | 'published' | 'error';
  message: string;
  url?: string;
};

function compareRoles(a: PrivateRole, b: PrivateRole) {
  return a.order - b.order || a.name.localeCompare(b.name, 'fr', { numeric: true }) || a.id.localeCompare(b.id);
}

/** Construct an explicit public projection. Never spread a private record into it. */
export function projectPublicTeam(snapshot: Pick<PrivateClubSnapshot, 'members' | 'roles'>): PublicTeam {
  const roles = (snapshot.roles || []).map(validatePrivateRole);
  const catalogue = new Map(roles.map(role => [role.id, role]));
  if (catalogue.size !== roles.length) throw new Error('Le catalogue des rôles contient un doublon. Actualisez les adhérents.');
  const people = snapshot.members.map(validatePrivateMember).filter(member => !member.archived && member.roleIds.length > 0).map(member => {
    const assigned = member.roleIds.map(id => {
      const role = catalogue.get(id);
      if (!role) throw new Error('Un rôle attribué est absent du catalogue. Actualisez les adhérents avant de publier l’équipe.');
      return role;
    }).sort(compareRoles);
    return { member, assigned };
  }).sort((a, b) => compareRoles(a.assigned[0], b.assigned[0]) || a.member.lastName.localeCompare(b.member.lastName, 'fr', { numeric: true }) || a.member.firstName.localeCompare(b.member.firstName, 'fr', { numeric: true }) || a.member.id.localeCompare(b.member.id));
  return validatePublicTeam({ version: 1, members: people.map(({ member, assigned }) => ({ name: `${member.firstName} ${member.lastName}`.trim(), roles: assigned.map(role => role.name) })) });
}

export function samePublicTeam(a: PublicTeam, b: PublicTeam) { return JSON.stringify(validatePublicTeam(a)) === JSON.stringify(validatePublicTeam(b)); }

type PrivateTeamClient = Pick<GitHubPrivateClubClient, 'load' | 'assertTeamSourceCurrent'>;
type PublicTeamClient = Pick<GitHubAdminClient, 'publishTeam'>;

/** Retry one concurrent edit with fresh registers; never retry a permission or validation failure. */
export async function publishCurrentClubTeam(privateClient: PrivateTeamClient, publicClient: PublicTeamClient, initial?: PrivateClubSnapshot, stillConnected: () => boolean = () => true) {
  function assertConnected() { if (!stillConnected()) throw new Error('La connexion a été fermée. Reconnectez-vous pour publier l’équipe.'); }
  for (let attempt = 0; attempt < 2; attempt++) {
    assertConnected();
    const snapshot = attempt === 0 && initial ? initial : await privateClient.load();
    assertConnected();
    const team = projectPublicTeam(snapshot);
    const guard = async () => {
      assertConnected();
      await privateClient.assertTeamSourceCurrent(snapshot);
      assertConnected();
    };
    try {
      const result = await publicClient.publishTeam(team, guard);
      // Another administrator may have saved while the two repositories were updating.
      await guard();
      return { ...result, snapshot };
    } catch (failure) {
      if (!stillConnected() || attempt === 1 || !failure || typeof failure !== 'object' || !('code' in failure) || failure.code !== 'conflict') throw failure;
    }
  }
  throw new Error('Actualisez les adhérents avant de publier l’équipe.');
}
