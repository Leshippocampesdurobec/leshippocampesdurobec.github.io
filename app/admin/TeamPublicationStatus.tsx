import { CheckCircle2, ExternalLink, LoaderCircle, RefreshCw, Users } from 'lucide-react';
import { siteUrl } from '../../lib/site-delivery';
import { usePrivateClub } from './PrivateClubPanel';
import './team-publication.css';

export default function TeamPublicationStatus() {
  const context = usePrivateClub();
  const publication = context.teamPublication;
  const pending = publication.state === 'pending' || publication.state === 'error';
  return <section className={'pvc-team-publication pvc-team-' + publication.state} aria-label="Publication de l’équipe du club">
    <div className="pvc-team-publication-copy">
      {publication.state === 'publishing' ? <LoaderCircle className="pvc-spin" size={21} aria-hidden="true"/> : publication.state === 'published' ? <CheckCircle2 size={21} aria-hidden="true"/> : <Users size={21} aria-hidden="true"/>}
      <div><strong>L’équipe du club sur le site</strong><p role={publication.state === 'error' ? 'alert' : 'status'} aria-live="polite">{publication.message}</p></div>
    </div>
    <div className="pvc-team-publication-actions">
      {pending && <button type="button" className="adm-btn adm-btn-subtle" disabled={context.busy} onClick={() => void context.publishTeam()}><RefreshCw size={16}/>{publication.state === 'error' ? 'Réessayer la publication' : 'Mettre à jour l’équipe'}</button>}
      <a className="adm-text-link" href={siteUrl('/le-club/#equipe')} target="_blank" rel="noopener noreferrer">Voir l’équipe <ExternalLink size={15}/></a>
    </div>
  </section>;
}
