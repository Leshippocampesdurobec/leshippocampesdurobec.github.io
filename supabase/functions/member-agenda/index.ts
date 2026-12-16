import { createMemberAgendaHandler } from './handler.ts';

// Set these values only in the club's Supabase project. Never put secrets in Pages.
Deno.serve(createMemberAgendaHandler({
  supabaseUrl: Deno.env.get('SUPABASE_URL') || '',
  publishableKey: Deno.env.get('CALENDAR_SUPABASE_PUBLIC_KEY') || '',
  githubToken: Deno.env.get('CLUB_GITHUB_READ_TOKEN') || '',
  githubWriteToken: Deno.env.get('CLUB_GITHUB_WRITE_TOKEN') || '',
  allowedOrigin: 'https://leshippocampesdurobec.github.io',
}));
