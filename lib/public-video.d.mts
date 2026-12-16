export interface PublicVideoLink {
  url: string;
  provider: 'youtube' | 'vimeo' | 'file' | 'link';
  embedUrl?: string;
}
/** Validates a public HTTPS URL and creates embeds only for recognized video IDs. */
export function parsePublicVideoUrl(raw: unknown): PublicVideoLink;
