import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, List, LoaderCircle, LockKeyhole, MapPin, Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { validatePrivateCalendarEvent, type PrivateCalendarEvent, type PrivateClubSnapshot } from '../../lib/github-private-club';
import type { PublicSiteSettings } from '../../lib/public-site-content';
import { EventEditor } from './AdminEditors';
import { PrivateClubDialog, PrivateClubGate, PrivateClubMessages, PrivateClubToolbar, usePrivateClub } from './PrivateClubPanel';

const AUDIENCES = { members: 'Membres', cordir: 'CODIR', training: 'Entraînement' };
const CATEGORIES = { piscine: 'Piscine', formation: 'Formation', sortie: 'Sortie', club: 'Vie du club', ferie: 'Jour férié' };
const STATUS = { scheduled: 'Au programme', confirmed: 'Confirmé', tentative: 'À confirmer' };
const UNBOUNDED_SEASON: PublicSiteSettings['season'] = { name: '', startDate: '', endDate: '', calendarImage: '', agendaNote: '', registrationCaption: '' };
type Audience = PrivateCalendarEvent['audience'];
type EventDraft = { value: PrivateCalendarEvent; original: string; base: PrivateClubSnapshot; isNew: boolean };

function today() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return parts.find(part => part.type === 'year')!.value + '-' + parts.find(part => part.type === 'month')!.value + '-' + parts.find(part => part.type === 'day')!.value;
}
function day(value: string) { return new Date(value + 'T12:00:00Z'); }
function dayKey(value: Date) { return value.toISOString().slice(0, 10); }
function shiftMonth(value: string, delta: number) { const date = day(value + '-01'); return dayKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1, 12))).slice(0, 7); }
function endOfMonth(value: string) { const date = day(value + '-01'); return dayKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0, 12))); }
function inMonth(event: PrivateCalendarEvent, month: string) { return event.date && event.date <= endOfMonth(month) && (event.endDate || event.date) >= month + '-01'; }
function dateText(value: string) { return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day(value)); }
function eventDate(event: PrivateCalendarEvent) { return !event.date ? event.dateValue || event.dateLabel : event.endDate && event.endDate !== event.date ? dateText(event.date) + ' — ' + dateText(event.endDate) : dateText(event.date); }
function eventTime(event: PrivateCalendarEvent) { return event.startTime ? event.startTime.replace(':', ' h ') + (event.endTime ? ' – ' + event.endTime.replace(':', ' h ') : '') : event.timeLabel || 'Horaire à préciser'; }
function errorText(failure: unknown) { return failure instanceof Error ? failure.message : 'Le rendez-vous n’a pas pu être enregistré. Votre saisie est conservée.'; }
function newEvent(audience: Audience, date: string): PrivateCalendarEvent {
  return { id: crypto.randomUUID(), audience, title: '', date, endDate: '', startTime: '', endTime: '', dateLabel: '', dateValue: '', category: audience === 'training' ? 'Entraînement' : audience === 'members' ? 'Sortie du club' : 'CODIR', calendarCategory: audience === 'training' ? 'piscine' : audience === 'members' ? 'sortie' : 'club', status: 'scheduled', timeLabel: '', description: '', contactSubject: '', location: '', calendarDescription: '', sourceUrl: '', updatedAt: new Date().toISOString() };
}

export default function PrivateAgendaPanel({ audience }: { audience: Audience }) {
  const context = usePrivateClub();
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [view, setView] = useState<'month' | 'list'>(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches ? 'list' : 'month');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [editor, setEditor] = useState<EventDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const dirty = !!editor && JSON.stringify(editor.value) !== editor.original;
  useEffect(() => { setEditor(null); setLocalError(''); setQuery(''); setCategory('all'); }, [context.revision, audience]);
  useEffect(() => {
    if (!dirty && !context.busy) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty, context.busy]);
  const allEvents = useMemo(() => (context.snapshot?.calendarEvents || []).filter(event => event.audience === audience), [context.snapshot, audience]);
  const filtered = useMemo(() => {
    const needle = query.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR').trim();
    return allEvents.filter(event => (category === 'all' || event.calendarCategory === category) && (!needle || [event.title, event.description, event.location, event.category].join(' ').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR').includes(needle))).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title, 'fr'));
  }, [allEvents, query, category]);
  const dated = filtered.filter(event => inMonth(event, month));
  const regular = filtered.filter(event => !event.date);
  const days = useMemo(() => {
    const first = day(month + '-01');
    const offset = (first.getUTCDay() + 6) % 7;
    const count = Math.ceil((offset + day(endOfMonth(month)).getUTCDate()) / 7) * 7;
    const start = new Date(first); start.setUTCDate(first.getUTCDate() - offset);
    return Array.from({ length: count }, (_, index) => { const date = new Date(start); date.setUTCDate(start.getUTCDate() + index); return dayKey(date); });
  }, [month]);
  if (!context.connected || !context.snapshot) return <PrivateClubGate/>;
  const snapshot = context.snapshot;
  const label = AUDIENCES[audience];
  const monthTitle = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day(month + '-01'));
  const filteredOut = query.trim() !== '' || category !== 'all';
  function open(value?: PrivateCalendarEvent, date = today()) {
    const next = value ? JSON.parse(JSON.stringify(value)) as PrivateCalendarEvent : newEvent(audience, date);
    context.clearMessages(); setLocalError('');
    setEditor({ value: next, original: JSON.stringify(next), base: snapshot, isNew: !value });
  }
  function close() { if (context.busy || (dirty && !window.confirm('Fermer ce rendez-vous sans enregistrer ?'))) return; setEditor(null); setLocalError(''); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editor || context.busy) return; setLocalError('');
    try {
      const value = validatePrivateCalendarEvent({ ...editor.value, audience });
      if (await context.run(client => client.saveCalendarEvent(value, editor.base), 'Rendez-vous enregistré dans l’agenda privé ' + label + '.')) { if (value.date) setMonth(value.date.slice(0, 7)); setEditor(null); }
    } catch (failure) { setLocalError(errorText(failure)); }
  }
  async function remove(value: PrivateCalendarEvent, base: PrivateClubSnapshot) {
    if (context.busy || !window.confirm('Retirer « ' + value.title + ' » (' + eventDate(value) + ') de l’agenda privé ' + label + ' ?')) return;
    if (await context.run(client => client.deleteCalendarEvent(value.id, base), 'Rendez-vous retiré de l’agenda privé ' + label + '.')) { setEditor(null); setLocalError(''); }
  }
  function renderEvent(event: PrivateCalendarEvent) {
    return <article className="pvc-private-event" key={event.id}>
      <div className={'pvc-event-marker adm-category-' + event.calendarCategory} aria-hidden="true"><CalendarDays size={21}/></div>
      <div className="pvc-private-event-copy"><div className="pvc-tags"><span className={'adm-category adm-category-' + event.calendarCategory}>{event.category}</span><span className={'adm-status adm-status-' + event.status}>{STATUS[event.status]}</span></div><h3>{event.title}</h3><div className="pvc-private-event-meta"><span><CalendarDays size={14}/>{eventDate(event)}</span><span><Clock3 size={14}/>{eventTime(event)}</span>{event.location && <span><MapPin size={14}/>{event.location}</span>}</div></div>
      <div className="pvc-actions"><button type="button" className="adm-btn adm-btn-subtle adm-btn-small" disabled={context.busy} onClick={() => open(event)} aria-label={'Modifier le rendez-vous ' + event.title}><Pencil size={15}/>Modifier</button><button type="button" className="adm-icon-btn pvc-delete-icon" disabled={context.busy} onClick={() => void remove(event, snapshot)} aria-label={'Retirer le rendez-vous ' + event.title}><Trash2 size={17}/></button></div>
    </article>;
  }
  return <section className="pvc-panel pvc-private-agenda" aria-label={'Administration de l’agenda privé ' + label}>
    <PrivateClubToolbar/><PrivateClubMessages/>
    <div className="pvc-toolbar"><div className="pvc-intro"><h2>Agenda {label}</h2><p>{audience === 'members' ? 'Les sorties et rendez-vous réservés aux membres du club.' : audience === 'cordir' ? 'Les rendez-vous destinés aux membres autorisés du CODIR.' : 'L’organisation des séances destinée aux entraîneurs autorisés par leurs diplômes.'}</p></div><button type="button" className="adm-btn" disabled={context.busy} onClick={() => open()}><Plus size={18}/>Créer un rendez-vous privé</button></div>
    <p className="pvc-access-preparation"><LockKeyhole size={17}/><span>Les événements sont enregistrés dans l’espace privé. L’ouverture aux membres nécessite l’activation de leur service de connexion ; aucun de ces événements n’est publié dans l’agenda public.</span></p>
    <div className="pvc-private-agenda-tools"><div className="adm-tabs" aria-label="Affichage de l’agenda privé"><button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}><CalendarDays size={16}/>Mois</button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16}/>Liste</button></div><label className="adm-search"><Search size={17}/><input aria-label="Rechercher un rendez-vous privé" value={query} placeholder="Titre, lieu, activité…" onChange={event => setQuery(event.target.value)}/></label><label className="pvc-select"><span>Activité</span><select value={category} onChange={event => setCategory(event.target.value)}><option value="all">Toutes les activités</option>{Object.entries(CATEGORIES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
    <div className="pvc-private-month-navigation"><div><button type="button" className="adm-icon-btn" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={20}/></button><h3 aria-live="polite">{monthTitle}</h3><button type="button" className="adm-icon-btn" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={20}/></button></div><button type="button" className="adm-btn adm-btn-subtle adm-btn-small" onClick={() => setMonth(today().slice(0, 7))}>Aujourd’hui</button></div>
    <p className="pvc-private-event-count" role="status">{dated.length} rendez-vous {filteredOut ? 'correspondant' + (dated.length > 1 ? 's' : '') : 'dans le mois'}{filteredOut && <button type="button" className="adm-text-link" onClick={() => { setQuery(''); setCategory('all'); }}>Effacer les filtres</button>}</p>
    {view === 'month' ? <section className="adm-panel adm-calendar-panel"><div className="adm-calendar-scroll"><div className="adm-calendar"><div className="adm-calendar-week">{['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'].map(name => <span key={name}>{name}</span>)}</div><div className="adm-calendar-days">{days.map(date => <div key={date} className={'adm-calendar-day' + (!date.startsWith(month) ? ' is-outside' : '') + (date === today() ? ' is-today' : '')}><button type="button" className="adm-day-number" disabled={context.busy} aria-label={'Créer un rendez-vous privé le ' + dateText(date)} onClick={() => open(undefined, date)}>{Number(date.slice(8))}</button>{dated.filter(event => event.date <= date && (event.endDate || event.date) >= date).map(event => <button type="button" key={event.id} className={'adm-calendar-event adm-category-' + event.calendarCategory} disabled={context.busy} onClick={() => open(event)} aria-label={'Modifier ' + event.title + ', ' + dateText(date)}>{event.startTime && <small>{event.startTime}</small>}{event.title}</button>)}</div>)}</div></div></div><p className="adm-form-note">Cliquez sur un jour pour préparer un rendez-vous privé, ou sur un événement pour le modifier.</p></section> : dated.length ? <div className="pvc-private-event-list">{dated.map(renderEvent)}</div> : <div className="pvc-empty"><CalendarDays size={33}/><h3>{filteredOut ? 'Aucun rendez-vous ne correspond' : 'Aucun rendez-vous privé ce mois-ci'}</h3><p>{filteredOut ? 'Modifiez les filtres ou choisissez un autre mois.' : 'Préparez les premières dates de cet agenda.'}</p></div>}
    {regular.length > 0 && <section className="pvc-private-regular"><h3>Les créneaux habituels</h3><p className="adm-form-note">Repères privés sans date précise. Ils ne créent pas automatiquement de séances.</p><div className="pvc-private-event-list">{regular.map(renderEvent)}</div></section>}
    {editor && <PrivateClubDialog title={editor.isNew ? 'Nouveau rendez-vous · ' + label : 'Modifier le rendez-vous · ' + label} close={close} busy={context.busy} footer={<><span className="adm-muted"><LockKeyhole size={14}/>Agenda privé {label}</span>{!editor.isNew && <button type="button" className="adm-icon-btn pvc-delete-icon" disabled={context.busy} aria-label="Retirer ce rendez-vous privé" onClick={() => void remove(editor.value, editor.base)}><Trash2 size={18}/></button>}<button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={close}>Annuler</button><button type="submit" form="pvc-private-event-form" className="adm-btn" disabled={context.busy || (!dirty && !editor.isNew)}>{context.busy ? <LoaderCircle className="pvc-spin" size={17}/> : <ShieldCheck size={17}/>}Enregistrer</button></>}>
      <form id="pvc-private-event-form" onSubmit={save}><PrivateClubMessages localError={localError}/><fieldset className="pvc-fieldset" disabled={context.busy}><p className="pvc-private-event-audience"><LockKeyhole size={16}/>Ce rendez-vous appartient à l’agenda {label} et restera privé.</p><EventEditor value={editor.value} onChange={value => setEditor({ ...editor, value: { ...value, audience, updatedAt: editor.value.updatedAt } })} season={UNBOUNDED_SEASON}/></fieldset>{(context.error || localError) && <button type="button" className="adm-text-link pvc-reload-link" disabled={context.busy} onClick={async () => { if (!window.confirm('Actualiser et fermer ce rendez-vous ? Les modifications non enregistrées seront abandonnées.')) return; if (await context.reload()) { setEditor(null); setLocalError(''); } }}>Actualiser l’agenda et reprendre</button>}</form>
    </PrivateClubDialog>}
  </section>;
}
