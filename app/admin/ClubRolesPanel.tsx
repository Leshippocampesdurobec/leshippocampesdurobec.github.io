import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Check, LoaderCircle, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { validatePrivateRole, type PrivateClubSnapshot, type PrivateRole } from '../../lib/github-private-club';
import { PrivateClubDialog, PrivateClubMessages, usePrivateClub } from './PrivateClubPanel';
import TeamPublicationStatus from './TeamPublicationStatus';

export const ROLE_PUBLIC_NOTE = 'Les noms et les rôles attribués aux adhérents non archivés seront affichés dans L’équipe du club.';

export function sortClubRoles(roles: readonly PrivateRole[]): PrivateRole[] {
  return [...roles].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'fr', { numeric: true }) || a.id.localeCompare(b.id));
}

export function createClubRole(roles: readonly PrivateRole[]): PrivateRole {
  return { id: crypto.randomUUID(), name: '', description: '', order: Math.min(9999, roles.reduce((order, role) => Math.max(order, role.order + 1), 0)), updatedAt: new Date().toISOString() };
}

function errorText(error: unknown) { return error instanceof Error ? error.message : 'Le rôle n’a pas pu être enregistré. Votre saisie est conservée.'; }
function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);
}

export function MemberRoleFields({ roles, selectedIds, newRoleIds, inlineRole, inlineNotice, archived, onToggle, onStart, onDraftChange, onAdd, onCancel }: {
  roles: PrivateRole[];
  selectedIds: string[];
  newRoleIds: string[];
  inlineRole: PrivateRole | null;
  inlineNotice: string;
  archived: boolean;
  onToggle: (id: string) => void;
  onStart: () => void;
  onDraftChange: (value: PrivateRole) => void;
  onAdd: () => void;
  onCancel: () => void;
}) {
  return <section className="adm-section pvc-member-roles-section" aria-labelledby="pvc-member-roles-title">
    <div className="pvc-section-title"><h3 id="pvc-member-roles-title">Rôles dans l’équipe du club</h3><span>{selectedIds.length} sélectionné{selectedIds.length > 1 ? 's' : ''}</span></div>
    <p className="adm-form-note">Cochez un ou plusieurs rôles : président, secrétaire, responsable matériel… L’ordre de présentation se règle dans « Gérer les rôles ».</p>
    <p className="pvc-team-public-note"><Users size={18}/><span>{ROLE_PUBLIC_NOTE} Les coordonnées restent privées.</span></p>
    {archived && <p className="adm-form-note">Cette fiche est archivée : elle restera absente de l’équipe publique tant qu’elle n’aura pas été rétablie.</p>}
    {roles.length ? <div className="pvc-diploma-options pvc-role-options">{sortClubRoles(roles).map(role => <label className={'pvc-diploma-option pvc-role-option' + (selectedIds.includes(role.id) ? ' pvc-diploma-option-selected' : '')} key={role.id}>
      <input type="checkbox" checked={selectedIds.includes(role.id)} onChange={() => onToggle(role.id)}/><span>{role.name}{newRoleIds.includes(role.id) && <small>Nouveau · créé à l’enregistrement de la fiche</small>}{role.description && <small>{role.description}</small>}</span>
    </label>)}</div> : <p className="pvc-inline-empty">Aucun rôle n’a encore été créé. Créez le premier ci-dessous pour l’attribuer à ce membre.</p>}
    {inlineNotice && <p className="pvc-inline-notice" role="status"><Check size={16}/>{inlineNotice}</p>}
    {!inlineRole ? <button type="button" className="adm-btn adm-btn-subtle pvc-create-inline-button" onClick={onStart}><Plus size={17}/>Créer et affecter un rôle</button> : <div className="pvc-inline-diploma-editor pvc-inline-role-editor">
      <h4>Nouveau rôle à affecter</h4>
      <label className="adm-field"><span>Nom du nouveau rôle</span><input autoComplete="off" value={inlineRole.name} maxLength={120} placeholder="Par exemple : Responsable matériel" onChange={event => onDraftChange({ ...inlineRole, name: event.target.value })}/></label>
      <label className="adm-field"><span>Description — facultative</span><textarea rows={2} value={inlineRole.description} maxLength={1000} onChange={event => onDraftChange({ ...inlineRole, description: event.target.value })}/><small>Un repère pour l’administration, non publié dans l’équipe.</small></label>
      <div className="pvc-actions"><button type="button" className="adm-btn adm-btn-subtle" onClick={onCancel}>Annuler la création</button><button type="button" className="adm-btn" disabled={!inlineRole.name.trim()} onClick={onAdd}><Check size={16}/>Ajouter à cette fiche</button></div>
    </div>}
    <p className="adm-form-note">Ces rôles présentent les fonctions dans l’association. Les droits d’administration et d’accès aux agendas se règlent séparément.</p>
  </section>;
}

type RoleDraft = { value: PrivateRole; original: string; base: PrivateClubSnapshot; isNew: boolean };

export function RoleCatalogueDialog({ close }: { close: () => void }) {
  const context = usePrivateClub();
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [deletion, setDeletion] = useState<{ value: PrivateRole; base: PrivateClubSnapshot; memberCount: number } | null>(null);
  const [localError, setLocalError] = useState('');
  const dirty = !!draft && JSON.stringify(draft.value) !== draft.original;
  useUnsavedGuard(dirty || context.busy);
  if (!context.connected || !context.snapshot) return null;
  const snapshot = context.snapshot;
  const roles = sortClubRoles(snapshot.roles || []);
  function mayLeaveDraft() { return !dirty || window.confirm('Abandonner les modifications de ce rôle ?'); }
  function onClose() { if (context.busy || !mayLeaveDraft()) return; close(); }
  function edit(value?: PrivateRole) {
    if (context.busy || !mayLeaveDraft()) return;
    const next = { ...(value || createClubRole(roles)) };
    setDraft({ value: next, original: JSON.stringify(next), base: snapshot, isNew: !value });
    setDeletion(null); setLocalError(''); context.clearMessages();
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!draft || context.busy) return; setLocalError('');
    try {
      const role = validatePrivateRole(draft.value);
      if (await context.run(client => client.saveRole(role, draft.base), draft.isNew ? 'Rôle ajouté au catalogue. Vous pouvez l’affecter aux adhérents.' : 'Rôle modifié sur toutes les fiches concernées.')) setDraft(null);
    } catch (failure) { setLocalError(errorText(failure)); }
  }
  function requestDeletion(value: PrivateRole) {
    if (context.busy || !mayLeaveDraft()) return;
    setDraft(null); setLocalError(''); context.clearMessages();
    setDeletion({ value, base: snapshot, memberCount: snapshot.members.filter(member => (member.roleIds || []).includes(value.id)).length });
  }
  async function remove() {
    if (!deletion || context.busy) return;
    if (await context.run(client => client.deleteRole(deletion.value.id, deletion.base), 'Rôle retiré du catalogue et des fiches associées.')) setDeletion(null);
  }
  async function move(roleId: string, direction: -1 | 1) {
    if (context.busy || draft || deletion) return;
    const position = roles.findIndex(role => role.id === roleId), target = position + direction;
    if (position < 0 || target < 0 || target >= roles.length) return;
    const orderedIds = roles.map(role => role.id);
    [orderedIds[position], orderedIds[target]] = [orderedIds[target], orderedIds[position]];
    setLocalError(''); context.clearMessages();
    await context.run(client => client.reorderRoles(orderedIds, snapshot), 'Ordre des rôles enregistré pour l’équipe du club.');
  }
  return <PrivateClubDialog title="Les rôles du club" close={onClose} busy={context.busy} footer={<>
    <button type="button" className="adm-btn adm-btn-subtle" onClick={onClose} disabled={context.busy}>Fermer</button>
    {draft && <button type="submit" form="pvc-role-form" className="adm-btn" disabled={context.busy || (!dirty && !draft.isNew)}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Check size={17}/>}Enregistrer le rôle</button>}
  </>}>
    <PrivateClubMessages localError={localError}/>
    <TeamPublicationStatus/>
    <div className="pvc-catalogue-intro"><p>Créez les fonctions de l’association, puis affectez-les aux adhérents. Un même membre peut cumuler plusieurs rôles.</p><button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => edit()}><Plus size={17}/>Créer un rôle</button></div>
    <p className="pvc-team-public-note"><Users size={18}/><span>{ROLE_PUBLIC_NOTE} Les coordonnées restent privées.</span></p>
    {deletion && <section className="pvc-delete-confirm" role="alert" aria-label="Confirmer la suppression du rôle">
      <h3>Supprimer « {deletion.value.name} » ?</h3>
      <p>{deletion.memberCount ? 'Ce rôle sera retiré de ' + deletion.memberCount + ' fiche' + (deletion.memberCount > 1 ? 's' : '') + ', y compris les fiches archivées. Les membres conserveront leurs autres rôles.' : 'Ce rôle n’est attribué à aucun membre.'}</p>
      {deletion.memberCount > 0 && <p>Les personnes qui n’ont plus aucun rôle seront retirées de l’équipe publique.</p>}
      <div className="pvc-actions"><button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => setDeletion(null)}>Annuler</button><button type="button" className="adm-btn pvc-danger-button" disabled={context.busy} onClick={() => void remove()}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Trash2 size={17}/>}Supprimer le rôle</button></div>
    </section>}
    {draft && <form id="pvc-role-form" className="pvc-diploma-editor adm-editor-content" onSubmit={save}>
      <h3>{draft.isNew ? 'Nouveau rôle' : 'Modifier le rôle'}</h3>
      <fieldset disabled={context.busy} className="pvc-fieldset">
        <label className="adm-field"><span>Nom du rôle</span><input autoComplete="off" required maxLength={120} value={draft.value.name} placeholder="Par exemple : Président, Trésorier, Responsable matériel" onChange={event => setDraft({ ...draft, value: { ...draft.value, name: event.target.value } })}/></label>
        <label className="adm-field"><span>Description — facultative</span><textarea rows={3} maxLength={1000} value={draft.value.description} onChange={event => setDraft({ ...draft, value: { ...draft.value, description: event.target.value } })}/><small>Un repère pour l’administration, non publié dans l’équipe.</small></label>
        <p className="adm-form-note">Pour changer l’ordre de présentation, utilisez les flèches dans la liste des rôles après l’enregistrement.</p>
        <button type="button" className="adm-text-link" onClick={() => { if (mayLeaveDraft()) setDraft(null); }}>Fermer la modification</button>
      </fieldset>
    </form>}
    {roles.length ? <>
      <div className="pvc-role-order-heading"><h3>Ordre dans l’équipe du club</h3><p>Le premier rôle place ses titulaires en tête. Si un membre en possède plusieurs, il apparaît une seule fois avec tous ses rôles.</p></div>
      <ol className="pvc-catalogue-list pvc-role-catalogue-list">{roles.map((role, position) => {
        const assigned = snapshot.members.filter(member => (member.roleIds || []).includes(role.id));
        const visibleCount = assigned.filter(member => !member.archived).length;
        return <li className="pvc-catalogue-row pvc-role-catalogue-row" key={role.id}>
          <span className="pvc-role-position" aria-label={'Position ' + (position + 1)}>{position + 1}</span>
          <div className="pvc-role-copy"><h3>{role.name}</h3><p>{visibleCount} membre{visibleCount > 1 ? 's' : ''} dans l’équipe{assigned.length > visibleCount && <> · {assigned.length - visibleCount} fiche{assigned.length - visibleCount > 1 ? 's archivées' : ' archivée'}</>}</p>{role.description && <small>{role.description}</small>}</div>
          <div className="pvc-actions pvc-role-actions">
            <div className="pvc-role-order-actions" role="group" aria-label={'Ordre du rôle ' + role.name}>
              <button type="button" className="adm-icon-btn" disabled={context.busy || !!draft || !!deletion || position === 0} onClick={() => void move(role.id, -1)} aria-label={'Monter le rôle ' + role.name} title="Monter"><ArrowUp size={17}/></button>
              <button type="button" className="adm-icon-btn" disabled={context.busy || !!draft || !!deletion || position === roles.length - 1} onClick={() => void move(role.id, 1)} aria-label={'Descendre le rôle ' + role.name} title="Descendre"><ArrowDown size={17}/></button>
            </div>
            <button type="button" className="adm-icon-btn" disabled={context.busy} onClick={() => edit(role)} aria-label={'Modifier le rôle ' + role.name}><Pencil size={17}/></button>
            <button type="button" className="adm-icon-btn pvc-delete-icon" disabled={context.busy} onClick={() => requestDeletion(role)} aria-label={'Supprimer le rôle ' + role.name}><Trash2 size={17}/></button>
          </div>
        </li>;
      })}</ol>
    </> : !draft && <div className="pvc-inline-empty">Commencez par créer les rôles de l’association. Ils pourront ensuite être attribués dans chaque fiche ou à une sélection de membres.</div>}
    {(context.error || localError) && <button type="button" className="adm-text-link pvc-reload-link" disabled={context.busy} onClick={async () => { if (!mayLeaveDraft()) return; if (await context.reload()) { setDraft(null); setDeletion(null); setLocalError(''); } }}>Actualiser les rôles et reprendre</button>}
  </PrivateClubDialog>;
}

export function RoleAssignmentDialog({ memberIds, base, close, openCatalogue }: { memberIds: string[]; base: PrivateClubSnapshot; close: () => void; openCatalogue: () => void }) {
  const context = usePrivateClub();
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  useUnsavedGuard(selectedRoles.length > 0 || context.busy);
  if (!context.connected || !context.snapshot) return null;
  const members = base.members.filter(member => memberIds.includes(member.id));
  const roles = sortClubRoles(base.roles || []);
  const changedCount = members.filter(member => selectedRoles.some(id => mode === 'add' ? !(member.roleIds || []).includes(id) : (member.roleIds || []).includes(id))).length;
  async function save() {
    if (!selectedRoles.length || !changedCount || context.busy) return;
    const message = (mode === 'add' ? 'Rôles affectés à ' : 'Rôles retirés de ') + changedCount + ' fiche' + (changedCount > 1 ? 's.' : '.');
    if (await context.run(client => client.assignRoles(memberIds, selectedRoles, mode, base), message)) close();
  }
  return <PrivateClubDialog title="Rôles de la sélection" close={close} busy={context.busy} footer={<>
    <span className="adm-muted">{members.length} membre{members.length > 1 ? 's sélectionnés' : ' sélectionné'}</span>
    <button type="button" className="adm-btn adm-btn-subtle" onClick={close} disabled={context.busy}>Annuler</button>
    <button type="button" className={'adm-btn' + (mode === 'remove' ? ' pvc-danger-button' : '')} disabled={context.busy || !changedCount || !selectedRoles.length} onClick={() => void save()}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <Users size={17}/>} {mode === 'add' ? 'Confirmer l’affectation' : 'Confirmer le retrait'}</button>
  </>}>
    <PrivateClubMessages/>
    <div className="pvc-assignment-summary"><strong>{members.length} membre{members.length > 1 ? 's sélectionnés' : ' sélectionné'}</strong><p>{members.slice(0, 5).map(member => `${member.firstName} ${member.lastName}`).join(', ')}{members.length > 5 ? ' et ' + (members.length - 5) + ' autre' + (members.length > 6 ? 's' : '') : ''}.</p></div>
    <p className="pvc-team-public-note"><Users size={18}/><span>{ROLE_PUBLIC_NOTE} Les autres rôles et les droits d’accès restent conservés.</span></p>
    <fieldset className="pvc-fieldset" disabled={context.busy}>
      <label className="adm-field"><span>Action sur les rôles</span><select value={mode} onChange={event => setMode(event.target.value as 'add' | 'remove')}><option value="add">Ajouter les rôles cochés</option><option value="remove">Retirer les rôles cochés</option></select></label>
      {roles.length ? <div className="pvc-diploma-options pvc-bulk-diplomas">{roles.map(role => <label className={'pvc-diploma-option pvc-role-option' + (selectedRoles.includes(role.id) ? ' pvc-diploma-option-selected' : '')} key={role.id}>
        <input type="checkbox" checked={selectedRoles.includes(role.id)} onChange={event => setSelectedRoles(previous => event.target.checked ? [...previous, role.id] : previous.filter(id => id !== role.id))}/><span>{role.name}{role.description && <small>{role.description}</small>}</span>
      </label>)}</div> : <div className="pvc-inline-empty"><p>Créez un rôle pour pouvoir l’affecter à cette sélection.</p><button type="button" className="adm-btn adm-btn-subtle" onClick={openCatalogue}><Plus size={17}/>Créer un rôle</button></div>}
    </fieldset>
    {selectedRoles.length > 0 && <div className={'pvc-assignment-impact' + (mode === 'remove' ? ' pvc-assignment-removal' : '')} role="status"><strong>{changedCount} fiche{changedCount > 1 ? 's seront modifiées' : ' sera modifiée'}</strong><p>{selectedRoles.length} rôle{selectedRoles.length > 1 ? 's' : ''} {mode === 'add' ? 'à affecter' : 'à retirer'}.{members.length > changedCount && ' ' + (members.length - changedCount) + ' fiche' + (members.length - changedCount > 1 ? 's ne nécessitent' : ' ne nécessite') + ' aucune modification.'}</p></div>}
    {context.error && <button type="button" className="adm-text-link pvc-reload-link" disabled={context.busy} onClick={async () => { if (await context.reload()) close(); }}>Actualiser les dossiers et reprendre la sélection</button>}
  </PrivateClubDialog>;
}
