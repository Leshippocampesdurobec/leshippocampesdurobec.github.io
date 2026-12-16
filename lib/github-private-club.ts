import { validateCalendarEventFields, type PublicEvent } from './public-site-settings.mjs';
import {
  PRIVATE_CLUB_PARTICIPATION_PATH, MAX_PARTICIPATION_BYTES, emptyClubParticipation, validateClubParticipation,
  validateParticipationSettings, saveParticipationSettings as updateParticipationSettings, addParticipationPayment, reverseParticipationPayment,
  type ClubParticipationState, type ParticipationSettings, type AddPaymentInput, type ReversePaymentInput, type ParticipationMutation,
} from './club-participation.ts';
export { PRIVATE_CLUB_PARTICIPATION_PATH } from './club-participation.ts';

/** Private club data never belongs in the public website repository or export. */
export const PRIVATE_CLUB_REPOSITORY = 'Leshippocampesdurobec/Hippocampes-prive';
export const PRIVATE_CLUB_BRANCH = 'main';
export const PRIVATE_CLUB_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const PRIVATE_CLUB_MEMBERS_PATH = 'club/members.json';
export const PRIVATE_CLUB_DOCUMENTS_PATH = 'club/documents.json';
export const PRIVATE_CLUB_DIPLOMAS_PATH = 'club/diplomas.json';
export const PRIVATE_CLUB_ROLES_PATH = 'club/roles.json';
export const PRIVATE_CLUB_CALENDAR_PATH = 'club/agenda-events.json';
export const PRIVATE_CLUB_MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_REGISTER_BYTES = 1024 * 1024;
const MAX_RECORDS = 2000;
const MAX_DIPLOMAS = 500;
const MAX_ROLES = 500;
const REGISTER_PATHS = { members: PRIVATE_CLUB_MEMBERS_PATH, documents: PRIVATE_CLUB_DOCUMENTS_PATH, diplomas: PRIVATE_CLUB_DIPLOMAS_PATH, roles: PRIVATE_CLUB_ROLES_PATH, events: PRIVATE_CLUB_CALENDAR_PATH, participation: PRIVATE_CLUB_PARTICIPATION_PATH };
type Register = keyof typeof REGISTER_PATHS;
type ArrayRegister = Exclude<Register, 'participation' | 'roles'>;
const API = 'https://api.github.com';
const REPO = `/repos/${PRIVATE_CLUB_REPOSITORY}`;
const SHA = /^[a-f0-9]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FILE_PATH = /^club\/files\/([0-9a-f-]{36})\.(pdf|jpg|jpeg|png|webp)$/i;
const MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export interface PrivateMember {
  id: string; firstName: string; lastName: string; email: string; phone: string;
  salutation: string; birthDate: string; address: string; postalCode: string; city: string;
  country: string; insurance: string; secondaryPhone: string; training: string[]; diplomaIds: string[]; roleIds: string[];
  emergencyContact: string; level: string; role: 'member' | 'instructor' | 'treasurer' | 'admin';
  groups: string[]; caciExpiry: string; licenseExpiry: string; licenseNumber: string;
  status: 'pending' | 'active' | 'inactive'; season: string; membershipFormReceived: boolean;
  calendarUserId: string; calendarEnabled: boolean; calendarCordir: boolean;
  notes: string; archived: boolean; updatedAt: string;
}
export interface PrivateDiploma {
  id: string; name: string; category: string; description: string; grantsTrainingAccess: boolean; updatedAt: string;
}
/** Club functions describe the public team. They never grant account permissions. */
export interface PrivateRole {
  id: string; name: string; description: string; order: number; updatedAt: string;
}
interface PrivateRoleAssignment { memberId: string; roleIds: string[] }
interface PrivateRoleRegister { roles: PrivateRole[]; assignments: PrivateRoleAssignment[] }
export interface PrivateCalendarEvent extends PublicEvent {
  audience: 'members' | 'cordir' | 'training'; updatedAt: string;
}
export interface PrivateDocument {
  id: string; title: string; category: string; memberId: string; season: string; description: string;
  filePath: string; filename: string; mimeType: string; size: number; archived: boolean; updatedAt: string;
}
export interface PrivateClubSnapshot {
  headSha: string; treeSha: string; members: PrivateMember[]; documents: PrivateDocument[]; diplomas: PrivateDiploma[]; roles: PrivateRole[]; calendarEvents: PrivateCalendarEvent[];
  participation: ClubParticipationState;
  fileShas: Record<string, string>;
}
export interface PrivateClubCommit { sha: string; url: string }
export interface PrivateMemberImport { version: 1; members: PrivateMember[]; diplomas: PrivateDiploma[] }
export interface PrivateMemberImportPreview { added: number; skipped: number; newDiplomas: number; matchedDiplomas: number }
export interface PrivateClubImportResult extends PrivateClubCommit, PrivateMemberImportPreview { changed: boolean }
export interface PrivateClubAssignmentResult extends PrivateClubCommit { changed: boolean; updatedMembers: number }
export interface PrivateClubParticipationResult extends PrivateClubCommit { changed: boolean; registrationId: string; cycle: number }
export type DiplomaMatchMode = 'any' | 'all';
export class PrivateClubError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = 'PrivateClubError'; this.code = code; }
}

function invalid(message = 'Les informations du dossier sont invalides.'): never { throw new PrivateClubError('validation', message); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('Le dossier contient un champ non pris en charge.');
}
function text(value: unknown, label: string, max: number, optional = true): string {
  if (optional && (value === undefined || value === null || value === '')) return '';
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) invalid(`${label} est obligatoire ou dépasse la longueur autorisée.`);
  return value.trim();
}
function id(value: unknown, optional = false): string {
  if (optional && (value === '' || value === undefined)) return '';
  if (typeof value !== 'string' || !UUID.test(value)) invalid('L’identifiant du dossier est invalide.');
  return value.toLowerCase();
}
function bool(value: unknown, fallback = false): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') invalid('Une case à cocher contient une valeur invalide.');
  return value;
}
function choice<T extends string>(value: unknown, options: T[], fallback: T): T {
  const candidate = value ?? fallback;
  if (typeof candidate !== 'string' || !options.includes(candidate as T)) invalid('Un statut du dossier est invalide.');
  return candidate as T;
}
function day(value: unknown): string {
  const result = text(value, 'La date', 10);
  if (!result) return '';
  const date = new Date(`${result}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || result.startsWith('0000') || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== result) invalid('Renseignez une date valide au format AAAA-MM-JJ.');
  return result;
}
function timestamp(value: unknown): string {
  const result = text(value, 'La date de modification', 30);
  if (result) {
    const parsed = new Date(result);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(result) || result.startsWith('0000') || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== result.slice(0, 19)) invalid('La date de modification est invalide.');
  }
  return result;
}
function labels(value: unknown, label: string, maximum = 20): string[] {
  const raw = value ?? [];
  if (!Array.isArray(raw) || raw.length > maximum) invalid(`Ajoutez au maximum ${maximum} ${label}.`);
  return [...new Set(raw.map(item => text(item, label, 80, false)))];
}
function sha(value: unknown): string {
  if (typeof value !== 'string' || !SHA.test(value)) throw new PrivateClubError('response', 'GitHub a renvoyé une version invalide. Rechargez les dossiers.');
  return value;
}
function checkedFilePath(value: unknown, documentId?: string): { path: string; extension: string } {
  if (typeof value !== 'string') invalid('Le chemin du document privé est invalide.');
  const match = FILE_PATH.exec(value);
  if (!match || !UUID.test(match[1]) || value !== value.toLowerCase() || (documentId && match[1] !== documentId)) invalid('Le document doit être un fichier du dossier privé du club.');
  return { path: value, extension: match[2] };
}

export function validatePrivateMember(value: unknown): PrivateMember {
  const item = object(value);
  fields(item, ['id', 'firstName', 'lastName', 'email', 'phone', 'salutation', 'birthDate', 'address', 'postalCode', 'city', 'country', 'insurance', 'secondaryPhone', 'training', 'diplomaIds', 'roleIds', 'emergencyContact', 'level', 'role', 'groups', 'caciExpiry', 'licenseExpiry', 'licenseNumber', 'status', 'season', 'membershipFormReceived', 'calendarUserId', 'calendarEnabled', 'calendarCordir', 'notes', 'archived', 'updatedAt']);
  const email = text(item.email, 'L’adresse email', 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) invalid('L’adresse email est invalide.');
  const groups = labels(item.groups, 'groupes');
  const rawDiplomas = item.diplomaIds ?? [];
  if (!Array.isArray(rawDiplomas) || rawDiplomas.length > 50) invalid('Attribuez au maximum 50 diplômes à un adhérent.');
  const diplomaIds = [...new Set(rawDiplomas.map(value => id(value)))];
  const rawRoles = item.roleIds ?? [];
  if (!Array.isArray(rawRoles) || rawRoles.length > 50) invalid('Attribuez au maximum 50 rôles à un adhérent.');
  const roleIds = [...new Set(rawRoles.map(value => id(value)))];
  return {
    id: id(item.id), firstName: text(item.firstName, 'Le prénom', 80, false), lastName: text(item.lastName, 'Le nom', 80, false),
    email, phone: text(item.phone, 'Le téléphone', 50), emergencyContact: text(item.emergencyContact, 'La personne à prévenir', 250),
    salutation: text(item.salutation, 'La civilité', 40), birthDate: day(item.birthDate), address: text(item.address, 'L’adresse', 500),
    postalCode: text(item.postalCode, 'Le code postal', 20), city: text(item.city, 'La ville', 120), country: text(item.country, 'Le pays', 80),
    insurance: text(item.insurance, 'L’assurance', 200), secondaryPhone: text(item.secondaryPhone, 'Le téléphone secondaire', 50),
    training: labels(item.training, 'préparations'), diplomaIds, roleIds,
    level: text(item.level, 'Le niveau', 80), role: choice(item.role, ['member', 'instructor', 'treasurer', 'admin'], 'member'), groups,
    caciExpiry: day(item.caciExpiry), licenseExpiry: day(item.licenseExpiry), licenseNumber: text(item.licenseNumber, 'La licence', 80),
    status: choice(item.status, ['pending', 'active', 'inactive'], 'pending'), season: text(item.season, 'La saison', 40),
    calendarUserId: id(item.calendarUserId, true), calendarEnabled: bool(item.calendarEnabled), calendarCordir: bool(item.calendarCordir),
    membershipFormReceived: bool(item.membershipFormReceived), notes: text(item.notes, 'Les notes administratives', 4000),
    archived: bool(item.archived), updatedAt: timestamp(item.updatedAt),
  };
}

export function validatePrivateDiploma(value: unknown): PrivateDiploma {
  const item = object(value);
  fields(item, ['id', 'name', 'category', 'description', 'grantsTrainingAccess', 'updatedAt']);
  return { id: id(item.id), name: text(item.name, 'Le nom du diplôme', 120, false), category: text(item.category, 'La catégorie', 80), description: text(item.description, 'La description', 1000), grantsTrainingAccess: bool(item.grantsTrainingAccess), updatedAt: timestamp(item.updatedAt) };
}

export function validatePrivateRole(value: unknown): PrivateRole {
  const item = object(value);
  fields(item, ['id', 'name', 'description', 'order', 'updatedAt']);
  const order = item.order === undefined ? 0 : item.order;
  if (typeof order !== 'number' || !Number.isSafeInteger(order) || order < 0 || order > 9999) invalid('L’ordre du rôle doit être un entier entre 0 et 9999.');
  return { id: id(item.id), name: text(item.name, 'Le nom du rôle', 120, false).replace(/\s+/gu, ' '), description: text(item.description, 'La description', 1000), order, updatedAt: timestamp(item.updatedAt) };
}

const CALENDAR_FIELDS = ['id', 'title', 'date', 'endDate', 'startTime', 'endTime', 'dateLabel', 'dateValue', 'category', 'calendarCategory', 'status', 'timeLabel', 'description', 'contactSubject', 'location', 'calendarDescription', 'sourceUrl'];
export function validatePrivateCalendarEvent(value: unknown): PrivateCalendarEvent {
  const item = object(value);
  fields(item, [...CALENDAR_FIELDS, 'audience', 'updatedAt']);
  if (item.audience !== 'members' && item.audience !== 'cordir' && item.audience !== 'training') invalid('Choisissez un agenda privé : Membres, CODIR ou Entraînement.');
  const audience = item.audience;
  // Require a stable id for private updates; never derive one from a confidential title.
  const eventId = text(item.id, 'L’identifiant de l’événement', 120, false);
  if (!/^[a-z0-9][a-z0-9_-]{0,119}$/.test(eventId)) invalid('L’identifiant de l’événement doit contenir seulement des lettres minuscules, chiffres et tirets.');
  const updatedAt = timestamp(item.updatedAt);
  const commonFields = Object.fromEntries(CALENDAR_FIELDS.map(key => [key, item[key]]));
  try { return { ...validateCalendarEventFields(commonFields), audience, updatedAt }; }
  catch (error) { return invalid(error instanceof Error ? error.message : 'L’événement privé est invalide.'); }
}

export function validatePrivateDocument(value: unknown): PrivateDocument {
  const item = object(value);
  fields(item, ['id', 'title', 'category', 'memberId', 'season', 'description', 'filePath', 'filename', 'mimeType', 'size', 'archived', 'updatedAt']);
  const documentId = id(item.id);
  const file = checkedFilePath(item.filePath, documentId);
  const filename = text(item.filename, 'Le nom du fichier', 180, false);
  if (/[\\/\u0000-\u001f]/u.test(filename) || filename.startsWith('.') || filename.split('.').at(-1)?.toLowerCase() !== file.extension) invalid('Le nom du fichier et son format ne correspondent pas.');
  if (item.mimeType !== MIME[file.extension]) invalid('Le type du document ne correspond pas à son extension.');
  if (typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > PRIVATE_CLUB_MAX_FILE_BYTES) invalid('Le document doit peser entre 1 octet et 5 Mio.');
  return {
    id: documentId, title: text(item.title, 'Le titre', 200, false), category: text(item.category, 'La catégorie', 80),
    memberId: id(item.memberId, true), season: text(item.season, 'La saison', 40), description: text(item.description, 'La description', 4000),
    filePath: file.path, filename, mimeType: MIME[file.extension], size: item.size, archived: bool(item.archived), updatedAt: timestamp(item.updatedAt),
  };
}
function list<T extends { id: string }>(value: unknown, validate: (value: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > MAX_RECORDS) invalid('Le registre dépasse la capacité de cet espace.');
  const result = value.map(validate);
  if (new Set(result.map(item => item.id)).size !== result.length) invalid('Le registre contient des identifiants en double.');
  return result;
}
function memberList(value: unknown): PrivateMember[] {
  const result = list(value, validatePrivateMember);
  const calendarUsers = result.map(member => member.calendarUserId).filter(Boolean);
  if (new Set(calendarUsers).size !== calendarUsers.length) invalid('Ce compte de connexion est déjà lié à un autre adhérent. Un compte ne peut être rattaché qu’à une seule fiche.');
  return result;
}
function calendarEventList(value: unknown): PrivateCalendarEvent[] {
  const result = list(value, validatePrivateCalendarEvent);
  if (result.length > 150) invalid('Les agendas privés peuvent contenir au maximum 150 événements.');
  return result;
}
function normalizedName(value: string): string { return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('fr-FR'); }
function diplomaKey(value: PrivateDiploma): string { return `${normalizedName(value.category)}\u001f${normalizedName(value.name)}`; }
function diplomaList(value: unknown): PrivateDiploma[] {
  const result = list(value, validatePrivateDiploma);
  if (result.length > MAX_DIPLOMAS) invalid('Le catalogue peut contenir au maximum 500 diplômes.');
  if (new Set(result.map(diplomaKey)).size !== result.length) invalid('Un diplôme de cette catégorie existe déjà dans le catalogue.');
  return result;
}
function validateDiplomaReferences(members: PrivateMember[], diplomas: PrivateDiploma[]) {
  const ids = new Set(diplomas.map(diploma => diploma.id));
  if (members.some(member => member.diplomaIds.some(diplomaId => !ids.has(diplomaId)))) invalid('Un diplôme attribué est absent du catalogue. Rechargez les dossiers avant d’enregistrer.');
}
function roleList(value: unknown): PrivateRole[] {
  const result = list(value, validatePrivateRole);
  if (result.length > MAX_ROLES) invalid('Le catalogue peut contenir au maximum 500 rôles.');
  if (new Set(result.map(role => normalizedName(role.name))).size !== result.length) invalid('Un rôle portant ce nom existe déjà dans le catalogue.');
  return result;
}
function validateRoleReferences(members: PrivateMember[], roles: PrivateRole[]) {
  const ids = new Set(roles.map(role => role.id));
  if (members.some(member => member.roleIds.some(roleId => !ids.has(roleId)))) invalid('Un rôle attribué est absent du catalogue. Rechargez les dossiers avant d’enregistrer.');
}

/** This is an eligibility calculation only; authenticated server-side reads enforce it. */
export function getMemberCalendarAccess(member: PrivateMember, diplomas: PrivateDiploma[]): { members: boolean; cordir: boolean; training: boolean } {
  const denied = { members: false, cordir: false, training: false };
  try {
    const checked = validatePrivateMember(member), catalogue = diplomaList(diplomas);
    validateDiplomaReferences([checked], catalogue);
    if (!checked.calendarEnabled || !checked.calendarUserId || checked.archived) return denied;
    const assigned = new Set(checked.diplomaIds);
    return { members: true, cordir: checked.calendarCordir, training: catalogue.some(diploma => assigned.has(diploma.id) && diploma.grantsTrainingAccess) };
  } catch { return denied; }
}

/** No diploma is inferred from a role, a preparation, a legacy level or a certificate date. */
export function matchesMemberDiplomas(member: Pick<PrivateMember, 'diplomaIds'>, selectedIds: string[], mode: DiplomaMatchMode = 'any'): boolean {
  if (!Array.isArray(selectedIds) || !['any', 'all'].includes(mode)) invalid('Choisissez un filtre de diplômes valide.');
  if (!selectedIds.length) return true;
  const assigned = new Set(member.diplomaIds);
  return mode === 'all' ? selectedIds.every(diplomaId => assigned.has(diplomaId)) : selectedIds.some(diplomaId => assigned.has(diplomaId));
}

export function matchesMemberRoles(member: Pick<PrivateMember, 'roleIds'>, selectedIds: string[], mode: DiplomaMatchMode = 'any'): boolean {
  if (!Array.isArray(selectedIds) || !['any', 'all'].includes(mode)) invalid('Choisissez un filtre de rôles valide.');
  if (!selectedIds.length) return true;
  const assigned = new Set(member.roleIds ?? []);
  return mode === 'all' ? selectedIds.every(roleId => assigned.has(roleId)) : selectedIds.some(roleId => assigned.has(roleId));
}

export function validatePrivateMemberImport(value: unknown): PrivateMemberImport {
  const raw = object(value);
  fields(raw, ['version', 'members', 'diplomas']);
  if (raw.version !== 1) invalid('Ce format d’import des adhérents n’est pas pris en charge.');
  const members = memberList(raw.members), diplomas = diplomaList(raw.diplomas);
  if (members.some(member => member.roleIds.length)) invalid('Un import ne peut pas attribuer de rôle public. Affectez les rôles depuis les fiches des adhérents.');
  if (members.some(member => member.calendarUserId || member.calendarEnabled || member.calendarCordir) || diplomas.some(diploma => diploma.grantsTrainingAccess)) invalid('Un import ne peut pas attribuer une identité de connexion ou des droits d’accès aux agendas. Configurez ces droits depuis les fiches et le catalogue.');
  validateDiplomaReferences(members, diplomas);
  const result: PrivateMemberImport = { version: 1, members, diplomas };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > PRIVATE_CLUB_MAX_IMPORT_BYTES) invalid('Le fichier d’import dépasse 2 Mio.');
  return result;
}

function memberIdentityKeys(member: PrivateMember): string[] {
  const keys = [`id:${member.id}`];
  const license = member.licenseNumber.replace(/\s+/gu, '').toLocaleUpperCase('fr-FR');
  if (license) keys.push(`license:${license}`);
  const name = `${normalizedName(member.lastName)}\u001f${normalizedName(member.firstName)}`;
  if (member.birthDate) keys.push(`person:${name}\u001f${member.birthDate}`);
  // Emails are not identities: relatives can share an address, including namesakes.
  return keys;
}

function planMemberImport(payload: PrivateMemberImport, snapshot: Pick<PrivateClubSnapshot, 'members' | 'diplomas'>): { members: PrivateMember[]; diplomas: PrivateDiploma[]; preview: PrivateMemberImportPreview } {
  const members = memberList(snapshot.members), diplomas = diplomaList(snapshot.diplomas);
  validateDiplomaReferences(members, diplomas);
  const byId = new Map(diplomas.map(diploma => [diploma.id, diploma]));
  const byName = new Map(diplomas.map(diploma => [diplomaKey(diploma), diploma]));
  const remap = new Map<string, string>();
  const preview: PrivateMemberImportPreview = { added: 0, skipped: 0, newDiplomas: 0, matchedDiplomas: 0 };
  for (const diploma of payload.diplomas) {
    const existing = byId.get(diploma.id) ?? byName.get(diplomaKey(diploma));
    if (existing) { remap.set(diploma.id, existing.id); preview.matchedDiplomas++; }
    else {
      diplomas.push(diploma); byId.set(diploma.id, diploma); byName.set(diplomaKey(diploma), diploma);
      remap.set(diploma.id, diploma.id); preview.newDiplomas++;
    }
  }
  const identities = new Set(members.flatMap(memberIdentityKeys));
  for (const member of payload.members) {
    const keys = memberIdentityKeys(member);
    if (keys.some(key => identities.has(key))) { preview.skipped++; continue; }
    const diplomaIds = [...new Set(member.diplomaIds.map(diplomaId => {
      const mapped = remap.get(diplomaId);
      if (!mapped) invalid('Un diplôme de l’import est absent du catalogue fourni.');
      return mapped;
    }))];
    members.push({ ...member, diplomaIds }); keys.forEach(key => identities.add(key)); preview.added++;
  }
  memberList(members); diplomaList(diplomas); validateDiplomaReferences(members, diplomas);
  return { members, diplomas, preview };
}

/** Additions only: existing dossiers and administrator edits are never overwritten by an import. */
export function previewPrivateMemberImport(value: PrivateMemberImport, snapshot: Pick<PrivateClubSnapshot, 'members' | 'diplomas'>): PrivateMemberImportPreview {
  return planMemberImport(validatePrivateMemberImport(value), snapshot).preview;
}
function decodeBase64(value: unknown, max: number): Uint8Array {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4 + Math.ceil(max / 40) + 8) invalid('Le fichier est trop volumineux ou invalide.');
  const compact = value.replace(/[\r\n]/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(compact)) invalid('Le fichier n’a pas pu être préparé.');
  let binary: string;
  try { binary = atob(compact); } catch { return invalid('Le fichier n’a pas pu être préparé.'); }
  if (!binary.length || binary.length > max) invalid('Le fichier est vide ou trop volumineux.');
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function dimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 30000 || height > 30000 || width * height > 100000000) invalid('Les dimensions de l’image sont invalides ou trop grandes.');
}
/** Download only. Never execute or embed uploaded documents as HTML. */
export function validatePrivateFile(bytes: Uint8Array, filePath: string): string {
  const { extension } = checkedFilePath(filePath);
  if (!bytes.length || bytes.length > PRIVATE_CLUB_MAX_FILE_BYTES) invalid('Le document doit peser au maximum 5 Mio.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  const u24 = (offset: number) => bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16;
  if (extension === 'pdf' && bytes.length >= 16 && /^%PDF-[12]\.\d/.test(ascii(0, 8)) && ascii(Math.max(0, bytes.length - 2048), 2048).includes('%%EOF')) return MIME.pdf;
  if (extension === 'png' && bytes.length >= 33 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte) && ascii(12, 4) === 'IHDR' && view.getUint32(8) === 13) { dimensions(view.getUint32(16), view.getUint32(20)); return MIME.png; }
  if (['jpg', 'jpeg'].includes(extension) && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) { dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3)); return MIME[extension]; }
      offset += length;
    }
  }
  if (extension === 'webp' && bytes.length >= 25 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP' && view.getUint32(4, true) + 8 <= bytes.length) {
    const kind = ascii(12, 4);
    if (kind === 'VP8X' && bytes.length >= 30 && view.getUint32(16, true) >= 10) { dimensions(u24(24) + 1, u24(27) + 1); return MIME.webp; }
    if (kind === 'VP8L' && view.getUint32(16, true) >= 5 && bytes[20] === 0x2f) { const bits = view.getUint32(21, true); dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1); return MIME.webp; }
    if (kind === 'VP8 ' && bytes.length >= 30 && [0x9d, 0x01, 0x2a].every((byte, i) => bytes[23 + i] === byte)) { dimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff); return MIME.webp; }
  }
  return invalid('Importez un véritable PDF, JPEG, PNG ou WebP avec l’extension correspondante.');
}
interface TreeEntry { path: string; sha: string; mode: string; size?: number }
interface GitState { headSha: string; treeSha: string; entries: TreeEntry[]; fileShas: Record<string, string> }
interface PendingFile { path: string; content: string; encoding?: 'base64' }

export class GitHubPrivateClubClient {
  #token: string;
  #fetch: typeof fetch;
  #controller = new AbortController();
  #login = '';
  #connected = false;
  #saving = false;

  constructor(token: string, fetcher: typeof fetch = fetch) {
    const value = token.trim();
    if (!/^github_pat_[A-Za-z0-9_]{20,250}$/.test(value) && !/^ghp_[A-Za-z0-9]{36,250}$/.test(value)) invalid('Utilisez un jeton GitHub valide : accès fin pour le propriétaire, ou classique pour un collaborateur déjà autorisé.');
    this.#token = value; this.#fetch = fetcher.bind(globalThis);
  }
  destroy() { this.#token = ''; this.#login = ''; this.#connected = false; this.#controller.abort(); }

  async #request(path: string, method = 'GET', body?: unknown): Promise<Record<string, unknown>> {
    if (!this.#token || this.#controller.signal.aborted) throw new PrivateClubError('authentication', 'Reconnectez-vous pour accéder aux dossiers privés.');
    let response: Response;
    try {
      response = await this.#fetch(API + path, {
        method, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.#token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: this.#controller.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new PrivateClubError('network', this.#controller.signal.aborted ? 'La connexion privée a été fermée.' : 'Le navigateur n’a pas pu contacter l’API GitHub. Vérifiez la connexion puis réessayez ; votre saisie reste ouverte.'); }
    if (!response.ok) {
      if (response.status === 401) throw new PrivateClubError('authentication', 'Le jeton GitHub est invalide ou a expiré. Reconnectez-vous.');
      if (response.status === 403 || response.status === 429) throw new PrivateClubError('permission', response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub limite temporairement les requêtes. Réessayez dans un instant.' : 'GitHub refuse cet accès. Autorisez Contents en lecture et écriture sur Hippocampes-prive.');
      if (response.status === 404) throw new PrivateClubError('not-found', 'Le dépôt privé ou son contenu est introuvable. Vérifiez l’accès à Hippocampes-prive et sa branche main.');
      if (response.status === 409 || response.status === 422) throw new PrivateClubError('conflict', 'Le dossier a changé ou la modification a été refusée. Rechargez les données avant de réessayer. Votre saisie reste ouverte.');
      throw new PrivateClubError('service', 'GitHub n’a pas confirmé l’opération. Votre saisie reste ouverte.');
    }
    let result: unknown;
    try { result = await response.json(); } catch { throw new PrivateClubError('response', 'La réponse de GitHub est illisible.'); }
    return object(result);
  }

  async #verifyPrivate() {
    const repo = await this.#request(REPO);
    if (typeof repo.full_name !== 'string' || repo.full_name.toLowerCase() !== PRIVATE_CLUB_REPOSITORY.toLowerCase() || repo.private !== true || (repo.visibility !== undefined && repo.visibility !== 'private')) throw new PrivateClubError('privacy', 'L’accès est bloqué : le dépôt des adhérents doit être privé. Aucun dossier ne sera lu ou enregistré.');
    if (repo.has_pages === true) throw new PrivateClubError('privacy', 'Le dépôt privé ne doit pas publier de site GitHub Pages. Désactivez sa publication avant d’ouvrir les dossiers.');
    const owner = this.#login.toLowerCase() === PRIVATE_CLUB_REPOSITORY.split('/')[0].toLowerCase();
    // On a personal repository, the authorized private collaborators are the club dossier
    // administrators. A member's descriptive role never grants access to this repository.
    const canWrite = repo.permissions === undefined ? owner : object(repo.permissions).push === true;
    if (!canWrite || repo.archived === true || repo.disabled === true) throw new PrivateClubError('permission', 'Cet espace est réservé aux administrateurs disposant d’un accès d’écriture actif au dépôt privé.');
  }
  async #git(path: string, method = 'GET', body?: unknown) {
    // Check immediately before every content request, including each upload step.
    await this.#verifyPrivate();
    return this.#request(REPO + path, method, body);
  }
  async connect(): Promise<{ login: string; avatarUrl: string }> {
    const user = await this.#request('/user');
    if (typeof user.login !== 'string' || !/^[A-Za-z0-9-]{1,39}$/.test(user.login)) throw new PrivateClubError('response', 'L’identité GitHub n’a pas pu être vérifiée.');
    this.#login = user.login;
    await this.#verifyPrivate();
    this.#connected = true;
    return { login: user.login, avatarUrl: typeof user.avatar_url === 'string' && /^https:\/\/avatars\.githubusercontent\.com\//.test(user.avatar_url) ? user.avatar_url : '' };
  }
  async #state(): Promise<GitState> {
    if (!this.#connected) await this.connect();
    const ref = await this.#git(`/git/ref/heads/${PRIVATE_CLUB_BRANCH}`);
    const refObject = object(ref.object);
    if (refObject.type !== undefined && refObject.type !== 'commit') throw new PrivateClubError('response', 'La branche privée ne référence pas une version valide.');
    const headSha = sha(refObject.sha);
    const commit = await this.#git(`/git/commits/${headSha}`);
    const treeSha = sha(object(commit.tree).sha);
    const tree = await this.#git(`/git/trees/${treeSha}?recursive=1`);
    if (tree.truncated || !Array.isArray(tree.tree) || tree.tree.length > 10000) throw new PrivateClubError('response', 'La liste complète des dossiers privés n’a pas pu être chargée.');
    const entries: TreeEntry[] = [], fileShas: Record<string, string> = Object.create(null);
    for (const raw of tree.tree) {
      const item = object(raw);
      if (typeof item.path !== 'string' || typeof item.type !== 'string' || typeof item.mode !== 'string') throw new PrivateClubError('response', 'La liste des dossiers privés est invalide.');
      if (item.type === 'tree') continue;
      if (item.path.startsWith('club/') && (item.type !== 'blob' || item.mode !== '100644')) throw new PrivateClubError('response', 'Les liens et fichiers spéciaux sont interdits dans les dossiers privés.');
      if (item.type !== 'blob') continue;
      if (Object.hasOwn(fileShas, item.path)) throw new PrivateClubError('response', 'La liste des dossiers privés contient un doublon.');
      if (item.path.startsWith('club/') && !Object.values(REGISTER_PATHS).includes(item.path)) checkedFilePath(item.path);
      const entry: TreeEntry = { path: item.path, sha: sha(item.sha), mode: item.mode };
      if (item.size !== undefined) {
        if (typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size < 0) throw new PrivateClubError('response', 'La taille d’un fichier privé est invalide.');
        entry.size = item.size;
      }
      entries.push(entry); fileShas[item.path] = entry.sha;
    }
    return { headSha, treeSha, entries, fileShas };
  }
  async #blob(fileSha: string, maximum: number): Promise<Uint8Array> {
    const blob = await this.#git(`/git/blobs/${sha(fileSha)}`);
    if (blob.encoding !== 'base64' || typeof blob.size !== 'number' || !Number.isSafeInteger(blob.size) || blob.size < 1 || blob.size > maximum) throw new PrivateClubError('response', 'Le fichier privé est vide, trop volumineux ou illisible.');
    const bytes = decodeBase64(blob.content, maximum);
    if (bytes.byteLength !== blob.size) throw new PrivateClubError('response', 'Le fichier privé reçu est incomplet.');
    return bytes;
  }
  async #register(state: GitState, path: string, key: ArrayRegister): Promise<unknown[]> {
    const entry = state.entries.find(item => item.path === path);
    if (!entry) return [];
    if (entry.mode !== '100644' || (entry.size !== undefined && entry.size > MAX_REGISTER_BYTES)) throw new PrivateClubError('response', 'Le registre privé est invalide ou trop volumineux.');
    const bytes = await this.#blob(entry.sha, MAX_REGISTER_BYTES);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new PrivateClubError('response', 'Le registre privé ne contient pas un texte valide.'); }
    const value = object(raw);
    fields(value, ['version', key]);
    if (!(value.version === 1 || key === 'members' && value.version === 2) || !Array.isArray(value[key])) throw new PrivateClubError('response', 'Le format du registre privé n’est pas pris en charge.');
    return value[key] as unknown[];
  }
  async #participationRegister(state: GitState): Promise<ClubParticipationState> {
    const entry = state.entries.find(item => item.path === PRIVATE_CLUB_PARTICIPATION_PATH);
    if (!entry) return emptyClubParticipation();
    if (entry.mode !== '100644' || (entry.size !== undefined && entry.size > MAX_PARTICIPATION_BYTES)) throw new PrivateClubError('response', 'Le registre des participations est invalide ou trop volumineux.');
    const bytes = await this.#blob(entry.sha, MAX_PARTICIPATION_BYTES);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new PrivateClubError('response', 'Le registre des participations ne contient pas un texte valide.'); }
    return validateClubParticipation(raw);
  }
  async #rolesRegister(state: GitState): Promise<PrivateRoleRegister> {
    const entry = state.entries.find(item => item.path === PRIVATE_CLUB_ROLES_PATH);
    if (!entry) return { roles: [], assignments: [] };
    if (entry.mode !== '100644' || (entry.size !== undefined && entry.size > MAX_REGISTER_BYTES)) throw new PrivateClubError('response', 'Le registre des rôles est invalide ou trop volumineux.');
    const bytes = await this.#blob(entry.sha, MAX_REGISTER_BYTES);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new PrivateClubError('response', 'Le registre des rôles ne contient pas un texte valide.'); }
    const value = object(raw);
    fields(value, ['version', 'roles', 'assignments']);
    if (value.version !== 1) throw new PrivateClubError('response', 'Le format du registre des rôles n’est pas pris en charge.');
    const roles = roleList(value.roles);
    const rawAssignments = value.assignments === undefined ? [] : value.assignments;
    if (!Array.isArray(rawAssignments) || rawAssignments.length > MAX_RECORDS) invalid('Les attributions de rôles dépassent la capacité du registre.');
    const assignments = rawAssignments.map(rawAssignment => {
      const assignment = object(rawAssignment);
      fields(assignment, ['memberId', 'roleIds']);
      if (!Array.isArray(assignment.roleIds) || assignment.roleIds.length > 50) invalid('Attribuez au maximum 50 rôles à un adhérent.');
      return { memberId: id(assignment.memberId), roleIds: [...new Set(assignment.roleIds.map(value => id(value)))] };
    });
    if (new Set(assignments.map(assignment => assignment.memberId)).size !== assignments.length) invalid('Un adhérent apparaît plusieurs fois dans les attributions de rôles.');
    return { roles, assignments };
  }
  async #snapshot(state: GitState): Promise<PrivateClubSnapshot> {
    const storedMembers = memberList(await this.#register(state, PRIVATE_CLUB_MEMBERS_PATH, 'members'));
    const documents = list(await this.#register(state, PRIVATE_CLUB_DOCUMENTS_PATH, 'documents'), validatePrivateDocument);
    const diplomas = diplomaList(await this.#register(state, PRIVATE_CLUB_DIPLOMAS_PATH, 'diplomas'));
    const { roles, assignments } = await this.#rolesRegister(state);
    const assignedRoles = new Map(assignments.map(assignment => [assignment.memberId, assignment.roleIds]));
    // Keep the persisted member schema compatible with the member authentication service.
    // Club roles are assembled only from their dedicated private register.
    const members = storedMembers.map(member => ({ ...member, roleIds: assignedRoles.get(member.id) || [] }));
    const calendarEvents = calendarEventList(await this.#register(state, PRIVATE_CLUB_CALENDAR_PATH, 'events'));
    const participation = await this.#participationRegister(state);
    validateDiplomaReferences(members, diplomas);
    validateRoleReferences(members, roles);
    const memberIds = new Set(members.map(member => member.id));
    if (assignments.some(assignment => !memberIds.has(assignment.memberId))) throw new PrivateClubError('response', 'Un rôle est attribué à un adhérent absent du registre privé.');
    if (participation.registrations.some(registration => !memberIds.has(registration.memberId))) throw new PrivateClubError('response', 'Une inscription est rattachée à un adhérent absent du registre privé.');
    for (const document of documents) {
      if (document.memberId && !memberIds.has(document.memberId)) throw new PrivateClubError('response', 'Un document est rattaché à un adhérent absent du registre.');
      const entry = state.entries.find(item => item.path === document.filePath);
      if (!entry || entry.mode !== '100644' || (entry.size !== undefined && entry.size !== document.size)) throw new PrivateClubError('response', 'Le fichier d’un document est absent ou ne correspond pas à sa fiche.');
    }
    return { headSha: state.headSha, treeSha: state.treeSha, fileShas: state.fileShas, members, documents, diplomas, roles, calendarEvents, participation };
  }
  async load(): Promise<PrivateClubSnapshot> { return this.#snapshot(await this.#state()); }
  /** Recheck the team source without loading personal dossiers or copying them publicly. */
  async assertTeamSourceCurrent(snapshot: PrivateClubSnapshot): Promise<void> {
    const state = await this.#state();
    this.#expected(snapshot, state, PRIVATE_CLUB_MEMBERS_PATH);
    this.#expected(snapshot, state, PRIVATE_CLUB_ROLES_PATH);
  }
  #expected(snapshot: PrivateClubSnapshot, current: GitState, path: string) {
    const previous = snapshot.fileShas[path];
    if (previous !== undefined) sha(previous);
    if ((previous ?? null) !== (current.fileShas[path] ?? null)) throw new PrivateClubError('conflict', 'Le dossier a été modifié depuis son ouverture. Rechargez les données avant d’enregistrer. Votre saisie reste ouverte.');
  }
  #serialize(key: ArrayRegister, values: PrivateMember[] | PrivateDocument[] | PrivateDiploma[] | PrivateCalendarEvent[]): string {
    // Role assignments live in roles.json; old member services must never receive this field.
    const storedValues = key === 'members' ? (values as PrivateMember[]).map(({ roleIds: _roleIds, ...member }) => member) : values;
    const content = JSON.stringify({ version: key === 'members' ? 2 : 1, [key]: storedValues }, null, 2) + '\n';
    if (new TextEncoder().encode(content).byteLength > MAX_REGISTER_BYTES) invalid('Le registre dépasse 1 Mio. Réduisez les notes ou archivez les données dans un outil adapté.');
    return content;
  }
  #serializeRoles(roles: PrivateRole[], members: PrivateMember[]): string {
    const catalogue = roleList(roles);
    validateRoleReferences(members, catalogue);
    const assignments = members.filter(member => member.roleIds.length).map(member => ({ memberId: member.id, roleIds: member.roleIds }));
    const content = JSON.stringify({ version: 1, roles: catalogue, assignments }, null, 2) + '\n';
    if (new TextEncoder().encode(content).byteLength > MAX_REGISTER_BYTES) invalid('Le registre des rôles dépasse 1 Mio. Réduisez les descriptions ou les attributions avant d’enregistrer.');
    return content;
  }
  #serializeParticipation(value: ClubParticipationState): string {
    const content = JSON.stringify(validateClubParticipation(value), null, 2) + '\n';
    if (new TextEncoder().encode(content).byteLength > MAX_PARTICIPATION_BYTES) invalid('Le registre des participations dépasse 1 Mio. Aucun historique ne sera supprimé automatiquement.');
    return content;
  }
  async #save(snapshot: PrivateClubSnapshot, registers: Register[], prepare: (latest: PrivateClubSnapshot) => PendingFile[], message?: string): Promise<PrivateClubCommit> {
    if (this.#saving) throw new PrivateClubError('busy', 'Un enregistrement privé est déjà en cours.');
    this.#saving = true;
    try {
      const state = await this.#state();
      const registerPaths = registers.map(register => REGISTER_PATHS[register]);
      for (const path of registerPaths) this.#expected(snapshot, state, path);
      const latest = await this.#snapshot(state);
      const pending = prepare(latest);
      if (!pending.length) return { sha: state.headSha, url: `https://github.com/${PRIVATE_CLUB_REPOSITORY}/commit/${state.headSha}` };
      if (new Set(pending.map(file => file.path)).size !== pending.length) invalid('Un fichier privé ne peut pas être enregistré deux fois dans la même opération.');
      for (const file of pending) {
        if (!registerPaths.includes(file.path)) {
          if (!registers.includes('documents')) invalid('Le chemin d’enregistrement privé est invalide.');
          checkedFilePath(file.path); this.#expected(snapshot, state, file.path);
        }
      }
      const treeEntries: Array<{ path: string; mode: string; type: string; content?: string; sha?: string }> = [];
      for (const file of pending) {
        if (file.encoding === 'base64') {
          const blob = await this.#git('/git/blobs', 'POST', { encoding: 'base64', content: file.content });
          treeEntries.push({ path: file.path, mode: '100644', type: 'blob', sha: sha(blob.sha) });
        } else treeEntries.push({ path: file.path, mode: '100644', type: 'blob', content: file.content });
      }
      const tree = await this.#git('/git/trees', 'POST', { base_tree: state.treeSha, tree: treeEntries });
      const commitMessage = message ?? (registers[0] === 'members' ? 'Mettre à jour le registre des adhérents' : registers[0] === 'diplomas' ? 'Mettre à jour le catalogue des diplômes' : 'Mettre à jour les documents privés du club');
      const commit = await this.#git('/git/commits', 'POST', { message: commitMessage, tree: sha(tree.sha), parents: [state.headSha] });
      const commitSha = sha(commit.sha);
      const ref = await this.#git(`/git/refs/heads/${PRIVATE_CLUB_BRANCH}`, 'PATCH', { sha: commitSha, force: false });
      if (sha(object(ref.object).sha) !== commitSha) throw new PrivateClubError('response', 'GitHub n’a pas confirmé la version enregistrée. Rechargez les données avant de réessayer.');
      return { sha: commitSha, url: `https://github.com/${PRIVATE_CLUB_REPOSITORY}/commit/${commitSha}` };
    } finally { this.#saving = false; }
  }
  async saveMember(member: PrivateMember, snapshot: PrivateClubSnapshot, newDiplomas: PrivateDiploma[] = [], newRoles: PrivateRole[] = []): Promise<PrivateClubCommit> {
    const checked = validatePrivateMember(member);
    const additions = diplomaList(newDiplomas);
    const roleAdditions = roleList(newRoles);
    return this.#save(snapshot, ['members', 'diplomas', 'roles'], latest => {
      const updatedAt = new Date().toISOString();
      const next = { ...checked, updatedAt };
      const diplomas = diplomaList([...latest.diplomas, ...additions.map(diploma => ({ ...diploma, updatedAt }))]);
      const roles = roleList([...latest.roles, ...roleAdditions.map(role => ({ ...role, updatedAt }))]);
      const members = latest.members.some(item => item.id === next.id) ? latest.members.map(item => item.id === next.id ? next : item) : [...latest.members, next];
      memberList(members);
      validateDiplomaReferences(members, diplomas);
      validateRoleReferences(members, roles);
      const previousRoles = latest.members.find(item => item.id === next.id)?.roleIds || [];
      const rolesChanged = roleAdditions.length > 0 || previousRoles.length !== next.roleIds.length || previousRoles.some((roleId, index) => roleId !== next.roleIds[index]);
      return [
        { path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) },
        ...(additions.length ? [{ path: PRIVATE_CLUB_DIPLOMAS_PATH, content: this.#serialize('diplomas', diplomas) }] : []),
        ...(rolesChanged ? [{ path: PRIVATE_CLUB_ROLES_PATH, content: this.#serializeRoles(roles, members) }] : []),
      ];
    });
  }
  async archiveMember(memberId: string, archived: boolean, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checkedId = id(memberId); bool(archived);
    const member = snapshot.members.find(item => item.id === checkedId);
    if (!member) invalid('Cet adhérent n’est plus présent. Rechargez les dossiers.');
    return this.saveMember({ ...member, archived }, snapshot);
  }
  async saveDiploma(diploma: PrivateDiploma, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checked = validatePrivateDiploma(diploma);
    return this.#save(snapshot, ['diplomas'], latest => {
      const next = { ...checked, updatedAt: new Date().toISOString() };
      const diplomas = diplomaList(latest.diplomas.some(item => item.id === next.id) ? latest.diplomas.map(item => item.id === next.id ? next : item) : [...latest.diplomas, next]);
      validateDiplomaReferences(latest.members, diplomas);
      return [{ path: PRIVATE_CLUB_DIPLOMAS_PATH, content: this.#serialize('diplomas', diplomas) }];
    });
  }
  /** Removes the current definition and all its assignments in one commit; Git history is retained. */
  async deleteDiploma(diplomaId: string, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checkedId = id(diplomaId);
    return this.#save(snapshot, ['diplomas', 'members'], latest => {
      if (!latest.diplomas.some(item => item.id === checkedId)) invalid('Ce diplôme n’est plus présent. Rechargez le catalogue.');
      const diplomas = latest.diplomas.filter(item => item.id !== checkedId);
      const updatedAt = new Date().toISOString();
      const members = latest.members.map(member => member.diplomaIds.includes(checkedId) ? { ...member, diplomaIds: member.diplomaIds.filter(value => value !== checkedId), updatedAt } : member);
      validateDiplomaReferences(members, diplomas);
      return [
        { path: PRIVATE_CLUB_DIPLOMAS_PATH, content: this.#serialize('diplomas', diplomas) },
        { path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) },
      ];
    }, 'Supprimer un diplôme et ses attributions');
  }
  async assignDiplomas(memberIds: string[], diplomaIds: string[], mode: 'add' | 'remove', snapshot: PrivateClubSnapshot): Promise<PrivateClubAssignmentResult> {
    if (!Array.isArray(memberIds) || !memberIds.length || memberIds.length > MAX_RECORDS) invalid('Sélectionnez au moins un adhérent du registre.');
    if (!Array.isArray(diplomaIds) || !diplomaIds.length || diplomaIds.length > 50) invalid('Sélectionnez entre 1 et 50 diplômes.');
    if (mode !== 'add' && mode !== 'remove') invalid('Choisissez une attribution ou un retrait de diplômes.');
    const selectedMembers = new Set(memberIds.map(value => id(value))), selectedDiplomas = new Set(diplomaIds.map(value => id(value)));
    let updatedMembers = 0;
    const result = await this.#save(snapshot, ['members', 'diplomas'], latest => {
      const knownMembers = new Set(latest.members.map(member => member.id)), knownDiplomas = new Set(latest.diplomas.map(diploma => diploma.id));
      if ([...selectedMembers].some(memberId => !knownMembers.has(memberId))) invalid('Un adhérent sélectionné est absent du registre. Rechargez les dossiers.');
      if ([...selectedDiplomas].some(diplomaId => !knownDiplomas.has(diplomaId))) invalid('Un diplôme sélectionné est absent du catalogue. Rechargez les dossiers.');
      const updatedAt = new Date().toISOString();
      const members = latest.members.map(member => {
        if (!selectedMembers.has(member.id)) return member;
        const nextIds = mode === 'add' ? [...new Set([...member.diplomaIds, ...selectedDiplomas])] : member.diplomaIds.filter(diplomaId => !selectedDiplomas.has(diplomaId));
        if (nextIds.length === member.diplomaIds.length && nextIds.every((value, index) => value === member.diplomaIds[index])) return member;
        updatedMembers++;
        return validatePrivateMember({ ...member, diplomaIds: nextIds, updatedAt });
      });
      if (!updatedMembers) return [];
      validateDiplomaReferences(members, latest.diplomas);
      return [{ path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) }];
    }, mode === 'add' ? 'Attribuer des diplômes aux adhérents sélectionnés' : 'Retirer des diplômes aux adhérents sélectionnés');
    return { ...result, changed: updatedMembers > 0, updatedMembers };
  }
  async saveRole(role: PrivateRole, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checked = validatePrivateRole(role);
    return this.#save(snapshot, ['roles'], latest => {
      const next = { ...checked, updatedAt: new Date().toISOString() };
      const roles = roleList(latest.roles.some(item => item.id === next.id) ? latest.roles.map(item => item.id === next.id ? next : item) : [...latest.roles, next]);
      validateRoleReferences(latest.members, roles);
      return [{ path: PRIVATE_CLUB_ROLES_PATH, content: this.#serializeRoles(roles, latest.members) }];
    }, 'Mettre à jour le catalogue des rôles du club');
  }
  /** Roles and every assignment are updated together, without changing access rights. */
  async deleteRole(roleId: string, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checkedId = id(roleId);
    return this.#save(snapshot, ['roles', 'members'], latest => {
      if (!latest.roles.some(item => item.id === checkedId)) invalid('Ce rôle n’est plus présent. Rechargez le catalogue.');
      const roles = latest.roles.filter(item => item.id !== checkedId);
      const updatedAt = new Date().toISOString();
      const members = latest.members.map(member => member.roleIds.includes(checkedId) ? { ...member, roleIds: member.roleIds.filter(value => value !== checkedId), updatedAt } : member);
      validateRoleReferences(members, roles);
      return [
        { path: PRIVATE_CLUB_ROLES_PATH, content: this.#serializeRoles(roles, members) },
        { path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) },
      ];
    }, 'Supprimer un rôle du club et ses attributions');
  }
  async assignRoles(memberIds: string[], roleIds: string[], mode: 'add' | 'remove', snapshot: PrivateClubSnapshot): Promise<PrivateClubAssignmentResult> {
    if (!Array.isArray(memberIds) || !memberIds.length || memberIds.length > MAX_RECORDS) invalid('Sélectionnez au moins un adhérent du registre.');
    if (!Array.isArray(roleIds) || !roleIds.length || roleIds.length > 50) invalid('Sélectionnez entre 1 et 50 rôles.');
    if (mode !== 'add' && mode !== 'remove') invalid('Choisissez une attribution ou un retrait de rôles.');
    const selectedMembers = new Set(memberIds.map(value => id(value))), selectedRoles = new Set(roleIds.map(value => id(value)));
    let updatedMembers = 0;
    const result = await this.#save(snapshot, ['members', 'roles'], latest => {
      const knownMembers = new Set(latest.members.map(member => member.id)), knownRoles = new Set(latest.roles.map(role => role.id));
      if ([...selectedMembers].some(memberId => !knownMembers.has(memberId))) invalid('Un adhérent sélectionné est absent du registre. Rechargez les dossiers.');
      if ([...selectedRoles].some(roleId => !knownRoles.has(roleId))) invalid('Un rôle sélectionné est absent du catalogue. Rechargez les dossiers.');
      const updatedAt = new Date().toISOString();
      const members = latest.members.map(member => {
        if (!selectedMembers.has(member.id)) return member;
        const nextIds = mode === 'add' ? [...new Set([...member.roleIds, ...selectedRoles])] : member.roleIds.filter(roleId => !selectedRoles.has(roleId));
        if (nextIds.length === member.roleIds.length && nextIds.every((value, index) => value === member.roleIds[index])) return member;
        updatedMembers++;
        return validatePrivateMember({ ...member, roleIds: nextIds, updatedAt });
      });
      if (!updatedMembers) return [];
      validateRoleReferences(members, latest.roles);
      return [
        { path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) },
        { path: PRIVATE_CLUB_ROLES_PATH, content: this.#serializeRoles(latest.roles, members) },
      ];
    }, mode === 'add' ? 'Attribuer des rôles du club aux adhérents sélectionnés' : 'Retirer des rôles du club aux adhérents sélectionnés');
    return { ...result, changed: updatedMembers > 0, updatedMembers };
  }
  /** Receive the complete catalogue in its display order. Smaller positions appear first. */
  async reorderRoles(roleIds: string[], snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    if (!Array.isArray(roleIds) || roleIds.length > MAX_ROLES) invalid('Choisissez un ordre valide pour le catalogue des rôles.');
    const orderedIds = roleIds.map(value => id(value));
    if (new Set(orderedIds).size !== orderedIds.length) invalid('Chaque rôle doit apparaître une seule fois dans l’ordre du catalogue.');
    return this.#save(snapshot, ['roles'], latest => {
      const byId = new Map(latest.roles.map(role => [role.id, role]));
      if (orderedIds.length !== byId.size || orderedIds.some(roleId => !byId.has(roleId))) invalid('L’ordre doit contenir tous les rôles du catalogue. Rechargez les dossiers.');
      const updatedAt = new Date().toISOString();
      let changed = false;
      const roles = orderedIds.map((roleId, order) => {
        const role = byId.get(roleId)!;
        if (role.order === order) return role;
        changed = true;
        return { ...role, order, updatedAt };
      });
      return changed ? [{ path: PRIVATE_CLUB_ROLES_PATH, content: this.#serializeRoles(roleList(roles), latest.members) }] : [];
    }, 'Réordonner les rôles de l’équipe du club');
  }
  async importMembers(value: PrivateMemberImport, snapshot: PrivateClubSnapshot): Promise<PrivateClubImportResult> {
    const payload = validatePrivateMemberImport(value);
    let preview: PrivateMemberImportPreview = { added: 0, skipped: 0, newDiplomas: 0, matchedDiplomas: 0 };
    const result = await this.#save(snapshot, ['members', 'diplomas'], latest => {
      const plan = planMemberImport(payload, latest);
      preview = plan.preview;
      if (!preview.added && !preview.newDiplomas) return [];
      const memberIds = new Set(latest.members.map(member => member.id)), diplomaIds = new Set(latest.diplomas.map(diploma => diploma.id));
      const updatedAt = new Date().toISOString();
      const members = plan.members.map(member => memberIds.has(member.id) ? member : { ...member, updatedAt });
      const diplomas = plan.diplomas.map(diploma => diplomaIds.has(diploma.id) ? diploma : { ...diploma, updatedAt });
      return [
        ...(preview.added ? [{ path: PRIVATE_CLUB_MEMBERS_PATH, content: this.#serialize('members', members) }] : []),
        ...(preview.newDiplomas ? [{ path: PRIVATE_CLUB_DIPLOMAS_PATH, content: this.#serialize('diplomas', diplomas) }] : []),
      ];
    }, 'Importer les adhérents et leurs diplômes');
    return { ...result, ...preview, changed: preview.added > 0 || preview.newDiplomas > 0 };
  }
  async saveCalendarEvent(event: PrivateCalendarEvent, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checked = validatePrivateCalendarEvent(event);
    return this.#save(snapshot, ['events'], latest => {
      const next = { ...checked, updatedAt: new Date().toISOString() };
      const calendarEvents = calendarEventList(latest.calendarEvents.some(item => item.id === next.id) ? latest.calendarEvents.map(item => item.id === next.id ? next : item) : [...latest.calendarEvents, next]);
      return [{ path: PRIVATE_CLUB_CALENDAR_PATH, content: this.#serialize('events', calendarEvents) }];
    }, 'Mettre à jour un événement de l’agenda privé');
  }
  async deleteCalendarEvent(eventId: string, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checkedId = text(eventId, 'L’identifiant de l’événement', 120, false);
    if (!/^[a-z0-9][a-z0-9_-]{0,119}$/.test(checkedId)) invalid('L’identifiant de l’événement est invalide.');
    return this.#save(snapshot, ['events', 'participation'], latest => {
      if (!latest.calendarEvents.some(event => event.id === checkedId)) invalid('Cet événement n’est plus présent. Rechargez l’agenda privé.');
      if (latest.participation.registrations.some(registration => registration.eventKey === `private:${checkedId}`)) invalid('Cet événement possède un historique d’inscriptions ou de versements. Fermez ses inscriptions au lieu de supprimer l’événement.');
      const calendarEvents = latest.calendarEvents.filter(event => event.id !== checkedId);
      const settings = latest.participation.settings.find(item => item.eventKey === `private:${checkedId}`);
      return [
        { path: PRIVATE_CLUB_CALENDAR_PATH, content: this.#serialize('events', calendarEvents) },
        ...(settings?.enabled ? [{ path: PRIVATE_CLUB_PARTICIPATION_PATH, content: this.#serializeParticipation(updateParticipationSettings(latest.participation, { ...settings, enabled: false })) }] : []),
      ];
    }, 'Supprimer un événement de l’agenda privé');
  }
  /** Public event existence/visibility is checked again by the member service before accepting registrations. */
  async saveParticipationSettings(settings: ParticipationSettings, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checked = validateParticipationSettings(settings);
    return this.#save(snapshot, ['participation', 'events'], latest => {
      if (checked.enabled && checked.eventKey.startsWith('private:')) {
        const event = latest.calendarEvents.find(item => item.id === checked.eventKey.slice(8));
        if (!event || event.calendarCategory === 'ferie' || !event.date) invalid('Choisissez un événement privé daté, non férié, encore présent dans l’agenda.');
      }
      const participation = updateParticipationSettings(latest.participation, checked);
      return [{ path: PRIVATE_CLUB_PARTICIPATION_PATH, content: this.#serializeParticipation(participation) }];
    }, 'Mettre à jour les inscriptions aux événements');
  }
  async #savePayment(snapshot: PrivateClubSnapshot, operation: (state: ClubParticipationState) => ParticipationMutation): Promise<PrivateClubParticipationResult> {
    let result: ParticipationMutation | undefined;
    const commit = await this.#save(snapshot, ['participation', 'members'], latest => {
      result = operation(latest.participation);
      return result.changed ? [{ path: PRIVATE_CLUB_PARTICIPATION_PATH, content: this.#serializeParticipation(result.state) }] : [];
    }, 'Mettre à jour le suivi des versements');
    if (!result) throw new PrivateClubError('response', 'Le suivi des versements n’a pas pu être vérifié.');
    return { ...commit, changed: result.changed, registrationId: result.registrationId, cycle: result.cycle };
  }
  /** Only authenticated private repository administrators can write the payment register. */
  async addPayment(input: AddPaymentInput, snapshot: PrivateClubSnapshot): Promise<PrivateClubParticipationResult> {
    return this.#savePayment(snapshot, state => addParticipationPayment(state, input));
  }
  async reversePayment(input: ReversePaymentInput, snapshot: PrivateClubSnapshot): Promise<PrivateClubParticipationResult> {
    return this.#savePayment(snapshot, state => reverseParticipationPayment(state, input));
  }
  async saveDocument(document: PrivateDocument, fileBase64: string | null, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checked = validatePrivateDocument(document);
    let content: string | null = null;
    if (fileBase64 !== null) {
      const bytes = decodeBase64(fileBase64, PRIVATE_CLUB_MAX_FILE_BYTES);
      if (bytes.byteLength !== checked.size || validatePrivateFile(bytes, checked.filePath) !== checked.mimeType) invalid('Le fichier et sa fiche ne correspondent pas.');
      content = fileBase64.replace(/[\r\n]/g, '');
    }
    return this.#save(snapshot, ['documents'], latest => {
      if (checked.memberId && !latest.members.some(member => member.id === checked.memberId)) invalid('Choisissez un adhérent du registre privé.');
      const previous = latest.documents.find(item => item.id === checked.id);
      if (content === null && (!previous || previous.filePath !== checked.filePath || previous.mimeType !== checked.mimeType || previous.size !== checked.size)) invalid('Sélectionnez le fichier à joindre à ce document.');
      const next = { ...checked, updatedAt: new Date().toISOString() };
      const documents = previous ? latest.documents.map(item => item.id === next.id ? next : item) : [...latest.documents, next];
      list(documents, validatePrivateDocument);
      return [
        { path: PRIVATE_CLUB_DOCUMENTS_PATH, content: this.#serialize('documents', documents) },
        ...(content === null ? [] : [{ path: checked.filePath, content, encoding: 'base64' as const }]),
      ];
    });
  }
  async archiveDocument(documentId: string, archived: boolean, snapshot: PrivateClubSnapshot): Promise<PrivateClubCommit> {
    const checkedId = id(documentId); bool(archived);
    const document = snapshot.documents.find(item => item.id === checkedId);
    if (!document) invalid('Ce document n’est plus présent. Rechargez les dossiers.');
    return this.saveDocument({ ...document, archived }, null, snapshot);
  }
  async downloadDocument(documentId: string, snapshot: PrivateClubSnapshot): Promise<Blob> {
    const checkedId = id(documentId);
    const expected = snapshot.documents.find(item => item.id === checkedId);
    if (!expected) invalid('Ce document n’est plus présent. Rechargez les dossiers.');
    const state = await this.#state();
    const latest = await this.#snapshot(state);
    const document = latest.documents.find(item => item.id === checkedId);
    if (!document || JSON.stringify(document) !== JSON.stringify(validatePrivateDocument(expected))) throw new PrivateClubError('conflict', 'La fiche de ce document a changé. Rechargez les dossiers avant de le télécharger.');
    this.#expected(snapshot, state, document.filePath);
    const bytes = await this.#blob(state.fileShas[document.filePath], PRIVATE_CLUB_MAX_FILE_BYTES);
    if (bytes.byteLength !== document.size || validatePrivateFile(bytes, document.filePath) !== document.mimeType) throw new PrivateClubError('response', 'Le fichier téléchargé ne correspond pas à sa fiche.');
    return new Blob([new Uint8Array(bytes).buffer], { type: document.mimeType });
  }
}
