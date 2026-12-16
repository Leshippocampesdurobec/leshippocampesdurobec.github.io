'use client';

import { useEffect, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import { siteUrl } from '../../lib/site-delivery';
import { PUBLIC_TEAM_FEED_PATH, validatePublicTeam, type PublicTeam } from '../../lib/public-team.mjs';

function initials(name: string) {
  const words = name.split(/\s+/u);
  return [words[0], words.length > 1 ? words[words.length - 1] : ''].map(word => Array.from(word)[0] || '').join('').toLocaleUpperCase('fr');
}

export default function ClubTeam() {
  const [team, setTeam] = useState<PublicTeam | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    fetch(siteUrl(PUBLIC_TEAM_FEED_PATH), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Équipe indisponible.');
        const next = validatePublicTeam(await response.json());
        if (!controller.signal.aborted) { setTeam(next); setStatus('ready'); }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [attempt]);

  return <section className="cp-team cp-container" id="equipe" aria-labelledby="team-title">
    <div className="cp-team-heading">
      <div><p className="cp-kicker">LES PERSONNES DERRIÈRE LE CLUB</p><h2 id="team-title">L’équipe du club.</h2></div>
      <p>Les membres qui font vivre les Hippocampes, et les responsabilités de chacun.</p>
    </div>
    {status === 'loading' ? <p className="cp-team-state" role="status">Chargement de l’équipe…</p> : status === 'error' ? <div className="cp-team-state" role="alert">
      <p>La présentation de l’équipe est momentanément indisponible.</p>
      <button className="cp-button cp-button-outline" type="button" onClick={() => setAttempt(value => value + 1)}><RefreshCw size={17} aria-hidden="true"/>Réessayer</button>
    </div> : team?.members.length ? <ol className="cp-team-grid" aria-label="Membres de l’équipe du club">
      {team.members.map((member, index) => <li className="cp-team-card" key={`${member.name}-${index}`}>
        <span className="cp-team-initials" aria-hidden="true">{initials(member.name)}</span>
        <div className="cp-team-person"><h3>{member.name}</h3><ul className="cp-team-roles" aria-label={`Rôles de ${member.name}`}>{member.roles.map(role => <li key={role}>{role}</li>)}</ul></div>
      </li>)}
    </ol> : <div className="cp-team-state cp-team-empty">
      <Users size={26} aria-hidden="true"/><div><p>La présentation de l’équipe sera disponible prochainement.</p><a className="cp-text-link" href="#contact">Rencontrer le club</a></div>
    </div>}
  </section>;
}
