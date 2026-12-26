// Supabase Edge Function entry point. Deploy with JWT verification off: Claude
// connects without a Supabase sign-in, and the function never uses a secret key.
import { createSavi, type InquiryRow } from './server.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_ANON_KEY') ??
  JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default;

async function save(row: InquiryRow): Promise<void> {
  const res = await fetch(`${url}/rest/v1/intake_submissions`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Postgres puts the rejected row in "details", so only the code is kept.
    const { code } = await res.json().catch(() => ({ code: undefined }));
    throw new Error(`database answered ${res.status}${code ? ` (${code})` : ''}`);
  }
}

Deno.serve(createSavi(save).fetch);
