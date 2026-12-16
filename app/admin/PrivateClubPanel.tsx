import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Archive, Check, ChevronDown, Copy, Download, FileCheck2, FileText, FolderLock, GraduationCap, KeyRound, LoaderCircle, LockKeyhole, LogOut, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, Upload, Users, X } from 'lucide-react';
import { GitHubPrivateClubClient, PrivateClubError, PRIVATE_CLUB_MAX_FILE_BYTES, PRIVATE_CLUB_MAX_IMPORT_BYTES, PRIVATE_CLUB_REPOSITORY, getMemberCalendarAccess, matchesMemberDiplomas, matchesMemberRoles, previewPrivateMemberImport, validatePrivateDiploma, validatePrivateDocument, validatePrivateMember, validatePrivateMemberImport, validatePrivateRole, type PrivateClubSnapshot, type PrivateDiploma, type PrivateDocument, type PrivateMember, type PrivateMemberImport, type PrivateMemberImportPreview, type PrivateRole } from '../../lib/github-private-club';
import { isMemberCalendarConfigured } from '../../lib/calendar-access';
import { createClubRole, MemberRoleFields, RoleAssignmentDialog, RoleCatalogueDialog, sortClubRoles } from './ClubRolesPanel';
import TeamPublicationStatus from './TeamPublicationStatus';
import './private-club.css';
import { projectPublicTeam, samePublicTeam, publishCurrentClubTeam, type TeamPublicationState } from '../../lib/club-team-publication';
import { GitHubAdminError, type GitHubAdminClient } from '../../lib/github-admin';
import { PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_ROLES_PATH } from '../../lib/github-private-club';
import type { PublicTeam } from '../../lib/public-team.mjs';

type CommitResult = { sha: string; url: string };
type PrivateOperation = (client: GitHubPrivateClubClient) => Promise<CommitResult>;
type PrivateContextValue = {
  connected: boolean;
  connecting: boolean;
  busy: boolean;
  snapshot: PrivateClubSnapshot | null;
  identity: string;
  error: string;
  notice: string;
  revision: number;
  teamPublication: TeamPublicationState;
  bindTeamPublisher: (client: GitHubAdminClient, team: PublicTeam) => void;
  publishTeam: () => Promise<boolean>;
  connect: (token: string) => Promise<void>;
  disconnect: () => void;
  reload: () => Promise<boolean>;
  readSnapshot: () => Promise<PrivateClubSnapshot | null>;
  run: (operation: PrivateOperation, message: string) => Promise<boolean>;
  download: (document: PrivateDocument) => Promise<void>;
  clearMessages: () => void;
};
const PrivateClubContext = createContext<PrivateContextValue | null>(null);
const REPOSITORY_URL = `https://github.com/${PRIVATE_CLUB_REPOSITORY}`;
const TOKEN_HELP = 'https://docs.github.com/fr/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens';
const STATUS: Record<PrivateMember['status'], string> = { active: 'Actif', pending: 'Dossier à compléter', inactive: 'Inactif' };
const ROLE: Record<PrivateMember['role'], string> = { member: 'Adhérent', instructor: 'Encadrant', treasurer: 'Trésorier', admin: 'Administrateur du club' };
const CATEGORIES = ['Adhésion', 'Administratif', 'Formation', 'Licence', 'Autre'];
const MEMBER_ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorText(error: unknown) { return error instanceof Error ? error.message : 'L’opération n’a pas pu être confirmée. Vos saisies sont conservées.'; }
function copy<T>(value: T): T { return JSON.parse(JSON.stringify(value)); }
function memberName(member?: PrivateMember) { return member ? `${member.firstName} ${member.lastName}`.trim() : 'Adhérent non retrouvé'; }
function fileSize(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`; }
function dateText(value: string) { if (!value) return 'Non renseignée'; const parsed = new Date(`${value.slice(0, 10)}T12:00:00Z`); return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }); }
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename; link.rel = 'noopener'; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PrivateClubProvider({ children }: { children: ReactNode }) {
  const client = useRef<GitHubPrivateClubClient | null>(null);
  const pendingClient = useRef<GitHubPrivateClubClient | null>(null);
  const publicClient = useRef<GitHubAdminClient | null>(null);
  const publicTeam = useRef<PublicTeam | null>(null);
  const snapshotRef = useRef<PrivateClubSnapshot | null>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<PrivateClubSnapshot | null>(null);
  const [identity, setIdentity] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const initialPublication: TeamPublicationState = { state: 'idle', message: 'Attribuez un rôle à un adhérent pour le présenter dans l’équipe du club.' };
  const [teamPublication, setTeamPublication] = useState<TeamPublicationState>(initialPublication);

  useEffect(() => () => { generation.current++; pendingClient.current?.destroy(); pendingClient.current = null; client.current?.destroy(); client.current = null; publicClient.current = null; publicTeam.current = null; snapshotRef.current = null; }, []);

  function rememberSnapshot(current: PrivateClubSnapshot) { snapshotRef.current = current; setSnapshot(current); }
  function updateTeamStatus(current: PrivateClubSnapshot) {
    try {
      const target = projectPublicTeam(current);
      if (publicTeam.current && samePublicTeam(target, publicTeam.current)) {
        setTeamPublication(target.members.length ? { state: 'published', message: 'Les noms et les rôles de l’équipe sont enregistrés pour le site.' } : initialPublication);
      } else if (target.members.length || publicTeam.current?.members.length) {
        setTeamPublication({ state: 'pending', message: 'Les rôles des adhérents ont changé. Mettez à jour la présentation publique de l’équipe.' });
      } else setTeamPublication(initialPublication);
    } catch (failure) { setTeamPublication({ state: 'error', message: errorText(failure) }); }
  }
  function bindTeamPublisher(api: GitHubAdminClient, team: PublicTeam) {
    publicClient.current = api; publicTeam.current = copy(team);
    if (snapshotRef.current) updateTeamStatus(snapshotRef.current);
  }
  async function connect(token: string) {
    if (lock.current) throw new Error('Une opération est déjà en cours. Patientez avant de vous reconnecter.');
    lock.current = true; setConnecting(true); setError('');
    const currentGeneration = ++generation.current;
    let next: GitHubPrivateClubClient | null = null;
    try {
      next = new GitHubPrivateClubClient(token);
      pendingClient.current = next;
      const user = await next.connect();
      const current = await next.load();
      if (currentGeneration !== generation.current) throw new Error('La connexion a été fermée.');
      client.current?.destroy(); client.current = next; publicClient.current = null; publicTeam.current = null;
      setIdentity(user.login); rememberSnapshot(current); setRevision(value => value + 1);
      setTeamPublication(initialPublication);
      setNotice('Espace privé connecté. Les dossiers du club sont à jour.');
    } catch (failure) {
      next?.destroy();
      if (currentGeneration === generation.current) setError(errorText(failure));
      throw failure;
    } finally {
      if (pendingClient.current === next) pendingClient.current = null;
      if (currentGeneration === generation.current) { lock.current = false; setConnecting(false); }
    }
  }
  function disconnect() {
    generation.current++; pendingClient.current?.destroy(); pendingClient.current = null; client.current?.destroy(); client.current = null;
    publicClient.current = null; publicTeam.current = null; snapshotRef.current = null;
    lock.current = false; setConnecting(false); setBusy(false); setSnapshot(null); setIdentity(''); setError(''); setNotice(''); setTeamPublication(initialPublication); setRevision(value => value + 1);
  }
  function rejectPrivateSession(failure: unknown) {
    if (!(failure instanceof PrivateClubError || failure instanceof GitHubAdminError) || !['authentication', 'permission', 'privacy', 'not-found'].includes(failure.code)) return false;
    const message = errorText(failure);
    disconnect(); setError(message);
    return true;
  }
  async function readSnapshot() {
    if (lock.current || !client.current) return null;
    const api = client.current; const currentGeneration = generation.current;
    lock.current = true; setBusy(true); setError('');
    try {
      const current = await api.load();
      if (currentGeneration !== generation.current) return null;
      rememberSnapshot(current); updateTeamStatus(current); setNotice('Les dossiers privés ont été actualisés.'); return current;
    } catch (failure) { if (currentGeneration === generation.current && !rejectPrivateSession(failure)) setError(errorText(failure)); return null; }
    finally { if (currentGeneration === generation.current) { lock.current = false; setBusy(false); } }
  }
  async function reload() { return Boolean(await readSnapshot()); }
  async function publishFromSnapshot(api: GitHubPrivateClubClient, currentGeneration: number, current?: PrivateClubSnapshot) {
    const publisher = publicClient.current;
    if (!publisher) {
      if (currentGeneration === generation.current) setTeamPublication({ state: 'error', message: 'Reconnectez-vous à l’administration du site pour publier l’équipe.' });
      return false;
    }
    setTeamPublication({ state: 'publishing', message: 'Mise à jour des noms et des rôles de l’équipe sur le site…' });
    try {
      const result = await publishCurrentClubTeam(api, publisher, current, () => currentGeneration === generation.current && publicClient.current === publisher);
      if (currentGeneration !== generation.current) return false;
      rememberSnapshot(result.snapshot); publicTeam.current = result.team;
      setTeamPublication({ state: 'published', message: result.changed ? 'L’équipe est enregistrée. La mise à jour du site est lancée et peut prendre quelques minutes.' : 'Les noms et les rôles de l’équipe sont enregistrés pour le site.', ...(result.changed ? { url: result.url } : {}) });
      return true;
    } catch (failure) {
      if (currentGeneration === generation.current && !rejectPrivateSession(failure)) setTeamPublication({ state: 'error', message: 'Les fiches sont enregistrées, mais la présentation publique doit être mise à jour. ' + errorText(failure) });
      return false;
    }
  }
  async function publishTeam() {
    if (lock.current || !client.current) return false;
    const api = client.current; const currentGeneration = generation.current;
    lock.current = true; setBusy(true);
    try { return await publishFromSnapshot(api, currentGeneration); }
    finally { if (currentGeneration === generation.current) { lock.current = false; setBusy(false); } }
  }
  async function run(operation: PrivateOperation, message: string) {
    if (lock.current || !client.current) return false;
    const api = client.current; const currentGeneration = generation.current;
    const previousSnapshot = snapshotRef.current;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await operation(api);
      if (currentGeneration !== generation.current) return false;
      setNotice(message);
      let current: PrivateClubSnapshot;
      try {
        current = await api.load();
        if (currentGeneration !== generation.current) return false;
        rememberSnapshot(current);
      } catch (failure) {
        if (currentGeneration === generation.current && !rejectPrivateSession(failure)) {
          setNotice(`${message} Actualisez pour retrouver la dernière version.`);
          setTeamPublication({ state: 'error', message: 'L’enregistrement est confirmé. La présentation de l’équipe reste à vérifier : réessayez sa publication.' });
        }
        return currentGeneration === generation.current;
      }
      try {
        const target = projectPublicTeam(current);
        const sourceChanged = !previousSnapshot || [PRIVATE_CLUB_MEMBERS_PATH, PRIVATE_CLUB_ROLES_PATH].some(path => previousSnapshot.fileShas[path] !== current.fileShas[path]);
        if (sourceChanged) await publishFromSnapshot(api, currentGeneration, current);
        else if (publicTeam.current && samePublicTeam(target, publicTeam.current)) updateTeamStatus(current);
        else if (target.members.length || publicTeam.current?.members.length) await publishFromSnapshot(api, currentGeneration, current);
        else updateTeamStatus(current);
      } catch (failure) { if (currentGeneration === generation.current) setTeamPublication({ state: 'error', message: 'Les fiches sont enregistrées. ' + errorText(failure) }); }
      return currentGeneration === generation.current;
    } catch (failure) { if (currentGeneration === generation.current && !rejectPrivateSession(failure)) setError(errorText(failure)); return false; }
    finally { if (currentGeneration === generation.current) { lock.current = false; setBusy(false); } }
  }
  async function download(document: PrivateDocument) {
    if (lock.current || !client.current || !snapshot) return;
    const api = client.current; const currentGeneration = generation.current;
    lock.current = true; setBusy(true); setError('');
    try {
      const blob = await api.downloadDocument(document.id, snapshot);
      if (currentGeneration === generation.current) downloadBlob(blob, document.filename);
    } catch (failure) { if (currentGeneration === generation.current && !rejectPrivateSession(failure)) setError(errorText(failure)); }
    finally { if (currentGeneration === generation.current) { lock.current = false; setBusy(false); } }
  }
  return <PrivateClubContext.Provider value={{ connected: !!snapshot && !!client.current, connecting, busy, snapshot, identity, error, notice, revision, teamPublication, bindTeamPublisher, publishTeam, connect, disconnect, reload, readSnapshot, run, download, clearMessages: () => { setError(''); setNotice(''); } }}>{children}</PrivateClubContext.Provider>;
}

export function usePrivateClub() {
  const context = useContext(PrivateClubContext);
  if (!context) throw new Error('Le contexte de gestion privée est absent.');
  return context;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="adm-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect); return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);
}
function PrivateDialog({ title, children, footer, close, busy }: { title: string; children: ReactNode; footer: ReactNode; close: () => void; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current; const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal(); return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog className="adm-dialog pvc-dialog" aria-label={title} ref={ref} onCancel={event => { event.preventDefault(); if (!busy) close(); }} onClick={event => { if (event.target === ref.current && !busy) close(); }}>
    <div className="adm-dialog-head"><h2>{title}</h2><button type="button" className="adm-icon-btn" aria-label="Fermer le formulaire" onClick={close} disabled={busy}><X size={20}/></button></div>
    <div className="adm-dialog-body">{children}</div><div className="adm-dialog-footer">{footer}</div>
  </dialog>;
}
function Messages({ localError = '' }: { localError?: string }) {
  const { error, notice } = usePrivateClub();
  return <>{(localError || error) && <p className="pvc-message pvc-error" role="alert">{localError || error}</p>}{notice && !error && !localError && <p className="pvc-message pvc-notice" role="status"><ShieldCheck size={18}/>{notice}</p>}</>;
}
function PrivateAccess() {
  const context = usePrivateClub();
  const [token, setToken] = useState('');
  const [localError, setLocalError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setLocalError('');
    const credential = token.trim(); setToken('');
    try { await context.connect(credential); } catch (failure) { setLocalError(errorText(failure)); }
  }
  return <section className="pvc-access adm-panel" aria-labelledby="pvc-access-title">
    <span className="pvc-access-icon"><FolderLock size={29}/></span>
    <div><p className="adm-eyebrow">ADMINISTRATION PRIVÉE</p><h2 id="pvc-access-title">Les dossiers du club, réservés aux administrateurs</h2><p>Connectez un compte autorisé à administrer les dossiers privés pour consulter les membres, leurs diplômes et leurs documents.</p></div>
    <form onSubmit={submit} className="pvc-connect-form">
      <Field label="Jeton d’accès GitHub" hint="Propriétaire Leshippocampesdurobec : jeton à accès fin, Contents en lecture et écriture sur Hippocampes-prive. Collaborateur invité : jeton classique après acceptation de l’invitation."><input type="password" autoComplete="off" spellCheck={false} required value={token} maxLength={270} placeholder="Jeton personnel GitHub" disabled={context.connecting} onChange={event => setToken(event.target.value)} /></Field>
      {(localError || context.error) && <p className="pvc-message pvc-error" role="alert">{localError || context.error}</p>}
      <button className="adm-btn" type="submit" disabled={context.connecting || !token.trim()}>{context.connecting ? <LoaderCircle className="pvc-spin" size={18}/> : <KeyRound size={18}/>} {context.connecting ? 'Connexion…' : 'Ouvrir l’espace privé'}</button>
    </form>
    <details className="pvc-help"><summary>Comment activer cet accès ?</summary><ol><li>Avec le compte propriétaire Leshippocampesdurobec, créez un jeton à accès fin.</li><li>Choisissez le dépôt privé <strong>Hippocampes-prive</strong> et l’autorisation <strong>Contents : Read and write</strong>. Ajoutez aussi <strong>leshippocampesdurobec.github.io</strong> pour le contenu public.</li><li>Collez ce jeton dans ce formulaire. Il reste uniquement en mémoire dans cet onglet et disparaît à la déconnexion.</li></ol><p><strong>Compte collaborateur invité :</strong> GitHub exige un jeton classique avec le périmètre <code>repo</code> pour un dépôt personnel appartenant à quelqu’un d’autre. Cette permission peut aussi couvrir vos autres dépôts privés. Utilisez une durée courte et révoquez le jeton après usage.</p><div className="pvc-actions"><a href={TOKEN_HELP} target="_blank" rel="noopener noreferrer" className="adm-text-link">Guide GitHub</a><a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className="adm-text-link">Dépôt privé du club</a></div></details>
  </section>;
}
function PrivateToolbar() {
  const context = usePrivateClub();
  if (!context.connected) return null;
  return <div className="pvc-session"><div><LockKeyhole size={17}/><span>Administrateur <strong>{context.identity}</strong></span></div><div className="pvc-actions"><button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => void context.reload()}><RefreshCw size={15}/>Actualiser</button><button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={context.disconnect}><LogOut size={15}/>Déconnecter</button></div></div>;
}
export function PrivateClubGate({ children }: { children?: ReactNode }) {
  const context = usePrivateClub();
  return context.connected && context.snapshot ? <>{children}</> : <PrivateAccess/>;
}
export { PrivateToolbar as PrivateClubToolbar, PrivateDialog as PrivateClubDialog, Messages as PrivateClubMessages };
function EmptyState({ title, children }: { title: string; children: ReactNode }) { return <div className="pvc-empty"><Users size={34}/><h3>{title}</h3><p>{children}</p></div>; }
function newMember(season: string): PrivateMember {
  return {
    id: crypto.randomUUID(), firstName: '', lastName: '', salutation: '', birthDate: '', email: '',
    phone: '', secondaryPhone: '', address: '', postalCode: '', city: '', country: '',
    emergencyContact: '', level: '', diplomaIds: [], roleIds: [], training: [], role: 'member', groups: [], calendarUserId: '', calendarEnabled: false, calendarCordir: false,
    caciExpiry: '', licenseExpiry: '', licenseNumber: '', insurance: '', status: 'pending', season,
    membershipFormReceived: false, notes: '', archived: false, updatedAt: new Date().toISOString(),
  };
}
type MemberDraft = {
  value: PrivateMember; base: PrivateClubSnapshot; original: string;
  groupsText: string; originalGroupsText: string; trainingText: string; originalTrainingText: string; isNew: boolean; newDiplomas: PrivateDiploma[]; newRoles: PrivateRole[];
};
const EMPTY_MEMBERS: PrivateMember[] = [];
function searchText(value: string) { return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').toLocaleLowerCase('fr-FR').trim(); }
function diplomaLabel(diploma: PrivateDiploma) { return diploma.name + (diploma.category ? ' · ' + diploma.category : ''); }
function SelectionCheckbox({ checked, mixed = false, onChange, label, disabled = false }: { checked: boolean; mixed?: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} aria-checked={mixed ? 'mixed' : checked} aria-label={label} disabled={disabled} onChange={onChange}/>;
}

export function MemberCalendarAccessFields({ value, diplomas, onChange, connectionConfigured = isMemberCalendarConfigured() }: { value: PrivateMember; diplomas: PrivateDiploma[]; onChange: (value: PrivateMember) => void; connectionConfigured?: boolean }) {
  const access = getMemberCalendarAccess(value, diplomas);
  const trainers = diplomas.filter(diploma => diploma.grantsTrainingAccess && value.diplomaIds.includes(diploma.id));
  const linkedAccount = MEMBER_ACCOUNT_UUID.test(value.calendarUserId);
  const invalidAccount = Boolean(value.calendarUserId) && !linkedAccount;
  const accountInputId = `pvc-member-account-${value.id}`;
  function status(selected: boolean, eligible: boolean) {
    if (!selected) return { label: 'Non autorisé', className: '' };
    if (value.archived) return { label: 'Suspendu · fiche archivée', className: ' pvc-right-pending' };
    if (!value.calendarEnabled) return { label: 'Préparé · accès membre requis', className: ' pvc-right-pending' };
    if (!connectionConfigured) return { label: 'Préparé · connexion à activer', className: ' pvc-right-pending' };
    if (!linkedAccount) return { label: 'Préparé · compte à associer', className: ' pvc-right-pending' };
    return eligible ? { label: 'Prêt pour le compte associé', className: ' pvc-right-enabled' } : { label: 'Préparé · fiche à vérifier', className: ' pvc-right-pending' };
  }
  const memberStatus = status(value.calendarEnabled, access.members);
  const codirStatus = status(value.calendarCordir, access.cordir);
  const trainingStatus = status(trainers.length > 0, access.training);
  return <section className="adm-section pvc-calendar-access-section">
    <h3>Autorisations du membre</h3>
    <p className="pvc-access-preparation"><LockKeyhole size={17}/><span>{connectionConfigured ? 'Choisissez les accès autorisés, puis enregistrez la fiche. Ils seront utilisables avec le compte membre associé.' : 'La connexion des adhérents par e-mail n’est pas encore activée. Vous pouvez déjà choisir et enregistrer les autorisations ci-dessous.'}</span></p>
    <label className={'pvc-check pvc-check-box pvc-permission-choice' + (value.calendarEnabled ? ' pvc-permission-selected' : '')}><input name="calendarEnabled" type="checkbox" checked={value.calendarEnabled} onChange={event => onChange({ ...value, calendarEnabled: event.target.checked })}/><span>Autoriser l’espace membre, les sorties et les inscriptions</span></label>
    <label className={'pvc-check pvc-check-box pvc-permission-choice' + (value.calendarCordir ? ' pvc-permission-selected' : '')}><input name="calendarCordir" type="checkbox" checked={value.calendarCordir} onChange={event => onChange({ ...value, calendarCordir: event.target.checked })}/><span>Autoriser l’agenda CODIR</span></label>
    <div className="pvc-calendar-rights" aria-label="Droits préparés pour le membre" aria-live="polite">
      <div><strong>Membre du club</strong><span className={'pvc-right-status' + memberStatus.className}>{memberStatus.label}</span><p>Sorties du club, agenda Membres, inscriptions et consultation de son propre suivi.</p></div>
      <div><strong>CODIR</strong><span className={'pvc-right-status' + codirStatus.className}>{codirStatus.label}</span><p>{value.calendarCordir ? 'Choix sélectionné. Ce droit nécessite aussi l’autorisation d’accès à l’espace membre.' : 'Cochez la case CODIR pour préparer cette autorisation.'}</p></div>
      <div><strong>Entraînement</strong><span className={'pvc-right-status' + trainingStatus.className}>{trainingStatus.label}</span><p>{trainers.length ? 'Diplôme' + (trainers.length > 1 ? 's ouvrant' : ' ouvrant') + ' cet accès : ' + trainers.map(diploma => diploma.name).join(', ') + '.' : 'Aucun diplôme ouvrant cet accès n’est attribué à cette fiche.'}</p></div>
    </div>
    {!linkedAccount && <p className="adm-form-note">Les choix peuvent être enregistrés sans compte associé. L’accès restera fermé jusqu’à l’association d’un compte membre et l’activation de la connexion par e-mail.</p>}
    <details className="pvc-member-account-link">
      <summary>Association du compte de connexion{linkedAccount && <span> · identifiant renseigné</span>}{invalidAccount && <span> · identifiant à corriger</span>}</summary>
      <Field label="Identifiant technique du compte — facultatif" hint="Laissez ce champ vide pour préparer les autorisations. Pour associer un compte déjà créé, utilisez son identifiant UUID fourni par le service de connexion. Un pseudonyme GitHub ou une adresse e-mail ne convient pas.">
        <input id={accountInputId} name="calendarUserId" autoComplete="off" spellCheck={false} value={value.calendarUserId} maxLength={80} aria-invalid={invalidAccount || undefined} aria-describedby={invalidAccount ? `${accountInputId}-error` : undefined} placeholder="Laisser vide tant que le compte n’est pas créé" onChange={event => onChange({ ...value, calendarUserId: event.target.value.trim() })}/>
      </Field>
      {invalidAccount && <div className="pvc-account-error"><p id={`${accountInputId}-error`} className="pvc-field-warning" role="alert">Cet identifiant n’est pas valide. Retirez-le pour enregistrer vos choix sans associer de compte.</p><button type="button" className="adm-text-link" onClick={() => onChange({ ...value, calendarUserId: '' })}>Retirer cet identifiant et conserver les choix</button></div>}
      <p className="adm-form-note">Renseigner un identifiant ne crée pas de compte. Retirer l’association ferme l’accès du membre et conserve les autorisations préparées.</p>
    </details>
    <p className="adm-form-note">L’accès Entraînement découle des diplômes cochés. La fonction associative ne donne aucun droit de connexion. Une fiche archivée ne donne accès à aucun espace membre. Ces autorisations ne donnent jamais accès à l’administration.</p>
  </section>;
}

export function FilteredMemberEmails({ members, disabled }: { members: readonly Pick<PrivateMember, 'email'>[]; disabled: boolean }) {
  const emails = useMemo(() => {
    const unique = new Map<string, string>();
    for (const member of members) {
      const email = member.email.trim();
      if (email && !unique.has(email.toLowerCase())) unique.set(email.toLowerCase(), email);
    }
    return [...unique.values()];
  }, [members]);
  const emailText = emails.join('; ');
  const [copying, setCopying] = useState(false);
  const [result, setResult] = useState<{ text: string; status: 'copied' | 'manual' } | null>(null);
  const mounted = useRef(false);
  const manualCopy = useRef<HTMLTextAreaElement>(null);
  const currentResult = result?.text === emailText ? result.status : null;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setResult(null); }, [emailText]);
  useEffect(() => {
    if (currentResult === 'manual') { manualCopy.current?.focus(); manualCopy.current?.select(); }
  }, [currentResult]);

  async function copyEmails() {
    if (disabled || copying || !emails.length) return;
    setCopying(true); setResult(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(emailText);
      if (mounted.current) setResult({ text: emailText, status: 'copied' });
    } catch {
      if (mounted.current) setResult({ text: emailText, status: 'manual' });
    } finally { if (mounted.current) setCopying(false); }
  }

  return <div className="pvc-email-copy">
    <div className="pvc-email-copy-actions">
      <p id="pvc-email-copy-scope"><strong>{emails.length} adresse{emails.length > 1 ? 's' : ''} e-mail</strong><span>Dans les résultats affichés, sans doublons.</span></p>
      <button type="button" className="adm-btn adm-btn-subtle" aria-describedby="pvc-email-copy-scope" disabled={disabled || copying || !emails.length} onClick={() => void copyEmails()}>{copying ? <LoaderCircle className="pvc-spin" size={17}/> : <Copy size={17}/>} {copying ? 'Copie en cours…' : 'Copier les e-mails'}</button>
    </div>
    <p className="pvc-email-copy-status" role="status" aria-live="polite" aria-atomic="true">{currentResult === 'copied' && <><Check size={16}/><span>{emails.length} adresse{emails.length > 1 ? 's' : ''} e-mail copiée{emails.length > 1 ? 's' : ''}. Vous pouvez les coller dans votre messagerie.</span></>}</p>
    {currentResult === 'manual' && <div className="pvc-email-copy-manual">
      <p role="alert">La copie automatique n’a pas abouti. Copiez les adresses sélectionnées ci-dessous.</p>
      <label className="adm-field"><span>Adresses e-mail des résultats affichés</span><textarea ref={manualCopy} readOnly rows={3} value={emailText} spellCheck={false} autoComplete="off" onFocus={event => event.currentTarget.select()}/><small>Sur ordinateur : Ctrl+C ou ⌘C. Sur mobile : maintenez le doigt sur le texte, puis choisissez « Copier ».</small></label>
      <button type="button" className="adm-text-link" onClick={() => setResult(null)}>Fermer la copie manuelle</button>
    </div>}
  </div>;
}

export function PrivateMembersPanel({ season }: { season: string }) {
  const context = usePrivateClub();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [diplomaFilter, setDiplomaFilter] = useState<string[]>([]);
  const [diplomaMode, setDiplomaMode] = useState<'any' | 'all'>('any');
  const [roleFilter, setRoleFilter] = useState<string[]>([]);
  const [roleMode, setRoleMode] = useState<'any' | 'all'>('any');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<MemberDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const [memberDocuments, setMemberDocuments] = useState<string | null>(null);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [roleCatalogueOpen, setRoleCatalogueOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [assignment, setAssignment] = useState<{ memberIds: string[]; base: PrivateClubSnapshot } | null>(null);
  const [roleAssignment, setRoleAssignment] = useState<{ memberIds: string[]; base: PrivateClubSnapshot } | null>(null);
  const [inlineDiploma, setInlineDiploma] = useState<PrivateDiploma | null>(null);
  const [inlineNotice, setInlineNotice] = useState('');
  const [inlineRole, setInlineRole] = useState<PrivateRole | null>(null);
  const [inlineRoleNotice, setInlineRoleNotice] = useState('');
  const dirty = !!editor && (JSON.stringify(editor.value) !== editor.original || editor.groupsText !== editor.originalGroupsText || editor.trainingText !== editor.originalTrainingText || !!(inlineDiploma?.name || inlineDiploma?.category || inlineDiploma?.description || inlineRole?.name || inlineRole?.description));
  useUnsavedGuard(dirty || context.busy);
  useEffect(() => {
    setEditor(null); setLocalError(''); setMemberDocuments(null); setQuery(''); setStatus('all'); setShowArchived(false);
    setDiplomaFilter([]); setDiplomaMode('any'); setSelectedIds(new Set()); setCatalogueOpen(false); setImportOpen(false); setAssignment(null); setInlineDiploma(null); setInlineNotice('');
    setRoleFilter([]); setRoleMode('any'); setRoleCatalogueOpen(false); setRoleAssignment(null); setInlineRole(null); setInlineRoleNotice('');
  }, [context.revision]);
  const members = context.snapshot?.members || EMPTY_MEMBERS;
  const diplomas = useMemo(() => [...(context.snapshot?.diplomas || [])].sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.name.localeCompare(b.name, 'fr', { numeric: true })), [context.snapshot]);
  const roles = useMemo(() => sortClubRoles(context.snapshot?.roles || []), [context.snapshot]);
  useEffect(() => {
    const known = new Set(diplomas.map(diploma => diploma.id));
    setDiplomaFilter(previous => previous.every(id => known.has(id)) ? previous : previous.filter(id => known.has(id)));
  }, [diplomas]);
  useEffect(() => {
    const known = new Set(roles.map(role => role.id));
    setRoleFilter(previous => previous.every(id => known.has(id)) ? previous : previous.filter(id => known.has(id)));
  }, [roles]);
  useEffect(() => { setSelectedIds(new Set()); }, [query, status, showArchived, diplomaFilter, diplomaMode, roleFilter, roleMode]);
  const filtered = useMemo(() => members.filter(member => {
    if (member.archived !== showArchived || (status !== 'all' && member.status !== status) || !matchesMemberDiplomas(member, diplomaFilter, diplomaMode) || !matchesMemberRoles(member, roleFilter, roleMode)) return false;
    const diplomaNames = diplomas.filter(diploma => member.diplomaIds.includes(diploma.id)).map(diplomaLabel).join(' ');
    const roleNames = roles.filter(role => (member.roleIds || []).includes(role.id)).map(role => role.name).join(' ');
    return searchText([member.firstName, member.lastName, member.email, member.phone, member.secondaryPhone, member.licenseNumber, member.city, ...member.groups, diplomaNames, roleNames].join(' ')).includes(searchText(query));
  }).sort((a, b) => (a.lastName + ' ' + a.firstName).localeCompare(b.lastName + ' ' + b.firstName, 'fr')), [members, query, status, showArchived, diplomas, diplomaFilter, diplomaMode, roles, roleFilter, roleMode]);
  const selectedMembers = filtered.filter(member => selectedIds.has(member.id));
  const allSelected = filtered.length > 0 && selectedMembers.length === filtered.length;
  const groupedDiplomas = useMemo(() => {
    const groups = new Map<string, PrivateDiploma[]>();
    for (const diploma of diplomas) { const category = diploma.category || 'Autres diplômes'; groups.set(category, [...(groups.get(category) || []), diploma]); }
    return [...groups.entries()];
  }, [diplomas]);
  const editorDiplomas = useMemo(() => [...diplomas, ...(editor?.newDiplomas || [])].sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.name.localeCompare(b.name, 'fr', { numeric: true })), [diplomas, editor?.newDiplomas]);
  const editorRoles = useMemo(() => sortClubRoles([...roles, ...(editor?.newRoles || [])]), [roles, editor?.newRoles]);
  const editorGroupedDiplomas = useMemo(() => {
    const groups = new Map<string, PrivateDiploma[]>();
    for (const diploma of editorDiplomas) { const category = diploma.category || 'Autres diplômes'; groups.set(category, [...(groups.get(category) || []), diploma]); }
    return [...groups.entries()];
  }, [editorDiplomas]);
  if (!context.connected || !context.snapshot) return <PrivateAccess/>;
  const snapshot = context.snapshot;
  const active = members.filter(member => !member.archived);
  const hasFilters = !!query || status !== 'all' || diplomaFilter.length > 0 || roleFilter.length > 0;
  function open(value?: PrivateMember) {
    const next = copy(value || newMember(season)); next.roleIds ||= []; context.clearMessages(); setLocalError(''); setInlineDiploma(null); setInlineNotice(''); setInlineRole(null); setInlineRoleNotice('');
    setEditor({ value: next, original: JSON.stringify(next), base: snapshot, groupsText: next.groups.join(', '), originalGroupsText: next.groups.join(', '), trainingText: next.training.join('\n'), originalTrainingText: next.training.join('\n'), isNew: !value, newDiplomas: [], newRoles: [] });
  }
  function close() { if (context.busy) return; if (dirty && !window.confirm('Quitter cette fiche sans enregistrer ?')) return; setEditor(null); setLocalError(''); setInlineDiploma(null); setInlineNotice(''); setInlineRole(null); setInlineRoleNotice(''); }
  function set<K extends keyof PrivateMember>(key: K, value: PrivateMember[K]) { if (editor) setEditor({ ...editor, value: { ...editor.value, [key]: value } }); }
  function toggleDiploma(id: string) { if (editor) set('diplomaIds', editor.value.diplomaIds.includes(id) ? editor.value.diplomaIds.filter(value => value !== id) : [...editor.value.diplomaIds, id]); setInlineNotice(''); }
  function toggleRole(id: string) { if (editor) set('roleIds', editor.value.roleIds.includes(id) ? editor.value.roleIds.filter(value => value !== id) : [...editor.value.roleIds, id]); setInlineRoleNotice(''); }
  function toggleSelection(id: string) { setSelectedIds(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function toggleAll() { setSelectedIds(allSelected ? new Set() : new Set(filtered.map(member => member.id))); }
  function beginInlineDiploma() { setInlineDiploma({ id: crypto.randomUUID(), name: '', category: '', description: '', grantsTrainingAccess: false, updatedAt: new Date().toISOString() }); setInlineNotice(''); setLocalError(''); }
  function addInlineDiploma() {
    if (!editor || !inlineDiploma) return;
    setLocalError('');
    try {
      const diploma = validatePrivateDiploma(inlineDiploma);
      const existing = editorDiplomas.find(item => searchText(item.name) === searchText(diploma.name) && searchText(item.category) === searchText(diploma.category));
      if (existing && existing.grantsTrainingAccess !== diploma.grantsTrainingAccess) throw new Error('Ce diplôme existe déjà avec un réglage d’accès différent. Sélectionnez-le dans la liste, ou modifiez ce réglage dans le catalogue.');
      const selectedId = existing?.id || diploma.id;
      setEditor({ ...editor, value: { ...editor.value, diplomaIds: [...new Set([...editor.value.diplomaIds, selectedId])] }, newDiplomas: existing ? editor.newDiplomas : [...editor.newDiplomas, diploma] });
      setInlineDiploma(null);
      setInlineNotice(existing ? 'Ce diplôme existe déjà : il est sélectionné sur la fiche.' : 'Le diplôme sera créé et attribué lors de l’enregistrement de cette fiche.');
    } catch (failure) { setLocalError(errorText(failure)); }
  }
  function beginInlineRole() { setInlineRole(createClubRole(editorRoles)); setInlineRoleNotice(''); setLocalError(''); }
  function addInlineRole() {
    if (!editor || !inlineRole) return;
    setLocalError('');
    try {
      const role = validatePrivateRole(inlineRole);
      const existing = editorRoles.find(item => searchText(item.name) === searchText(role.name));
      const selectedId = existing?.id || role.id;
      setEditor({ ...editor, value: { ...editor.value, roleIds: [...new Set([...editor.value.roleIds, selectedId])] }, newRoles: existing ? editor.newRoles : [...editor.newRoles, role] });
      setInlineRole(null);
      setInlineRoleNotice(existing ? 'Ce rôle existe déjà : il est sélectionné sur la fiche.' : 'Le rôle sera créé et attribué lors de l’enregistrement de cette fiche.');
    } catch (failure) { setLocalError(errorText(failure)); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editor) return; setLocalError('');
    try {
      if (inlineDiploma && (inlineDiploma.name || inlineDiploma.category || inlineDiploma.description)) throw new Error('Ajoutez le nouveau diplôme à la fiche, ou annulez sa création avant d’enregistrer.');
      if (inlineRole && (inlineRole.name || inlineRole.description)) throw new Error('Ajoutez le nouveau rôle à la fiche, ou annulez sa création avant d’enregistrer.');
      if (editor.value.calendarUserId && !MEMBER_ACCOUNT_UUID.test(editor.value.calendarUserId)) {
        const accountField = event.currentTarget.querySelector<HTMLInputElement>('input[name="calendarUserId"]');
        const accountDetails = accountField?.closest('details');
        if (accountDetails) accountDetails.open = true;
        accountField?.focus();
        throw new Error('Dans « Association du compte de connexion », retirez l’identifiant invalide pour enregistrer les autorisations sans compte associé. Un pseudonyme GitHub ou une adresse e-mail ne convient pas à ce champ.');
      }
      const value = validatePrivateMember({ ...editor.value, groups: editor.groupsText.split(',').map(value => value.trim()).filter(Boolean), training: editor.trainingText.split('\n').map(value => value.trim()).filter(Boolean) });
      const newDiplomas = editor.newDiplomas.filter(diploma => value.diplomaIds.includes(diploma.id));
      const newRoles = editor.newRoles.filter(role => value.roleIds.includes(role.id));
      if (await context.run(client => client.saveMember(value, editor.base, newDiplomas, newRoles), 'Fiche adhérent enregistrée dans l’espace privé.')) { setEditor(null); setInlineDiploma(null); setInlineNotice(''); setInlineRole(null); setInlineRoleNotice(''); }
    } catch (failure) { setLocalError(errorText(failure)); }
  }
  async function archive(member: PrivateMember) {
    const action = member.archived ? 'rétablir' : 'archiver';
    const teamChange = (member.roleIds || []).length ? member.archived ? ' Ses rôles seront à nouveau affichés dans l’équipe du club.' : ' Son nom et ses rôles seront retirés de l’équipe publique.' : '';
    if (!window.confirm('Voulez-vous ' + action + ' la fiche de ' + memberName(member) + ' ? ' + (member.archived ? '' : 'Elle restera consultable dans les archives et ses droits à l’espace membre seront désactivés.') + teamChange)) return;
    await context.run(client => client.archiveMember(member.id, !member.archived, snapshot), member.archived ? 'Fiche rétablie dans les adhérents.' : 'Fiche archivée. Elle peut être rétablie à tout moment.');
  }
  function exportMembers() {
    const chosen = selectedMembers.length ? selectedMembers : filtered;
    const headers = ['Prénom', 'Nom', 'Email', 'Téléphone principal', 'Autre téléphone', 'Saison', 'État du dossier', 'Rôles du club', 'Diplômes acquis', 'Préparations', 'Niveau historique', 'Fonction historique', 'Groupes', 'Dossier adhésion reçu', 'Numéro de licence', 'Validité licence', 'Validité CACI'];
    const escape = (value: unknown) => { let cell = String(value ?? ''); if (/^\s*[=+@-]/u.test(cell) || /^[\t\r\n]/u.test(cell)) cell = "'" + cell; return '"' + cell.replace(/"/g, '""') + '"'; };
    const rows = chosen.map(member => [member.firstName, member.lastName, member.email, member.phone, member.secondaryPhone, member.season, STATUS[member.status], roles.filter(role => (member.roleIds || []).includes(role.id)).map(role => role.name).join(' | '), diplomas.filter(diploma => member.diplomaIds.includes(diploma.id)).map(diplomaLabel).join(' | '), member.training.join(' | '), member.level, ROLE[member.role], member.groups.join(', '), member.membershipFormReceived ? 'Oui' : 'Non', member.licenseNumber, member.licenseExpiry, member.caciExpiry]);
    downloadBlob(new Blob(['\ufeff' + [headers, ...rows].map(row => row.map(escape).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), selectedMembers.length ? 'selection-adherents-du-club.csv' : 'adherents-du-club.csv');
  }
  const relatedMember = members.find(member => member.id === memberDocuments);
  const relatedDocuments = snapshot.documents.filter(document => document.memberId === memberDocuments && !document.archived);
  return <section className="pvc-panel" aria-label="Gestion des adhérents">
    <PrivateToolbar/><Messages/>
    <div className="pvc-stats">
      <div><Users size={20}/><strong>{active.length}</strong><span>fiches adhérents</span></div>
      <div><GraduationCap size={20}/><strong>{diplomas.length}</strong><span>diplômes au catalogue</span></div>
      <div><FileCheck2 size={20}/><strong>{active.filter(member => !member.membershipFormReceived).length}</strong><span>dossiers d’adhésion à recevoir</span></div>
    </div>
    <div className="pvc-toolbar">
      <div className="pvc-intro"><h2>Les membres du club</h2><p>Retrouvez les coordonnées, les rôles, les diplômes et les dossiers de chaque adhérent.</p></div>
      <div className="pvc-actions">
        <button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => { context.clearMessages(); setImportOpen(true); }}><Upload size={17}/>Importer</button>
        <button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => { context.clearMessages(); setCatalogueOpen(true); }}><GraduationCap size={18}/>Gérer les diplômes</button>
        <button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => { context.clearMessages(); setRoleCatalogueOpen(true); }}><Users size={18}/>Gérer les rôles</button>
        <button type="button" className="adm-btn" disabled={context.busy} onClick={() => open()}><Plus size={18}/>Ajouter un membre</button>
      </div>
    </div>
    <TeamPublicationStatus/>
    <div className="pvc-member-filters">
      <div className="pvc-filters">
        <label className="adm-search"><Search size={17}/><input aria-label="Rechercher un adhérent" value={query} placeholder="Nom, email, licence, diplôme, rôle…" onChange={event => setQuery(event.target.value)}/></label>
        <label className="pvc-select"><span>Statut</span><select value={status} onChange={event => setStatus(event.target.value)}><option value="all">Tous les statuts</option>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="pvc-check"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)}/>Fiches archivées</label>
      </div>
      <div className="pvc-diploma-controls">
        <details className="pvc-diploma-filter">
          <summary><GraduationCap size={18}/><span>{diplomaFilter.length ? diplomaFilter.length + ' diplôme' + (diplomaFilter.length > 1 ? 's sélectionnés' : ' sélectionné') : 'Filtrer par diplôme'}</span><ChevronDown size={16}/></summary>
          <div className="pvc-diploma-filter-body">
            {diplomas.length ? groupedDiplomas.map(([category, items]) => <fieldset className="pvc-diploma-group" key={category}><legend>{category}</legend>{items.map(diploma => <label className="pvc-check" key={diploma.id}><input type="checkbox" checked={diplomaFilter.includes(diploma.id)} onChange={event => setDiplomaFilter(previous => event.target.checked ? [...previous, diploma.id] : previous.filter(id => id !== diploma.id))}/>{diploma.name}</label>)}</fieldset>) : <p>Aucun diplôme dans le catalogue. Utilisez « Gérer les diplômes » pour en créer.</p>}
          </div>
        </details>
        {diplomaFilter.length > 0 && <><label className="pvc-select"><span>Critère de sélection</span><select aria-label="Correspondance des diplômes" value={diplomaMode} onChange={event => setDiplomaMode(event.target.value as 'any' | 'all')}><option value="any">Au moins un de ces diplômes</option><option value="all">Tous ces diplômes</option></select></label><button type="button" className="adm-text-link" onClick={() => setDiplomaFilter([])}>Effacer les diplômes</button></>}
      </div>
      {diplomaFilter.length > 0 && <div className="pvc-selected-filters" aria-label="Diplômes sélectionnés">{diplomas.filter(diploma => diplomaFilter.includes(diploma.id)).map(diploma => <button type="button" className="pvc-filter-chip" key={diploma.id} onClick={() => setDiplomaFilter(previous => previous.filter(id => id !== diploma.id))} aria-label={'Retirer le filtre ' + diplomaLabel(diploma)}>{diplomaLabel(diploma)}<X size={13}/></button>)}</div>}
      <div className="pvc-diploma-controls pvc-role-controls">
        <details className="pvc-diploma-filter">
          <summary><Users size={18}/><span>{roleFilter.length ? roleFilter.length + ' rôle' + (roleFilter.length > 1 ? 's sélectionnés' : ' sélectionné') : 'Filtrer par rôle'}</span><ChevronDown size={16}/></summary>
          <div className="pvc-diploma-filter-body">
            {roles.length ? <fieldset className="pvc-diploma-group"><legend>Rôles du club</legend>{roles.map(role => <label className="pvc-check" key={role.id}><input type="checkbox" checked={roleFilter.includes(role.id)} onChange={event => setRoleFilter(previous => event.target.checked ? [...previous, role.id] : previous.filter(id => id !== role.id))}/>{role.name}</label>)}</fieldset> : <p>Aucun rôle dans le catalogue. Utilisez « Gérer les rôles » pour en créer.</p>}
          </div>
        </details>
        {roleFilter.length > 0 && <><label className="pvc-select"><span>Critère de sélection</span><select aria-label="Correspondance des rôles" value={roleMode} onChange={event => setRoleMode(event.target.value as 'any' | 'all')}><option value="any">Au moins un de ces rôles</option><option value="all">Tous ces rôles</option></select></label><button type="button" className="adm-text-link" onClick={() => setRoleFilter([])}>Effacer les rôles</button></>}
      </div>
      {roleFilter.length > 0 && <div className="pvc-selected-filters" aria-label="Rôles sélectionnés">{roles.filter(role => roleFilter.includes(role.id)).map(role => <button type="button" className="pvc-filter-chip pvc-role-filter-chip" key={role.id} onClick={() => setRoleFilter(previous => previous.filter(id => id !== role.id))} aria-label={'Retirer le filtre de rôle ' + role.name}>{role.name}<X size={13}/></button>)}</div>}
      <FilteredMemberEmails key={context.revision} members={filtered} disabled={context.busy}/>
    </div>
    <div className="pvc-selection-bar">
      <label className="pvc-check"><SelectionCheckbox checked={allSelected} mixed={selectedMembers.length > 0 && !allSelected} onChange={toggleAll} label="Sélectionner tous les résultats" disabled={!filtered.length || context.busy}/><span>{filtered.length} résultat{filtered.length > 1 ? 's' : ''}</span></label>
      <span className="pvc-selection-count" role="status">{selectedMembers.length ? selectedMembers.length + ' membre' + (selectedMembers.length > 1 ? 's sélectionnés' : ' sélectionné') : 'Cochez les membres à sélectionner'}</span>
      {selectedMembers.length > 0 && <button type="button" className="adm-text-link" onClick={() => setSelectedIds(new Set())}>Tout désélectionner</button>}
      {selectedMembers.length > 0 && <button type="button" className="adm-btn adm-btn-small" disabled={context.busy} onClick={() => { context.clearMessages(); setAssignment({ memberIds: selectedMembers.map(member => member.id), base: snapshot }); }}><GraduationCap size={17}/>Affecter un diplôme</button>}
      {selectedMembers.length > 0 && <button type="button" className="adm-btn adm-btn-small" disabled={context.busy} onClick={() => { context.clearMessages(); setRoleAssignment({ memberIds: selectedMembers.map(member => member.id), base: snapshot }); }}><Users size={17}/>Affecter un rôle</button>}
      <button type="button" className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy || !filtered.length} onClick={exportMembers}><Download size={16}/>{selectedMembers.length ? 'Exporter la sélection' : 'Exporter les résultats'}</button>
    </div>
    {filtered.length ? <div className="pvc-member-list">{filtered.map(member => <article key={member.id} className={'pvc-member-card pvc-selectable-card' + (selectedIds.has(member.id) ? ' pvc-member-selected' : '')}>
      <div className="pvc-row-checkbox"><SelectionCheckbox checked={selectedIds.has(member.id)} onChange={() => toggleSelection(member.id)} label={'Sélectionner ' + memberName(member)} disabled={context.busy}/></div>
      <div className="pvc-avatar" aria-hidden="true">{member.firstName[0]}{member.lastName[0]}</div>
      <div className="pvc-member-main">
        <h3>{memberName(member)}</h3><p>{member.email || 'Email non renseigné'}{member.phone && <><span aria-hidden="true"> · </span>{member.phone}</>}</p>
        <div className="pvc-tags"><span className={'pvc-status pvc-status-' + member.status}>{STATUS[member.status]}</span>{member.archived && <span className="pvc-tag">Archivé</span>}{member.season && <span className="pvc-tag">{member.season}</span>}</div>
        {(member.roleIds || []).length > 0 && <div className="pvc-member-roles" aria-label="Rôles dans le club">{roles.filter(role => member.roleIds.includes(role.id)).map(role => <span className="pvc-role-tag" key={role.id}><Users size={13}/>{role.name}</span>)}</div>}
        <div className="pvc-member-diplomas" aria-label="Diplômes acquis">{member.diplomaIds.length ? diplomas.filter(diploma => member.diplomaIds.includes(diploma.id)).map(diploma => <span className="pvc-diploma-tag" key={diploma.id} title={diploma.category || undefined}><GraduationCap size={13}/>{diploma.name}</span>) : <span className="pvc-unqualified">Diplôme non renseigné</span>}</div>
      </div>
      <div className="pvc-member-summary"><span><FileCheck2 size={15}/>{member.membershipFormReceived ? 'Adhésion reçue' : 'Adhésion à recevoir'}</span><span>Licence : {dateText(member.licenseExpiry)}</span>{member.training.length > 0 && <span>En préparation : {member.training.join(', ')}</span>}</div>
      <div className="pvc-row-actions"><button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => open(member)} aria-label={'Modifier la fiche de ' + memberName(member)}><Pencil size={15}/>Modifier</button><button className="adm-text-link" disabled={context.busy} onClick={() => setMemberDocuments(member.id)}>Documents ({snapshot.documents.filter(document => document.memberId === member.id && !document.archived).length})</button><button className="adm-text-link" disabled={context.busy} onClick={() => void archive(member)}>{member.archived ? 'Rétablir' : 'Archiver'}</button></div>
    </article>)}</div> : <EmptyState title={hasFilters ? 'Aucun adhérent ne correspond' : showArchived ? 'Aucune fiche archivée' : 'Votre liste d’adhérents est prête'}>{hasFilters ? 'Modifiez votre recherche ou vos filtres de diplômes et de rôles.' : showArchived ? 'Les fiches archivées apparaîtront ici et pourront être rétablies.' : 'Importez votre fichier préparé ou ajoutez le premier membre pour commencer.'}</EmptyState>}
    <p className="pvc-privacy-note"><LockKeyhole size={16}/>Ces fiches et leur export sont réservés aux administrateurs du club.</p>
    {editor && <PrivateDialog title={editor.isNew ? 'Ajouter un membre' : 'Fiche de ' + memberName(editor.value)} close={close} busy={context.busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>Dossier privé</span><button type="button" className="adm-btn adm-btn-subtle" onClick={close} disabled={context.busy}>Annuler</button><button className="adm-btn" type="submit" form="pvc-member-form" disabled={context.busy || (!dirty && !editor.isNew)}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <ShieldCheck size={17}/>}Enregistrer</button></>}>
      <form id="pvc-member-form" onSubmit={save} className="adm-editor-content"><Messages localError={localError}/><fieldset disabled={context.busy} className="pvc-fieldset">
        <section className="adm-section"><h3>Identité et contact</h3><div className="adm-grid-two">
          <Field label="Prénom"><input autoComplete="off" value={editor.value.firstName} required maxLength={80} onChange={event => set('firstName', event.target.value)}/></Field>
          <Field label="Nom"><input autoComplete="off" value={editor.value.lastName} required maxLength={80} onChange={event => set('lastName', event.target.value)}/></Field>
          <Field label="Civilité — facultatif"><input autoComplete="off" value={editor.value.salutation} maxLength={40} onChange={event => set('salutation', event.target.value)}/></Field>
          <Field label="Date de naissance — facultatif"><input type="date" value={editor.value.birthDate} onChange={event => set('birthDate', event.target.value)}/></Field>
          <Field label="Adresse email"><input type="email" autoComplete="off" value={editor.value.email} maxLength={254} onChange={event => set('email', event.target.value)}/></Field>
          <Field label="Téléphone principal"><input type="tel" autoComplete="off" value={editor.value.phone} maxLength={50} onChange={event => set('phone', event.target.value)}/></Field>
          <Field label="Autre téléphone"><input type="tel" autoComplete="off" value={editor.value.secondaryPhone} maxLength={50} onChange={event => set('secondaryPhone', event.target.value)}/></Field>
        </div><Field label="Adresse"><textarea autoComplete="off" value={editor.value.address} rows={2} maxLength={500} onChange={event => set('address', event.target.value)}/></Field><div className="adm-grid-two">
          <Field label="Code postal"><input autoComplete="off" value={editor.value.postalCode} maxLength={20} onChange={event => set('postalCode', event.target.value)}/></Field>
          <Field label="Ville"><input autoComplete="off" value={editor.value.city} maxLength={120} onChange={event => set('city', event.target.value)}/></Field>
          <Field label="Pays"><input autoComplete="off" value={editor.value.country} maxLength={80} onChange={event => set('country', event.target.value)}/></Field>
        </div><Field label="Personne à prévenir" hint="Nom, lien de parenté et numéro de téléphone."><input autoComplete="off" value={editor.value.emergencyContact} maxLength={250} onChange={event => set('emergencyContact', event.target.value)}/></Field></section>
        <MemberRoleFields roles={editorRoles} selectedIds={editor.value.roleIds} newRoleIds={editor.newRoles.map(role => role.id)} inlineRole={inlineRole} inlineNotice={inlineRoleNotice} archived={editor.value.archived} onToggle={toggleRole} onStart={beginInlineRole} onDraftChange={setInlineRole} onAdd={addInlineRole} onCancel={() => setInlineRole(null)}/>
        <section className="adm-section"><div className="pvc-section-title"><h3>Diplômes acquis</h3><span>{editor.value.diplomaIds.length} sélectionné{editor.value.diplomaIds.length > 1 ? 's' : ''}</span></div><p className="adm-form-note">Cochez les diplômes déjà obtenus. Un membre peut en avoir plusieurs, ou aucun pour le moment.</p>
          {editorDiplomas.length ? <div className="pvc-diploma-picker">{editorGroupedDiplomas.map(([category, items]) => <fieldset className="pvc-diploma-group" key={category}><legend>{category}</legend><div className="pvc-diploma-options">{items.map(diploma => <label className={'pvc-diploma-option' + (editor.value.diplomaIds.includes(diploma.id) ? ' pvc-diploma-option-selected' : '')} key={diploma.id}><input type="checkbox" checked={editor.value.diplomaIds.includes(diploma.id)} onChange={() => toggleDiploma(diploma.id)}/><span>{diploma.name}{editor.newDiplomas.some(item => item.id === diploma.id) && <small>Nouveau · créé à l’enregistrement de la fiche</small>}{diploma.grantsTrainingAccess && <small className="pvc-training-diploma">Ouvre l’agenda Entraînement</small>}{diploma.description && <small>{diploma.description}</small>}</span></label>)}</div></fieldset>)}</div> : <p className="pvc-inline-empty">Aucun diplôme n’a encore été créé. Vous pouvez en créer un ci-dessous et l’affecter à cette fiche.</p>}
          {inlineNotice && <p className="pvc-inline-notice" role="status"><Check size={16}/>{inlineNotice}</p>}
          {!inlineDiploma ? <button type="button" className="adm-btn adm-btn-subtle pvc-create-inline-button" onClick={beginInlineDiploma}><Plus size={17}/>Créer et affecter un diplôme</button> : <div className="pvc-inline-diploma-editor"><h4>Nouveau diplôme à affecter</h4><div className="adm-grid-two"><Field label="Nom du nouveau diplôme"><input autoComplete="off" value={inlineDiploma.name} maxLength={120} onChange={event => setInlineDiploma({ ...inlineDiploma, name: event.target.value })}/></Field><Field label="Catégorie du nouveau diplôme — facultatif"><input autoComplete="off" value={inlineDiploma.category} maxLength={80} onChange={event => setInlineDiploma({ ...inlineDiploma, category: event.target.value })}/></Field></div><Field label="Description du nouveau diplôme — facultatif"><textarea rows={2} value={inlineDiploma.description} maxLength={1000} onChange={event => setInlineDiploma({ ...inlineDiploma, description: event.target.value })}/></Field><label className="pvc-check pvc-check-box"><input type="checkbox" checked={inlineDiploma.grantsTrainingAccess} onChange={event => setInlineDiploma({ ...inlineDiploma, grantsTrainingAccess: event.target.checked })}/><span>Permet l’accès à l’agenda Entraînement</span></label><p className="adm-form-note">Ce droit s’applique aux titulaires dont le compte membre est associé et activé.</p><div className="pvc-actions"><button type="button" className="adm-btn adm-btn-subtle" onClick={() => setInlineDiploma(null)}>Annuler la création</button><button type="button" className="adm-btn" disabled={!inlineDiploma.name.trim()} onClick={addInlineDiploma}><Check size={16}/>Ajouter à cette fiche</button></div></div>}
          {editor.value.level && <Field label="Niveau historique" hint="Cette ancienne indication est conservée. Les sélections par diplôme utilisent les cases ci-dessus."><input value={editor.value.level} maxLength={80} onChange={event => set('level', event.target.value)}/></Field>}
          <Field label="Préparations en cours" hint="Une préparation par ligne. Elles ne sont pas comptées comme des diplômes acquis."><textarea value={editor.trainingText} rows={3} maxLength={2500} placeholder="Préparation d’un niveau ou d’une qualification" onChange={event => setEditor({ ...editor, trainingText: event.target.value })}/></Field>
        </section>
        <section className="adm-section"><h3>Adhésion et pratique</h3><div className="adm-grid-two">
          <Field label="Saison"><input value={editor.value.season} maxLength={40} onChange={event => set('season', event.target.value)}/></Field>
          <Field label="État du dossier"><select value={editor.value.status} onChange={event => set('status', event.target.value as PrivateMember['status'])}>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        </div><Field label="Groupes" hint="Séparez les groupes par une virgule."><input value={editor.groupsText} maxLength={1000} placeholder="Apnée, Plongée, Prépa N1" onChange={event => setEditor({ ...editor, groupsText: event.target.value })}/></Field><label className="pvc-check pvc-check-box"><input type="checkbox" checked={editor.value.membershipFormReceived} onChange={event => set('membershipFormReceived', event.target.checked)}/><span>Dossier d’adhésion reçu</span></label></section>
        <MemberCalendarAccessFields value={editor.value} diplomas={editorDiplomas} onChange={value => setEditor({ ...editor, value })}/>
        <section className="adm-section"><h3>Licence et certificat</h3><Field label="Numéro de licence"><input value={editor.value.licenseNumber} maxLength={80} onChange={event => set('licenseNumber', event.target.value)}/></Field><Field label="Assurance"><input value={editor.value.insurance} maxLength={200} onChange={event => set('insurance', event.target.value)}/></Field><div className="adm-grid-two"><Field label="Licence valable jusqu’au"><input type="date" value={editor.value.licenseExpiry} onChange={event => set('licenseExpiry', event.target.value)}/></Field><Field label="CACI valable jusqu’au"><input type="date" value={editor.value.caciExpiry} onChange={event => set('caciExpiry', event.target.value)}/></Field></div><p className="adm-form-note">Renseignez une date de validité vérifiée. Les mentions importées qui ne permettent pas de la déterminer sont conservées dans les notes.</p></section>
        <section className="adm-section"><Field label="Notes administratives" hint="Informations utiles à la gestion du dossier, sans détail médical."><textarea value={editor.value.notes} maxLength={4000} rows={4} onChange={event => set('notes', event.target.value)}/></Field></section>
      </fieldset>{(context.error || localError) && <button className="adm-text-link" type="button" disabled={context.busy} onClick={async () => { if (!window.confirm('Actualiser les dossiers et fermer cette fiche ? Les modifications non enregistrées seront abandonnées.')) return; if (await context.reload()) { setEditor(null); setLocalError(''); } }}>Actualiser les dossiers et reprendre la saisie</button>}</form>
    </PrivateDialog>}
    {relatedMember && <PrivateDialog title={'Documents de ' + memberName(relatedMember)} close={() => setMemberDocuments(null)} busy={context.busy} footer={<button className="adm-btn adm-btn-subtle" onClick={() => setMemberDocuments(null)} disabled={context.busy}>Fermer</button>}><Messages/>{relatedDocuments.length ? <div className="pvc-related-docs">{relatedDocuments.map(document => <div key={document.id}><FileText size={22}/><span><strong>{document.title}</strong><small>{document.category} · {fileSize(document.size)}</small></span><button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => void context.download(document)}><Download size={16}/>Télécharger</button></div>)}</div> : <p className="adm-muted">Aucun document n’est encore rattaché à cette fiche. Pour en ajouter, ouvrez la rubrique Documents, puis choisissez cet adhérent lors de l’import.</p>}</PrivateDialog>}
    {catalogueOpen && <DiplomaCatalogueDialog close={() => setCatalogueOpen(false)}/>}
    {roleCatalogueOpen && <RoleCatalogueDialog close={() => setRoleCatalogueOpen(false)}/>}
    {importOpen && <MemberImportDialog close={() => setImportOpen(false)}/>}
    {assignment && <DiplomaAssignmentDialog memberIds={assignment.memberIds} base={assignment.base} close={() => setAssignment(null)} openCatalogue={() => { setAssignment(null); setCatalogueOpen(true); }}/>}
    {roleAssignment && <RoleAssignmentDialog memberIds={roleAssignment.memberIds} base={roleAssignment.base} close={() => setRoleAssignment(null)} openCatalogue={() => { setRoleAssignment(null); setRoleCatalogueOpen(true); }}/>}
  </section>;
}

type DiplomaDraft = { value: PrivateDiploma; original: string; base: PrivateClubSnapshot; isNew: boolean };
function DiplomaCatalogueDialog({ close }: { close: () => void }) {
  const context = usePrivateClub();
  const [draft, setDraft] = useState<DiplomaDraft | null>(null);
  const [deletion, setDeletion] = useState<{ value: PrivateDiploma; base: PrivateClubSnapshot; memberCount: number; trainingLossCount: number } | null>(null);
  const [localError, setLocalError] = useState('');
  const dirty = !!draft && JSON.stringify(draft.value) !== draft.original;
  useUnsavedGuard(dirty || context.busy);
  if (!context.connected || !context.snapshot) return null;
  const snapshot = context.snapshot;
  const diplomas = [...snapshot.diplomas].sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const categories = [...new Set(diplomas.map(diploma => diploma.category).filter(Boolean))];
  const originalDiploma = draft?.base.diplomas.find(diploma => diploma.id === draft.value.id);
  const accessFlagChanged = !!draft && !!originalDiploma && originalDiploma.grantsTrainingAccess !== draft.value.grantsTrainingAccess;
  const diplomaMemberCount = draft ? draft.base.members.filter(member => member.diplomaIds.includes(draft.value.id)).length : 0;
  const calendarAccessChanges = draft && accessFlagChanged ? draft.base.members.filter(member => getMemberCalendarAccess(member, draft.base.diplomas).training !== getMemberCalendarAccess(member, draft.base.diplomas.map(diploma => diploma.id === draft.value.id ? { ...diploma, grantsTrainingAccess: draft.value.grantsTrainingAccess } : diploma)).training).length : 0;
  function mayLeaveDraft() { return !dirty || window.confirm('Abandonner les modifications de ce diplôme ?'); }
  function onClose() { if (context.busy || !mayLeaveDraft()) return; close(); }
  function edit(value?: PrivateDiploma) {
    if (!mayLeaveDraft()) return;
    const next = copy(value || { id: crypto.randomUUID(), name: '', category: '', description: '', grantsTrainingAccess: false, updatedAt: new Date().toISOString() });
    setDraft({ value: next, original: JSON.stringify(next), base: snapshot, isNew: !value }); setDeletion(null); setLocalError(''); context.clearMessages();
  }
  function set<K extends keyof PrivateDiploma>(key: K, value: PrivateDiploma[K]) { if (draft) setDraft({ ...draft, value: { ...draft.value, [key]: value } }); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!draft) return; setLocalError('');
    if (accessFlagChanged && diplomaMemberCount > 0 && !window.confirm('Enregistrer ce réglage pour les ' + diplomaMemberCount + ' membres titulaires de ce diplôme ? Le droit Entraînement changera pour ' + calendarAccessChanges + ' compte(s) associé(s), selon les réglages actuels.')) return;
    try { const diploma = validatePrivateDiploma(draft.value); if (await context.run(client => client.saveDiploma(diploma, draft.base), draft.isNew ? 'Diplôme ajouté au catalogue.' : 'Diplôme modifié sur toutes les fiches concernées.')) setDraft(null); }
    catch (failure) { setLocalError(errorText(failure)); }
  }
  function requestDeletion(value: PrivateDiploma) {
    if (!mayLeaveDraft()) return;
    setDraft(null); setLocalError(''); context.clearMessages();
    const remaining = snapshot.diplomas.filter(diploma => diploma.id !== value.id);
    const trainingLossCount = snapshot.members.filter(member => getMemberCalendarAccess(member, snapshot.diplomas).training && !getMemberCalendarAccess({ ...member, diplomaIds: member.diplomaIds.filter(id => id !== value.id) }, remaining).training).length;
    setDeletion({ value, base: snapshot, memberCount: snapshot.members.filter(member => member.diplomaIds.includes(value.id)).length, trainingLossCount });
  }
  async function remove() {
    if (!deletion) return;
    if (await context.run(client => client.deleteDiploma(deletion.value.id, deletion.base), 'Diplôme retiré du catalogue et des fiches associées.')) setDeletion(null);
  }
  return <PrivateDialog title="Catalogue des diplômes" close={onClose} busy={context.busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>Administration privée</span><button type="button" className="adm-btn adm-btn-subtle" onClick={onClose} disabled={context.busy}>Fermer</button>{draft && <button type="submit" form="pvc-diploma-form" className="adm-btn" disabled={context.busy || (!dirty && !draft.isNew)}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Check size={17}/>}Enregistrer le diplôme</button>}</>}>
    <Messages localError={localError}/>
    <div className="pvc-catalogue-intro"><p>Les diplômes sont communs à toutes les fiches. Modifier un intitulé met à jour son affichage pour tous les membres concernés.</p><button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => edit()}><Plus size={17}/>Créer un diplôme</button></div>
    {deletion && <section className="pvc-delete-confirm" role="alert" aria-label="Confirmer la suppression du diplôme"><h3>Supprimer « {deletion.value.name} » ?</h3><p>{deletion.memberCount ? 'Ce diplôme sera retiré de ' + deletion.memberCount + ' fiche' + (deletion.memberCount > 1 ? 's' : '') + ', y compris les fiches archivées. Les membres et leurs autres diplômes seront conservés.' : 'Ce diplôme n’est attribué à aucun membre.'}</p>{deletion.trainingLossCount > 0 && <p>Le droit Entraînement sera aussi retiré de {deletion.trainingLossCount} compte{deletion.trainingLossCount > 1 ? 's associés' : ' associé'} qui ne {deletion.trainingLossCount > 1 ? 'possèdent' : 'possède'} pas d’autre diplôme ouvrant cet accès.</p>}<div className="pvc-actions"><button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => setDeletion(null)}>Annuler</button><button type="button" className="adm-btn pvc-danger-button" disabled={context.busy} onClick={() => void remove()}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Trash2 size={17}/>}Supprimer le diplôme</button></div></section>}
    {draft && <form id="pvc-diploma-form" className="pvc-diploma-editor adm-editor-content" onSubmit={save}><h3>{draft.isNew ? 'Nouveau diplôme' : 'Modifier le diplôme'}</h3><fieldset disabled={context.busy} className="pvc-fieldset"><div className="adm-grid-two"><Field label="Nom du diplôme"><input required autoComplete="off" value={draft.value.name} maxLength={120} onChange={event => set('name', event.target.value)}/></Field><Field label="Catégorie — facultatif"><input autoComplete="off" list="pvc-diploma-categories" value={draft.value.category} maxLength={80} onChange={event => set('category', event.target.value)}/><datalist id="pvc-diploma-categories">{categories.map(category => <option value={category} key={category}/>)}</datalist></Field></div><Field label="Description — facultatif"><textarea rows={2} value={draft.value.description} maxLength={1000} onChange={event => set('description', event.target.value)}/></Field><label className="pvc-check pvc-check-box"><input type="checkbox" checked={draft.value.grantsTrainingAccess} onChange={event => set('grantsTrainingAccess', event.target.checked)}/><span>Permet l’accès à l’agenda Entraînement</span></label><p className="adm-form-note">L’attribution de ce diplôme ouvre cet agenda au compte membre associé et activé. Aucun compte n’est créé par ce réglage.</p>{accessFlagChanged && <p className="pvc-calendar-impact" role="status">{diplomaMemberCount} membre{diplomaMemberCount > 1 ? 's possèdent' : ' possède'} ce diplôme. Ce changement {draft.value.grantsTrainingAccess ? 'ajoute' : 'retire'} le droit Entraînement de {calendarAccessChanges} compte{calendarAccessChanges > 1 ? 's associés' : ' associé'} selon les réglages actuels.</p>}<button type="button" className="adm-text-link" onClick={() => { if (mayLeaveDraft()) setDraft(null); }}>Fermer la modification</button></fieldset></form>}
    {diplomas.length ? <div className="pvc-catalogue-list">{diplomas.map(diploma => {
      const count = snapshot.members.filter(member => member.diplomaIds.includes(diploma.id)).length;
      return <article className="pvc-catalogue-row" key={diploma.id}><GraduationCap size={21}/><div><h3>{diploma.name}</h3><p>{diploma.category || 'Sans catégorie'}<span aria-hidden="true"> · </span>{count} membre{count > 1 ? 's' : ''}</p>{diploma.grantsTrainingAccess && <span className="pvc-diploma-access-badge"><LockKeyhole size={12}/>Accès Entraînement</span>}{diploma.description && <small>{diploma.description}</small>}</div><div className="pvc-actions"><button type="button" className="adm-icon-btn" disabled={context.busy} onClick={() => edit(diploma)} aria-label={'Modifier le diplôme ' + diplomaLabel(diploma)}><Pencil size={17}/></button><button type="button" className="adm-icon-btn pvc-delete-icon" disabled={context.busy} onClick={() => requestDeletion(diploma)} aria-label={'Supprimer le diplôme ' + diplomaLabel(diploma)}><Trash2 size={17}/></button></div></article>;
    })}</div> : <div className="pvc-inline-empty">Créez le premier diplôme. Il pourra ensuite être attribué à un ou plusieurs membres.</div>}
    {(context.error || localError) && <button type="button" className="adm-text-link pvc-reload-link" disabled={context.busy} onClick={async () => { if (!mayLeaveDraft()) return; if (await context.reload()) { setDraft(null); setDeletion(null); setLocalError(''); } }}>Actualiser le catalogue et reprendre</button>}
  </PrivateDialog>;
}

function DiplomaAssignmentDialog({ memberIds, base, close, openCatalogue }: { memberIds: string[]; base: PrivateClubSnapshot; close: () => void; openCatalogue: () => void }) {
  const context = usePrivateClub();
  const [selectedDiplomas, setSelectedDiplomas] = useState<string[]>([]);
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  useUnsavedGuard(selectedDiplomas.length > 0 || context.busy);
  if (!context.connected || !context.snapshot) return null;
  const members = base.members.filter(member => memberIds.includes(member.id));
  const diplomas = [...base.diplomas].sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const changedCount = members.filter(member => selectedDiplomas.some(id => mode === 'add' ? !member.diplomaIds.includes(id) : member.diplomaIds.includes(id))).length;
  async function save() {
    if (!selectedDiplomas.length || !changedCount || context.busy) return;
    const message = (mode === 'add' ? 'Diplômes affectés à ' : 'Diplômes retirés de ') + changedCount + ' fiche' + (changedCount > 1 ? 's.' : '.');
    if (await context.run(client => client.assignDiplomas(memberIds, selectedDiplomas, mode, base), message)) close();
  }
  return <PrivateDialog title="Diplômes de la sélection" close={close} busy={context.busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>{members.length} membre{members.length > 1 ? 's sélectionnés' : ' sélectionné'}</span><button type="button" className="adm-btn adm-btn-subtle" onClick={close} disabled={context.busy}>Annuler</button><button type="button" className={'adm-btn' + (mode === 'remove' ? ' pvc-danger-button' : '')} disabled={context.busy || !changedCount || !selectedDiplomas.length} onClick={() => void save()}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <GraduationCap size={17}/>} {mode === 'add' ? 'Confirmer l’affectation' : 'Confirmer le retrait'}</button></>}>
    <Messages/>
    <div className="pvc-assignment-summary"><strong>{members.length} membre{members.length > 1 ? 's sélectionnés' : ' sélectionné'}</strong><p>{members.slice(0, 5).map(memberName).join(', ')}{members.length > 5 ? ' et ' + (members.length - 5) + ' autre' + (members.length > 6 ? 's' : '') : ''}.</p></div>
    <fieldset className="pvc-fieldset" disabled={context.busy}>
      <Field label="Action sur les diplômes"><select value={mode} onChange={event => setMode(event.target.value as 'add' | 'remove')}><option value="add">Ajouter les diplômes cochés</option><option value="remove">Retirer les diplômes cochés</option></select></Field>
      {diplomas.length ? <><div className="pvc-diploma-options pvc-bulk-diplomas">{diplomas.map(diploma => <label className={'pvc-diploma-option' + (selectedDiplomas.includes(diploma.id) ? ' pvc-diploma-option-selected' : '')} key={diploma.id}><input type="checkbox" checked={selectedDiplomas.includes(diploma.id)} onChange={event => setSelectedDiplomas(previous => event.target.checked ? [...previous, diploma.id] : previous.filter(id => id !== diploma.id))}/><span>{diploma.name}{diploma.category && <small>{diploma.category}</small>}{diploma.grantsTrainingAccess && <small className="pvc-training-diploma">Ouvre l’agenda Entraînement</small>}</span></label>)}</div><p className="adm-form-note">Les autres diplômes de chaque membre seront conservés.</p></> : <div className="pvc-inline-empty"><p>Le catalogue est vide. Créez un diplôme pour pouvoir l’affecter à cette sélection.</p><button type="button" className="adm-btn adm-btn-subtle" onClick={openCatalogue}><Plus size={17}/>Créer un diplôme</button></div>}
    </fieldset>
    {selectedDiplomas.length > 0 && <div className={'pvc-assignment-impact' + (mode === 'remove' ? ' pvc-assignment-removal' : '')} role="status"><strong>{changedCount} fiche{changedCount > 1 ? 's seront modifiées' : ' sera modifiée'}</strong><p>{selectedDiplomas.length} diplôme{selectedDiplomas.length > 1 ? 's' : ''} {mode === 'add' ? 'à affecter' : 'à retirer'}.{members.length > changedCount && ' ' + (members.length - changedCount) + ' fiche' + (members.length - changedCount > 1 ? 's ne nécessitent' : ' ne nécessite') + ' aucune modification.'}</p></div>}
    {context.error && <button type="button" className="adm-text-link pvc-reload-link" disabled={context.busy} onClick={async () => { if (await context.reload()) close(); }}>Actualiser les dossiers et reprendre la sélection</button>}
  </PrivateDialog>;
}

type MemberImportDraft = { filename: string; payload: PrivateMemberImport; preview: PrivateMemberImportPreview; base: PrivateClubSnapshot };
function MemberImportDialog({ close }: { close: () => void }) {
  const context = usePrivateClub();
  const [draft, setDraft] = useState<MemberImportDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  const busy = context.busy || preparing;
  useUnsavedGuard(!!draft || busy);
  if (!context.connected || !context.snapshot) return null;
  async function choose(file?: File) {
    if (!file || !context.snapshot || busy) return;
    const currentGeneration = ++generation.current;
    const base = context.snapshot;
    setDraft(null); setLocalError(''); context.clearMessages();
    if (!/\.json$/i.test(file.name) || !file.size || file.size > PRIVATE_CLUB_MAX_IMPORT_BYTES) { setLocalError('Choisissez un fichier d’import du club au format JSON, de 2 Mo maximum.'); return; }
    setPreparing(true);
    try {
      const raw = await file.text();
      if (currentGeneration !== generation.current) return;
      let value: unknown;
      try { value = JSON.parse(raw); } catch { throw new Error('Le fichier ne contient pas un document JSON valide.'); }
      const payload = validatePrivateMemberImport(value);
      const preview = previewPrivateMemberImport(payload, base);
      setDraft({ filename: file.name, payload, preview, base });
    } catch (failure) { if (currentGeneration === generation.current) setLocalError(errorText(failure)); }
    finally { if (currentGeneration === generation.current) setPreparing(false); }
  }
  async function save() {
    if (!draft || busy) return;
    if (await context.run(client => client.importMembers(draft.payload, draft.base), 'Import terminé. Les nouveaux membres et leurs diplômes sont enregistrés dans l’espace privé.')) close();
  }
  const nothingToAdd = !draft || (!draft.preview.added && !draft.preview.newDiplomas);
  return <PrivateDialog title="Importer des membres" close={close} busy={busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>Import privé</span><button type="button" className="adm-btn adm-btn-subtle" disabled={busy} onClick={close}>Annuler</button><button type="button" className="adm-btn" disabled={busy || nothingToAdd} onClick={() => void save()}>{busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Upload size={17}/>}Importer{draft?.preview.added ? ' ' + draft.preview.added + ' membre' + (draft.preview.added > 1 ? 's' : '') : ''}</button></>}>
    <Messages localError={localError}/><p className="pvc-import-intro">Choisissez le fichier d’import préparé pour le club. Vous pourrez contrôler les ajouts avant de les enregistrer. Les fiches déjà présentes seront conservées.</p>
    <Field label="Fichier d’import des membres" hint="Format JSON du club, 2 Mo maximum. Les données restent dans cette session jusqu’à votre validation."><input type="file" accept=".json,application/json" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void choose(file); }}/></Field>
    {preparing && <p className="pvc-message" role="status"><LoaderCircle className="pvc-spin" size={18}/>Vérification du fichier…</p>}
    {draft && <div className="pvc-import-preview">
      <div className="pvc-file-selected"><FileCheck2 size={23}/><span><strong>{draft.filename}</strong><small>{draft.payload.members.length} fiche{draft.payload.members.length > 1 ? 's' : ''} dans le fichier</small></span></div>
      <div className="pvc-import-counts"><div><strong>{draft.preview.added}</strong><span>membres à ajouter</span></div><div><strong>{draft.preview.skipped}</strong><span>fiches déjà présentes, conservées</span></div><div><strong>{draft.preview.newDiplomas}</strong><span>nouveaux diplômes</span></div></div>
      {draft.preview.matchedDiplomas > 0 && <p className="adm-form-note">{draft.preview.matchedDiplomas} diplôme{draft.preview.matchedDiplomas > 1 ? 's correspondent' : ' correspond'} au catalogue existant et {draft.preview.matchedDiplomas > 1 ? 'seront réutilisés' : 'sera réutilisé'}.</p>}
      {draft.payload.members.some(member => !member.diplomaIds.length) && <p className="adm-form-note">{draft.payload.members.filter(member => !member.diplomaIds.length).length} membre{draft.payload.members.filter(member => !member.diplomaIds.length).length > 1 ? 's ont' : ' a'} un diplôme non renseigné. Aucun diplôme ne sera ajouté à leur fiche sans saisie de l’administrateur.</p>}
      <h3>Aperçu du fichier</h3><div className="pvc-import-table-wrap"><table className="pvc-import-table"><thead><tr><th>Membre</th><th>Licence</th><th>Diplômes</th></tr></thead><tbody>{draft.payload.members.slice(0, 5).map(member => <tr key={member.id}><td>{memberName(member)}</td><td>{member.licenseNumber || '—'}</td><td>{member.diplomaIds.length}</td></tr>)}</tbody></table></div>
      {draft.payload.members.length > 5 && <p className="adm-form-note">5 premières fiches affichées sur {draft.payload.members.length}.</p>}
      {nothingToAdd && <p className="pvc-message pvc-notice" role="status"><Check size={18}/>Ce fichier ne contient aucun nouveau membre ni diplôme à ajouter.</p>}
    </div>}
    {(context.error || localError) && <button type="button" className="adm-text-link pvc-reload-link" disabled={busy} onClick={async () => { if (await context.reload()) { setDraft(null); setLocalError(''); } }}>Actualiser les dossiers puis choisir à nouveau le fichier</button>}
  </PrivateDialog>;
}

function newDocument(season: string): PrivateDocument { return { id: crypto.randomUUID(), title: '', category: 'Adhésion', memberId: '', season, description: '', filePath: '', filename: '', mimeType: '', size: 0, archived: false, updatedAt: new Date().toISOString() }; }
type DocumentDraft = { value: PrivateDocument; base: PrivateClubSnapshot; original: string; isNew: boolean; file: File | null };
function fileMime(filename: string) { const extension = filename.split('.').pop()?.toLowerCase(); return extension === 'pdf' ? 'application/pdf' : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : ''; }
async function fileBase64(file: File) { const bytes = new Uint8Array(await file.arrayBuffer()); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); }

export function PrivateDocumentsPanel({ season }: { season: string }) {
  const context = usePrivateClub();
  const [query, setQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [category, setCategory] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [editor, setEditor] = useState<DocumentDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const preparingLock = useRef(false);
  const sessionEpoch = useRef(0);
  const dirty = !!editor && (!!editor.file || JSON.stringify(editor.value) !== editor.original);
  useUnsavedGuard(dirty || preparing || context.busy);
  useEffect(() => {
    sessionEpoch.current++; setEditor(null); setLocalError(''); setPreparing(false); preparingLock.current = false;
    setQuery(''); setMemberFilter('all'); setCategory('all'); setShowArchived(false);
    return () => { sessionEpoch.current++; };
  }, [context.revision]);
  const documents = context.snapshot?.documents || [];
  const members = context.snapshot?.members || [];
  const categories = Array.from(new Set([...CATEGORIES, ...documents.map(document => document.category)].filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr'));
  const filtered = useMemo(() => documents.filter(document => document.archived === showArchived && (memberFilter === 'all' || memberFilter === document.memberId) && (category === 'all' || category === document.category) && `${document.title} ${document.filename} ${document.season}`.toLocaleLowerCase('fr').includes(query.toLocaleLowerCase('fr'))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [documents, showArchived, memberFilter, category, query]);
  if (!context.connected || !context.snapshot) return <PrivateAccess/>;
  const snapshot = context.snapshot;
  const busy = context.busy || preparing;
  function open(value?: PrivateDocument) { const next = copy(value || newDocument(season)); setLocalError(''); context.clearMessages(); setEditor({ value: next, original: JSON.stringify(next), isNew: !value, base: snapshot, file: null }); }
  function close() { if (busy) return; if (dirty && !window.confirm('Fermer ce document sans enregistrer ?')) return; setEditor(null); setLocalError(''); }
  function set<K extends keyof PrivateDocument>(key: K, value: PrivateDocument[K]) { if (editor) setEditor({ ...editor, value: { ...editor.value, [key]: value } }); }
  function choose(file?: File) {
    if (!file || !editor) return; setLocalError('');
    const mimeType = fileMime(file.name); const extension = file.name.split('.').pop()?.toLowerCase();
    if (!mimeType || !file.size || file.size > PRIVATE_CLUB_MAX_FILE_BYTES || file.name.length > 180 || /[/\\]/.test(file.name)) { setLocalError('Choisissez un PDF ou une image JPEG, PNG ou WebP de 5 Mo maximum, avec un nom de fichier de 180 caractères maximum.'); return; }
    setEditor({ ...editor, file, value: { ...editor.value, title: editor.value.title || file.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' '), filename: file.name, mimeType, size: file.size, filePath: `club/files/${editor.value.id}.${extension}` } });
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editor || preparingLock.current || context.busy) return; setLocalError('');
    const epoch = sessionEpoch.current;
    preparingLock.current = true; setPreparing(true);
    try {
      if (editor.isNew && !editor.file) throw new Error('Choisissez le fichier à importer.');
      const value = validatePrivateDocument(editor.value); const file = editor.file ? await fileBase64(editor.file) : null;
      if (epoch !== sessionEpoch.current) return;
      const saved = await context.run(client => client.saveDocument(value, file, editor.base), 'Document enregistré dans l’espace privé.');
      if (saved && epoch === sessionEpoch.current) setEditor(null);
    } catch (failure) { if (epoch === sessionEpoch.current) setLocalError(errorText(failure)); }
    finally { if (epoch === sessionEpoch.current) { preparingLock.current = false; setPreparing(false); } }
  }
  async function archive(document: PrivateDocument) {
    if (!window.confirm(`${document.archived ? 'Rétablir' : 'Archiver'} « ${document.title} » ? ${document.archived ? '' : 'Le document restera accessible dans les archives privées.'}`)) return;
    await context.run(client => client.archiveDocument(document.id, !document.archived, snapshot), document.archived ? 'Document rétabli.' : 'Document archivé. Il peut être rétabli à tout moment.');
  }
  return <section className="pvc-panel" aria-label="Documents privés">
    <PrivateToolbar/><Messages/>
    <div className="pvc-toolbar"><div className="pvc-intro"><h2>Les pièces des adhérents</h2><p>Dossiers d’adhésion remplis et documents administratifs réservés aux responsables.</p></div><button className="adm-btn" disabled={busy} onClick={() => open()}><Upload size={18}/>Ajouter un document privé</button></div>
    <div className="pvc-filters"><label className="adm-search"><Search size={17}/><input aria-label="Rechercher un document privé" value={query} placeholder="Titre, fichier, saison…" onChange={event => setQuery(event.target.value)}/></label><label className="pvc-select"><span>Adhérent</span><select value={memberFilter} onChange={event => setMemberFilter(event.target.value)}><option value="all">Tous les adhérents</option><option value="">Documents communs</option>{members.map(member => <option key={member.id} value={member.id}>{memberName(member)}{member.archived ? ' (archivé)' : ''}</option>)}</select></label><label className="pvc-select"><span>Catégorie</span><select value={category} onChange={event => setCategory(event.target.value)}><option value="all">Toutes les catégories</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label><label className="pvc-check"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)}/>Documents archivés</label></div>
    {filtered.length ? <div className="pvc-document-grid">{filtered.map(document => <article className="pvc-document-card" key={document.id}><div className="pvc-document-icon"><FileText size={25}/><span>{document.mimeType === 'application/pdf' ? 'PDF' : 'IMAGE'}</span></div><div className="pvc-tags"><span className="pvc-tag">{document.category}</span>{document.season && <span className="pvc-tag">{document.season}</span>}{document.archived && <span className="pvc-tag">Archivé</span>}</div><h3>{document.title}</h3><p>{document.memberId ? memberName(members.find(member => member.id === document.memberId)) : 'Document commun au bureau'}</p>{document.description && <p className="pvc-doc-description">{document.description}</p>}<small>{document.filename} · {fileSize(document.size)}</small><div className="pvc-document-actions"><button className="adm-btn adm-btn-subtle" disabled={busy} onClick={() => void context.download(document)}><Download size={17}/>Télécharger</button><button className="adm-icon-btn" disabled={busy} onClick={() => open(document)} aria-label={`Modifier ${document.title}`}><Pencil size={17}/></button><button className="adm-icon-btn" disabled={busy} onClick={() => void archive(document)} aria-label={`${document.archived ? 'Rétablir' : 'Archiver'} ${document.title}`}><Archive size={17}/></button></div></article>)}</div> : <EmptyState title={query || memberFilter !== 'all' || category !== 'all' ? 'Aucun document ne correspond' : showArchived ? 'Aucun document archivé' : 'Les dossiers ont leur place ici'}>{query || memberFilter !== 'all' || category !== 'all' ? 'Modifiez les filtres pour retrouver une pièce.' : showArchived ? 'Les documents archivés pourront être téléchargés ou rétablis ici.' : 'Importez un dossier rempli et rattachez-le à sa fiche adhérent. Le formulaire vierge se trouve dans les documents publics.'}</EmptyState>}
    <p className="pvc-privacy-note"><LockKeyhole size={16}/>Les administrateurs autorisés sur le dépôt privé peuvent consulter ces documents. Le rattachement à un adhérent sert à classer son dossier.</p>
    {editor && <PrivateDialog title={editor.isNew ? 'Ajouter un document privé' : 'Modifier le document'} close={close} busy={busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>Stockage privé</span><button className="adm-btn adm-btn-subtle" onClick={close} disabled={busy}>Annuler</button><button type="submit" form="pvc-document-form" className="adm-btn" disabled={busy || (!dirty && !editor.isNew)}>{busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Upload size={17}/>}Enregistrer</button></>}>
      <form id="pvc-document-form" className="adm-editor-content" onSubmit={save}><Messages localError={localError}/><fieldset disabled={busy} className="pvc-fieldset"><section className="adm-section"><Field label={editor.isNew ? 'Fichier du document' : 'Remplacer le fichier — facultatif'} hint="PDF, JPEG, PNG ou WebP, 5 Mo maximum."><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={event => choose(event.target.files?.[0])}/></Field>{editor.value.filename && <div className="pvc-file-selected"><FileText size={22}/><span><strong>{editor.value.filename}</strong><small>{fileSize(editor.value.size)}{editor.file ? ' · prêt à importer' : ' · fichier actuel'}</small></span></div>}<Field label="Titre du document"><input value={editor.value.title} required maxLength={200} onChange={event => set('title', event.target.value)}/></Field><div className="adm-grid-two"><Field label="Catégorie"><select value={editor.value.category} onChange={event => set('category', event.target.value)}>{categories.map(value => <option key={value}>{value}</option>)}</select></Field><Field label="Saison"><input value={editor.value.season} maxLength={40} onChange={event => set('season', event.target.value)}/></Field></div><Field label="Rattacher à un adhérent"><select value={editor.value.memberId} onChange={event => set('memberId', event.target.value)}><option value="">Document commun au bureau</option>{members.map(member => <option key={member.id} value={member.id}>{memberName(member)}{member.archived ? ' (archivé)' : ''}</option>)}</select></Field><Field label="Description — facultatif"><textarea value={editor.value.description} maxLength={2000} rows={3} onChange={event => set('description', event.target.value)}/></Field></section><p className="adm-form-note">Les questionnaires médicaux remplis restent avec l’adhérent et son médecin. Importez ici les pièces administratives nécessaires au club.</p></fieldset>{(context.error || localError) && <button className="adm-text-link" type="button" disabled={busy} onClick={async () => { if (!window.confirm('Actualiser et fermer ce formulaire ? Les modifications non enregistrées seront abandonnées.')) return; if (await context.reload()) { setEditor(null); setLocalError(''); } }}>Actualiser les documents et reprendre la saisie</button>}</form>
    </PrivateDialog>}
  </section>;
}
