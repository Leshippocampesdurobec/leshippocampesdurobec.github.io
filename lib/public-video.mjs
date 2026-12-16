/** Public video links only. This module never fetches a URL or accepts embed HTML. */
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be']);
const vimeoHosts = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);
const youtubeId = /^[A-Za-z0-9_-]{11}$/;
const vimeoId = /^[1-9][0-9]{0,14}$/;
const vimeoHash = /^[a-f0-9]{6,64}$/i;
const invalid = message => { throw new Error(message || 'La vidéo doit utiliser une adresse HTTPS publique, sans identifiants.'); };

function publicHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host)) return false;
  // URL canonicalization also resolves abbreviated, integer and hexadecimal IPv4 forms.
  if (/^\d+(?:\.\d+){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127) return false;
  }
  return true;
}

export function parsePublicVideoUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 8192 || /[\u0000-\u001f\u007f]/u.test(raw)) invalid();
  const input = raw.trim();
  if (!input || /[\s<>"'\\]/u.test(input) || /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(input)) invalid();
  let parsed;
  try { parsed = new URL(input); } catch { invalid(); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !publicHost(parsed.hostname)) invalid();
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (youtubeHosts.has(host)) {
    let id;
    if (host === 'youtu.be' || host === 'www.youtu.be') id = /^\/([^/]+)\/?$/.exec(parsed.pathname)?.[1];
    else if (parsed.pathname === '/watch' && parsed.searchParams.getAll('v').length === 1) id = parsed.searchParams.get('v');
    else id = /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(parsed.pathname)?.[1];
    if (!id || !youtubeId.test(id)) invalid('Copiez le lien d’une vidéo YouTube avec un identifiant valide.');
    return { url: `https://www.youtube.com/watch?v=${id}`, provider: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${id}` };
  }
  if (vimeoHosts.has(host)) {
    const direct = /^\/([1-9][0-9]{0,14})(?:\/([a-f0-9]{6,64}))?\/?$/i.exec(parsed.pathname);
    const embedded = /^\/video\/([1-9][0-9]{0,14})\/?$/.exec(parsed.pathname);
    const id = host === 'player.vimeo.com' ? embedded?.[1] : direct?.[1];
    const hashes = parsed.searchParams.getAll('h');
    const hash = direct?.[2] || hashes[0] || '';
    if (!id || !vimeoId.test(id) || hashes.length > 1 || hash && !vimeoHash.test(hash) || direct?.[2] && hashes[0] && direct[2] !== hashes[0]) invalid('Copiez le lien d’une vidéo Vimeo avec un identifiant valide.');
    return { url: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`, provider: 'vimeo', embedUrl: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}` };
  }
  if (/\.(?:mp4|webm)$/i.test(parsed.pathname)) return { url: parsed.href, provider: 'file' };
  // Other services remain ordinary outbound links: never create an arbitrary iframe.
  return { url: parsed.href, provider: 'link' };
}
