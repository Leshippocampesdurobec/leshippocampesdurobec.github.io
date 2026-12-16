import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Check, Circle, History, LoaderCircle, LockKeyhole, Plus, Search, Settings2, Users, Wallet } from 'lucide-react';
import { getRegistrationCycleSummary, MAX_PARTICIPATION_CENTS, type ClubRegistration, type OwnRegistration, type ParticipationSettings, type PaymentLedgerEntry, type PaymentStage } from '../../lib/club-participation';
import { type PrivateClubSnapshot } from '../../lib/github-private-club';
import { type PublicEvent } from '../../lib/public-site-settings.mjs';
import { isMemberCalendarConfigured } from '../../lib/calendar-access';
import { PrivateClubDialog, PrivateClubGate, PrivateClubMessages, PrivateClubToolbar, usePrivateClub } from './PrivateClubPanel';
import './outing-admin.css';

type EventOption = { key: string; event: PublicEvent | null; audience: string };
type SettingsDraft = { base: PrivateClubSnapshot; key: string; enabled: boolean; total: string; deposit: string };
type PaymentDraft = { base: PrivateClubSnapshot; registrationId: string; cycle: number; amount: string; stage: PaymentStage; paidOn: string; method: string; note: string; requestId: string };
type CorrectionDraft = { base: PrivateClubSnapshot; payment: PaymentLedgerEntry; paidOn: string; note: string; requestId: string };
const AUDIENCE = { members: 'Membres', cordir: 'CODIR', training: 'Entraînement' };
const STAGE = { deposit: 'Acompte', balance: 'Solde', other: 'Versement' };
function day() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return parts.find(part => part.type === 'year')!.value + '-' + parts.find(part => part.type === 'month')!.value + '-' + parts.find(part => part.type === 'day')!.value;
}
function dateText(value: string) { return value ? new Date(value.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : 'Sans date'; }
function money(value: number | null) { return value === null ? 'À préciser' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(value / 100); }
function inputMoney(value: number | null) { return value === null ? '' : (value / 100).toFixed(2).replace('.', ','); }
function cents(value: string, optional = false): number | null {
  const trimmed = value.trim();
  if (!trimmed && optional) return null;
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(trimmed)) throw new Error('Saisissez un montant en euros, avec deux décimales au maximum.');
  const [whole, fraction = ''] = trimmed.replace(',', '.').split('.');
  const total = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(total) || total > MAX_PARTICIPATION_CENTS) throw new Error('Ce montant dépasse la limite de suivi.');
  return total;
}
function normal(value: string) { return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR'); }
function FinancialState({ value }: { value: OwnRegistration }) {
  const depositPaid = value.depositCents !== null && value.depositCents > 0 && value.depositRemainingCents === 0;
  const settled = value.totalCents !== null && value.balanceCents !== null && value.balanceCents <= 0;
  return <div className="oa-progress">
    <span className={value.status === 'registered' ? 'is-checked' : 'is-cancelled'}>{value.status === 'registered' ? <Check size={15}/> : <Circle size={15}/>} {value.status === 'registered' ? 'Inscrit' : 'Annulé'}</span>
    <span className={depositPaid ? 'is-checked' : ''}>{depositPaid ? <Check size={15}/> : <Circle size={15}/>} {value.depositCents === null ? 'Acompte à préciser' : value.depositCents === 0 ? 'Sans acompte' : depositPaid ? 'Acompte reçu' : 'Acompte attendu'}</span>
    <span className={settled ? 'is-checked' : ''}>{settled ? <Check size={15}/> : <Circle size={15}/>} {value.totalCents === null ? 'Tarif à préciser' : value.totalCents === 0 ? 'Gratuit' : settled ? 'Solde réglé' : 'Solde attendu'}</span>
  </div>;
}

export default function OutingAdminPanel({ events, onOpenAgenda }: { events: PublicEvent[]; onOpenAgenda: () => void }) {
  const context = usePrivateClub();
  const [selectedKey, setSelectedKey] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'registered' | 'cancelled' | 'due'>('all');
  const [settingsDraft, setSettingsDraft] = useState<SettingsDraft | null>(null);
  const [paymentDraft, setPaymentDraft] = useState<PaymentDraft | null>(null);
  const [correctionDraft, setCorrectionDraft] = useState<CorrectionDraft | null>(null);
  const [historyId, setHistoryId] = useState('');
  const [localError, setLocalError] = useState('');
  const [reconcileDraft, setReconcileDraft] = useState(false);
  const snapshot = context.snapshot;
  const options = useMemo(() => {
    const result: EventOption[] = events.filter(event => event.date && event.calendarCategory !== 'ferie').map(event => ({ key: 'public:' + event.id, event, audience: 'Public' }));
    for (const event of snapshot?.calendarEvents || []) if (event.date && event.calendarCategory !== 'ferie') result.push({ key: 'private:' + event.id, event, audience: AUDIENCE[event.audience] });
    const known = new Set(result.map(item => item.key));
    for (const entry of [...(snapshot?.participation.settings || []), ...(snapshot?.participation.registrations || [])]) if (!known.has(entry.eventKey)) { result.push({ key: entry.eventKey, event: null, audience: 'Historique' }); known.add(entry.eventKey); }
    const today = day();
    return result.sort((a, b) => {
      const aFuture = Boolean(a.event && (a.event.endDate || a.event.date) >= today), bFuture = Boolean(b.event && (b.event.endDate || b.event.date) >= today);
      if (aFuture !== bFuture) return aFuture ? -1 : 1;
      return aFuture ? (a.event?.date || '').localeCompare(b.event?.date || '') : (b.event?.date || '').localeCompare(a.event?.date || '');
    });
  }, [events, snapshot]);
  const selected = options.find(item => item.key === selectedKey) || options[0];
  const settings = snapshot?.participation.settings.find(item => item.eventKey === selected?.key);
  const registrations = useMemo(() => (snapshot?.participation.registrations || []).filter(item => item.eventKey === selected?.key), [snapshot, selected?.key]);
  const rows = useMemo(() => registrations.map(registration => ({ registration, member: snapshot?.members.find(member => member.id === registration.memberId), summary: getRegistrationCycleSummary(snapshot!.participation, registration.id)! })).filter(row => {
    const text = `${row.member?.firstName || ''} ${row.member?.lastName || ''} ${row.member?.email || ''}`;
    return (!query.trim() || normal(text).includes(normal(query.trim()))) && (filter === 'all' || filter === 'due' ? filter !== 'due' || row.summary.status === 'registered' && (row.summary.balanceCents === null || row.summary.balanceCents > 0) : row.summary.status === filter);
  }), [registrations, snapshot, query, filter]);
  const activeCount = registrations.filter(item => item.cycles.at(-1)?.status === 'registered').length;
  const registrationIds = new Set(registrations.map(item => item.id));
  const netReceived = (snapshot?.participation.ledger || []).filter(item => registrationIds.has(item.registrationId)).reduce((sum, item) => sum + (item.kind === 'payment' ? item.amountCents : -item.amountCents), 0);
  const history = snapshot?.participation.registrations.find(item => item.id === historyId);
  const busyDraft = Boolean(settingsDraft || paymentDraft || correctionDraft);
  useEffect(() => { setSettingsDraft(null); setPaymentDraft(null); setCorrectionDraft(null); setHistoryId(''); setLocalError(''); }, [context.revision]);
  useEffect(() => {
    if (!busyDraft && !context.busy) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect); return () => window.removeEventListener('beforeunload', protect);
  }, [busyDraft, context.busy]);
  useEffect(() => {
    if (!reconcileDraft || !snapshot || context.busy) return;
    setSettingsDraft(value => value ? { ...value, base: snapshot } : null);
    setPaymentDraft(value => value ? { ...value, base: snapshot } : null);
    setCorrectionDraft(value => value ? { ...value, base: snapshot } : null);
    setLocalError(''); setReconcileDraft(false);
  }, [snapshot, context.busy, reconcileDraft]);
  const reconciliation = (context.error || localError) && <button type="button" className="adm-text-link" disabled={context.busy} onClick={async () => { if (await context.reload()) setReconcileDraft(true); }}>Relire les données et conserver cette saisie</button>;
  function name(id: string) { const member = snapshot?.members.find(item => item.id === id); return member ? `${member.firstName} ${member.lastName}`.trim() : 'Adhérent archivé ou introuvable'; }
  function closeDraft() {
    if (context.busy) return;
    if (!window.confirm('Fermer ce formulaire sans enregistrer ?')) return;
    setSettingsDraft(null); setPaymentDraft(null); setCorrectionDraft(null); setLocalError('');
  }
  function openSettings() {
    if (!snapshot || !selected) return;
    context.clearMessages(); setLocalError('');
    setSettingsDraft({ base: snapshot, key: selected.key, enabled: settings?.enabled || false, total: inputMoney(settings?.totalCents ?? null), deposit: inputMoney(settings?.depositCents ?? null) });
  }
  async function saveSettings(event: FormEvent) {
    event.preventDefault(); if (!settingsDraft || context.busy) return;
    try {
      const value: ParticipationSettings = { eventKey: settingsDraft.key, enabled: settingsDraft.enabled, totalCents: cents(settingsDraft.total, true), depositCents: cents(settingsDraft.deposit, true), currency: 'EUR', updatedAt: new Date().toISOString() };
      if (value.enabled && (value.totalCents === null || value.depositCents === null)) throw new Error('Précisez le tarif et l’acompte avant d’ouvrir les inscriptions. Saisissez 0 pour un événement gratuit ou sans acompte.');
      if (value.enabled && (!selected?.event?.date || (selected.event.endDate || selected.event.date) < day())) throw new Error('Seul un événement daté à venir peut ouvrir des inscriptions.');
      if (await context.run(client => client.saveParticipationSettings(value, settingsDraft.base), 'Les conditions d’inscription ont été enregistrées.')) { setSettingsDraft(null); setLocalError(''); }
    } catch (error) { setLocalError(error instanceof Error ? error.message : 'Vérifiez les conditions d’inscription.'); }
  }
  function openPayment(registration: ClubRegistration, cycle = registration.cycles.at(-1)!.cycle) {
    if (!snapshot) return;
    const value = getRegistrationCycleSummary(snapshot.participation, registration.id, cycle)!;
    const stage = value.depositRemainingCents !== null && value.depositRemainingCents > 0 ? 'deposit' : 'balance';
    const proposed = stage === 'deposit' ? value.depositRemainingCents : value.balanceCents;
    context.clearMessages(); setLocalError(''); setHistoryId('');
    setPaymentDraft({ base: snapshot, registrationId: registration.id, cycle, amount: proposed !== null && proposed > 0 ? inputMoney(proposed) : '', stage, paidOn: day(), method: '', note: '', requestId: crypto.randomUUID() });
  }
  async function savePayment(event: FormEvent) {
    event.preventDefault(); if (!paymentDraft || context.busy) return;
    try {
      const amountCents = cents(paymentDraft.amount)!;
      if (amountCents <= 0) throw new Error('Le versement doit être supérieur à zéro.');
      const { registrationId, cycle, stage, paidOn, method, note, requestId } = paymentDraft;
      if (await context.run(client => client.addPayment({ registrationId, cycle, amountCents, stage, paidOn, method, note, requestId }, paymentDraft.base), 'Le versement a été enregistré dans le suivi privé.')) { setPaymentDraft(null); setLocalError(''); }
    } catch (error) { setLocalError(error instanceof Error ? error.message : 'Vérifiez le versement.'); }
  }
  async function saveCorrection(event: FormEvent) {
    event.preventDefault(); if (!correctionDraft || context.busy) return;
    try {
      if (!correctionDraft.note.trim()) throw new Error('Précisez le motif de la correction.');
      const { payment, paidOn, note, requestId } = correctionDraft;
      if (await context.run(client => client.reversePayment({ paymentId: payment.id, paidOn, note, requestId }, correctionDraft.base), 'La correction a été enregistrée ; le versement d’origine reste dans l’historique.')) { setCorrectionDraft(null); setLocalError(''); }
    } catch (error) { setLocalError(error instanceof Error ? error.message : 'Vérifiez la correction.'); }
  }
  if (!context.connected || !snapshot) return <PrivateClubGate/>;
  return <section className="pvc-panel oa-panel" aria-label="Suivi des inscriptions et des paiements">
    <PrivateClubToolbar/><PrivateClubMessages/>
    {!isMemberCalendarConfigured() && <p className="pvc-access-preparation"><LockKeyhole size={17}/><span>Vous pouvez préparer les inscriptions et leurs tarifs. La connexion des membres par e-mail doit encore être activée avant leurs premières inscriptions.</span></p>}
    {!options.length ? <div className="pvc-empty"><CalendarDays size={34}/><h2>Préparez le premier rendez-vous</h2><p>Créez un événement daté dans l’agenda, puis choisissez ici ses conditions d’inscription.</p><button className="adm-btn" onClick={onOpenAgenda}>Ouvrir l’agenda</button></div> : <>
      <label className="oa-event-select"><span>Événement à suivre</span><select value={selected.key} disabled={context.busy} onChange={event => { setSelectedKey(event.target.value); setQuery(''); setFilter('all'); }}>{options.map(item => <option key={item.key} value={item.key}>{item.event ? dateText(item.event.date) + ' · ' + item.event.title : 'Événement retiré · ' + item.key} · {item.audience}</option>)}</select></label>
      <div className="oa-event-heading"><div><p className="adm-eyebrow">{selected.audience}{selected.event?.date && ' · ' + dateText(selected.event.date)}</p><h2>{selected.event?.title || 'Historique d’un événement retiré'}</h2><p>{settings?.enabled && selected.event && (selected.event.endDate || selected.event.date) >= day() ? 'Inscriptions ouvertes aux membres autorisés.' : 'Inscriptions fermées.'} {settings ? 'Tarif : ' + money(settings.totalCents) + ' · Acompte : ' + money(settings.depositCents) + '.' : 'Aucun tarif défini.'}</p></div><button className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={openSettings}><Settings2 size={17}/>Conditions d’inscription</button></div>
      <div className="oa-stats"><div><Users size={20}/><strong>{activeCount}</strong><span>inscrit{activeCount > 1 ? 's' : ''}</span></div><div><History size={20}/><strong>{registrations.length - activeCount}</strong><span>inscription{registrations.length - activeCount > 1 ? 's' : ''} annulée{registrations.length - activeCount > 1 ? 's' : ''}</span></div><div><Wallet size={20}/><strong>{money(netReceived)}</strong><span>versements nets enregistrés, tous cycles</span></div></div>
      <div className="oa-filters"><label className="adm-search"><Search size={17}/><input aria-label="Rechercher un participant" placeholder="Nom ou adresse e-mail…" value={query} onChange={event => setQuery(event.target.value)}/></label><label className="pvc-select"><span>Afficher</span><select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">Toutes les inscriptions</option><option value="registered">Inscrits</option><option value="due">Solde attendu ou à préciser</option><option value="cancelled">Annulées</option></select></label></div>
      {rows.length ? <div className="oa-table-scroll"><table className="oa-table"><caption>Participants à {selected.event?.title || 'cet événement'}</caption><thead><tr><th>Adhérent</th><th>Avancement</th><th>Versements</th><th>Reste à régler</th><th>Suivi</th></tr></thead><tbody>{rows.map(({ registration, member, summary }) => <tr key={registration.id}><td><strong>{name(registration.memberId)}</strong>{member?.email && <small>{member.email}</small>}<small>Inscription du {dateText(summary.registeredAt)}{summary.cycle > 1 && ' · réinscription ' + summary.cycle}</small></td><td><FinancialState value={summary}/></td><td>{money(summary.paidCents)}<small>Tarif : {money(summary.totalCents)}</small></td><td>{summary.status === 'cancelled' ? <span>À examiner</span> : summary.balanceCents !== null && summary.balanceCents < 0 ? <span>Trop-perçu : {money(-summary.balanceCents)}</span> : money(summary.balanceCents)}</td><td><div className="oa-row-actions"><button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => openPayment(registration)}><Plus size={15}/>Versement</button><button className="adm-text-link" disabled={context.busy} onClick={() => setHistoryId(registration.id)}>Historique</button></div></td></tr>)}</tbody></table></div> : <div className="pvc-empty"><Users size={32}/><h3>{registrations.length ? 'Aucune inscription ne correspond' : 'Aucune inscription pour le moment'}</h3><p>{registrations.length ? 'Modifiez la recherche ou le filtre.' : 'Les inscriptions des membres apparaîtront ici. Aucun participant n’est ajouté automatiquement.'}</p></div>}
      <p className="oa-help">Les coches suivent les versements enregistrés. Ce suivi ne prélève aucun paiement. Une annulation conserve l’historique ; les anciens versements ne sont pas reportés sur une réinscription.</p>
    </>}
    {settingsDraft && <PrivateClubDialog title="Conditions d’inscription" close={closeDraft} busy={context.busy} footer={<><button className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={closeDraft}>Annuler</button><button className="adm-btn" type="submit" form="oa-settings" disabled={context.busy}>{context.busy ? <LoaderCircle size={17}/> : <Check size={17}/>}Enregistrer</button></>}><form id="oa-settings" onSubmit={saveSettings}><PrivateClubMessages localError={localError}/>{reconciliation}<fieldset className="oa-form" disabled={context.busy}><label className="pvc-check pvc-check-box"><input type="checkbox" checked={settingsDraft.enabled} onChange={event => setSettingsDraft({ ...settingsDraft, enabled: event.target.checked })}/><span>Ouvrir les inscriptions aux membres autorisés</span></label><label>Tarif total par personne, en euros<input inputMode="decimal" value={settingsDraft.total} placeholder="À préciser" onChange={event => setSettingsDraft({ ...settingsDraft, total: event.target.value })}/><small>Laissez vide pendant la préparation. Pour ouvrir les inscriptions, indiquez le tarif ou 0 si l’événement est gratuit.</small></label><label>Acompte demandé, en euros<input inputMode="decimal" value={settingsDraft.deposit} placeholder="À préciser" onChange={event => setSettingsDraft({ ...settingsDraft, deposit: event.target.value })}/><small>Renseignez le montant avant l’ouverture. 0 signifie qu’aucun acompte n’est demandé.</small></label><p className="oa-help">{settings && <>Conditions actuellement enregistrées : {money(settings.totalCents)} par personne, acompte {money(settings.depositCents)}. </>}Ces montants s’appliquent aux nouvelles inscriptions. Les montants déjà acceptés et les versements antérieurs restent dans leur historique.</p></fieldset></form></PrivateClubDialog>}
    {paymentDraft && <PrivateClubDialog title="Enregistrer un versement" close={closeDraft} busy={context.busy} footer={<><button className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={closeDraft}>Annuler</button><button className="adm-btn" type="submit" form="oa-payment" disabled={context.busy}>{context.busy ? <LoaderCircle size={17}/> : <Check size={17}/>}Confirmer le versement reçu</button></>}><form id="oa-payment" onSubmit={savePayment}><PrivateClubMessages localError={localError}/>{reconciliation}<fieldset className="oa-form" disabled={context.busy}><p><strong>{name(snapshot.participation.registrations.find(item => item.id === paymentDraft.registrationId)!.memberId)}</strong> · inscription n° {paymentDraft.cycle}</p><label>Montant reçu, en euros<input inputMode="decimal" required value={paymentDraft.amount} onChange={event => setPaymentDraft({ ...paymentDraft, amount: event.target.value })}/></label><label>Objet du versement<select value={paymentDraft.stage} onChange={event => setPaymentDraft({ ...paymentDraft, stage: event.target.value as PaymentStage })}>{Object.entries(STAGE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Date de réception<input type="date" required value={paymentDraft.paidOn} onChange={event => setPaymentDraft({ ...paymentDraft, paidOn: event.target.value })}/></label><label>Mode de règlement<select value={paymentDraft.method} onChange={event => setPaymentDraft({ ...paymentDraft, method: event.target.value })}><option value="">Non précisé</option>{['Virement', 'Chèque', 'Espèces', 'Carte', 'Autre'].map(value => <option key={value}>{value}</option>)}</select></label><label>Note pour les administrateurs<textarea rows={3} maxLength={500} value={paymentDraft.note} onChange={event => setPaymentDraft({ ...paymentDraft, note: event.target.value })}/></label><p className="oa-help">Validez seulement un versement reçu et vérifié. Aucun prélèvement n’est effectué depuis le site.</p></fieldset></form></PrivateClubDialog>}
    {history && !paymentDraft && !correctionDraft && <PrivateClubDialog title={'Historique · ' + name(history.memberId)} close={() => setHistoryId('')} busy={context.busy} footer={<button className="adm-btn adm-btn-subtle" onClick={() => setHistoryId('')}>Fermer</button>}><div className="oa-history">{[...history.cycles].reverse().map(cycle => { const summary = getRegistrationCycleSummary(snapshot.participation, history.id, cycle.cycle)!; const entries = snapshot.participation.ledger.filter(item => item.registrationId === history.id && item.cycle === cycle.cycle); return <section key={cycle.cycle}><h3>Inscription n° {cycle.cycle}</h3><p>{dateText(cycle.registeredAt)}{cycle.cancelledAt && ' · annulée le ' + dateText(cycle.cancelledAt)}</p><FinancialState value={summary}/><p>Tarif : {money(summary.totalCents)} · Versements nets : {money(summary.paidCents)}</p>{entries.length ? <ul>{entries.map(entry => <li key={entry.id}><div><strong>{entry.kind === 'reversal' ? 'Correction' : STAGE[entry.stage]} · {entry.kind === 'reversal' ? '−' : ''}{money(entry.amountCents)}</strong><span>{dateText(entry.paidOn)}{entry.method && ' · ' + entry.method}</span>{entry.note && <p>{entry.note}</p>}</div>{entry.kind === 'payment' && !snapshot.participation.ledger.some(item => item.reversesId === entry.id) && <button className="adm-text-link" disabled={context.busy} onClick={() => { context.clearMessages(); setLocalError(''); setCorrectionDraft({ base: snapshot, payment: entry, paidOn: day(), note: '', requestId: crypto.randomUUID() }); }}>Corriger ce versement</button>}</li>)}</ul> : <p>Aucun versement enregistré pour cette inscription.</p>}<button className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => openPayment(history, cycle.cycle)}><Plus size={15}/>Ajouter un versement à cette inscription</button></section>; })}</div></PrivateClubDialog>}
    {correctionDraft && <PrivateClubDialog title="Corriger un versement" close={closeDraft} busy={context.busy} footer={<><button className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={closeDraft}>Annuler</button><button className="adm-btn" type="submit" form="oa-correction" disabled={context.busy}>Enregistrer la correction</button></>}><form id="oa-correction" onSubmit={saveCorrection}><PrivateClubMessages localError={localError}/>{reconciliation}<fieldset className="oa-form" disabled={context.busy}><p>Cette correction retire <strong>{money(correctionDraft.payment.amountCents)}</strong> du suivi net. Le versement initial reste visible. S’il s’agit d’un montant erroné, enregistrez ensuite le versement corrigé.</p><label>Date de la correction<input type="date" required value={correctionDraft.paidOn} onChange={event => setCorrectionDraft({ ...correctionDraft, paidOn: event.target.value })}/></label><label>Motif de la correction<textarea rows={3} required maxLength={500} value={correctionDraft.note} onChange={event => setCorrectionDraft({ ...correctionDraft, note: event.target.value })}/></label><p className="oa-help">Le site ne déclenche pas de remboursement bancaire.</p></fieldset></form></PrivateClubDialog>}
  </section>;
}
