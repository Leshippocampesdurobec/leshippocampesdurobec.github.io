export interface PublicTeamMember { name: string; roles: string[] }
export interface PublicTeam { version: 1; members: PublicTeamMember[] }
export const PUBLIC_TEAM_SOURCE_PATH: 'github-pages/content/team.json';
export const PUBLIC_TEAM_FEED_PATH: '/content/public-team.json';
export const MAX_PUBLIC_TEAM_MEMBERS: 2000;
export const MAX_PUBLIC_TEAM_ROLES: 50;
export function emptyPublicTeam(): PublicTeam;
export function validatePublicTeam(raw: unknown): PublicTeam;
