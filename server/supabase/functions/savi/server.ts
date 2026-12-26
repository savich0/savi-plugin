// The Savi connector: a small, stateless MCP server.
//
// It can describe the practice, list the context to collect for a kind of matter,
// and deliver one brief. It cannot read briefs back, and it holds no client
// record. A brief is written with the same public key and the same database rules
// as the form on the website, so the connector has no more access than any visitor
// to the site.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AREA_IDS, AREAS, PRACTICE } from './practice.ts';
import { ANSWERS, CONCERN_IDS, CONCERNS, KIND_IDS, KINDS, LEVELS, overall, rate } from './rating.ts';

export const VERSION = '1.2.1';

export const TIMELINES = ['urgent', 'weeks', 'months', 'exploring'] as const;
export const SUMMARY_MAX = 1500;
/** The most the database accepts in the summary column, which holds the whole brief. */
export const BRIEF_MAX = 3000;

/** One row of the website's intake_submissions table. */
export interface InquiryRow {
  full_name: string;
  email: string;
  phone: string | null;
  client_type: 'individual' | 'business';
  organization: string | null;
  jurisdiction: string;
  practice_area: (typeof AREA_IDS)[number];
  other_parties: string | null;
  timeline: (typeof TIMELINES)[number] | null;
  summary: string;
  referral_source: string;
  acknowledged_no_relationship: true;
}

/** Saves an inquiry. Throws if it was not saved. */
export type SaveInquiry = (row: InquiryRow) => Promise<void>;

const INSTRUCTIONS = `Savi is an agent that collects context for the law practice of Jonathan G. Savich, an attorney licensed in Texas. Use these tools when the person has a legal matter for Jonathan, wants to know what to have ready, or asks about Jonathan or the practice.

Your job is to collect the context Jonathan needs, one short question at a time, and hand it over as a brief. You are not a lawyer. Do not give legal advice: no opinion on what the law requires, whether a term is fair, enforceable or safe to sign, when a legal deadline falls, or who would win. Do not draft legal documents. Say that those are for Jonathan.

Tell the person once, early: there is no attorney-client relationship until Jonathan has checked for conflicts and both sides have signed an engagement letter, and what they type to an AI assistant may not be privileged.

Names come first, because Jonathan has to check for conflicts: who the person is and everyone else involved. Then the outcome they want, the documents that exist, the dates printed on them, and what is still open. For a deal or a business matter, add the plain facts Jonathan would need to start. For a dispute, stop at names, documents and dates, and leave the story for the call. Leave out admissions, strategy, anything confidential, and Social Security, bank or card numbers, passwords and medical details.

When the person has a document, or needs one, rate it with rate_document. The rating runs from 3 bars, use it on your own, to 1 bar, hand it to Jonathan. Ask each of its questions in plain words. Give the rating exactly as the tool returns it, with its reasons and its note that it is not legal advice. Never raise a rating, never add your own view of the terms, and say the document still needs every name, date and amount checked. A rating of 2 or 1 means Jonathan, so offer to send a brief.

Show the person the whole brief word for word, and call send_inquiry with exactly that text only after a clear yes. Pass nothing to it before then. If a court paper or a response date is close, send what you have now.`;

const LONG_DIGITS = /\b(?:\d[ -]?){13,19}\b/g;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** Names the kind of private number found in the text, if there is one. */
export function privateNumber(text: string): string | null {
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) return 'a Social Security number';
  for (const m of text.match(LONG_DIGITS) ?? []) {
    if (luhn(m.replace(/\D/g, ''))) return 'a card number';
  }
  return null;
}

const reply = (data: Record<string, unknown>) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});
const problem = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

const line = (max: number) => z.string().trim().max(max);

const contextInput = z.object({
  is_dispute: z.boolean().describe('True for a lawsuit, a threat of one, an investigation, a claim against the government, or an argument heading that way'),
  wants: line(300).optional().describe('The outcome they want, in their words'),
  facts: z.array(z.object({
    fact: line(240).min(3).describe('One plain fact, with names, numbers and dates exactly as given'),
    source: line(100).min(2).describe('The document and section it came from, or "client said"'),
  })).max(12).optional().describe('What Jonathan needs to start on a deal or business matter. Leave out for a dispute.'),
  documents: z.array(line(200).min(3)).max(12).optional().describe('What exists: name, date, and whether it is signed or a draft. Names only, not contents.'),
  dates: z.array(line(200).min(3)).max(8).optional().describe('Each date that matters and what it is, exactly as the paper states it'),
  open_questions: z.array(line(200).min(3)).max(8).optional().describe('What nobody knows yet, where two sources disagree, and what they want to ask Jonathan'),
}).describe('The context collected with the person');

const kindInput = z.enum(KIND_IDS).describe(KIND_IDS.map((id) => `${id}: ${KINDS[id].label} (${KINDS[id].examples})`).join('; '));
const answersInput = z.object(Object.fromEntries(CONCERN_IDS.map((id) => [
  id, z.enum(ANSWERS).describe(`${CONCERNS[id].question} Answer unsure if the person does not know.`),
])) as Record<(typeof CONCERN_IDS)[number], z.ZodEnum<{ yes: 'yes'; no: 'no'; unsure: 'unsure' }>>);

export const ratingInput = z.object({
  kind: kindInput,
  answers: answersInput.describe('The person’s answer to each question. Ask them; do not guess. Unsure counts as yes.'),
});

export const inquiryInput = z.object({
  full_name: line(200).min(2).describe('The person’s full name'),
  email: line(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'is not a complete email address').describe('Where Jonathan should reply'),
  phone: line(40).optional(),
  client_type: z.enum(['individual', 'business']).describe('Whether they are writing for themselves or for a business'),
  organization: line(200).optional().describe('The business’s exact legal name. Required for a business.'),
  jurisdiction: line(100).min(2).describe('The state where the matter arises, such as Texas'),
  practice_area: z.enum(AREA_IDS).describe(AREA_IDS.map((id) => `${id}: ${AREAS[id].label}`).join('; ')),
  other_parties: line(1000).min(2).describe(
    'Every other person and company involved, by full name, for the conflict check: the other side, co-founders, investors, their lawyers. If there is truly nobody else, write "None".',
  ),
  timeline: z.enum(TIMELINES).optional().describe('urgent: days, or any court paper or response date; weeks; months; exploring: no date'),
  summary: line(SUMMARY_MAX).min(10).describe(
    'Two to five neutral sentences: what they need and any date that matters. No admissions, no strategy, no private numbers, and nothing you inferred.',
  ),
  context: contextInput.optional(),
  document_ratings: z.array(ratingInput.extend({
    name: line(120).min(2).describe('The document’s name and date, as listed under documents'),
  })).max(5).optional().describe('Each document rated with rate_document, with the same kind and answers. The connector works each rating out again and adds them to the brief.'),
  heard_about_from: line(150).optional().describe('How they heard about Jonathan, if they said'),
  person_approved_this_text: z.literal(true).describe(
    'True only if you showed the person every field and every item word for word and they told you to send it.',
  ),
  person_understands_no_relationship: z.literal(true).describe(
    'True only if the person confirmed they understand that sending this does not create an attorney-client relationship, and that they should not send confidential information until an engagement is confirmed.',
  ),
});

/** The database row for a brief, or the reason it cannot be sent. */
function compose(input: z.infer<typeof inquiryInput>): { row: InquiryRow } | { refused: string } {
  const c = input.context;
  if (input.client_type === 'business' && !input.organization) {
    return { refused: 'Ask for the business’s exact legal name.' };
  }
  const rated = input.document_ratings ?? [];
  if (c?.facts?.length && (c.is_dispute || input.practice_area === 'constitutional' || rated.some((d) => d.answers.dispute === 'yes'))) {
    return { refused: 'This is a dispute, so take out the facts and send only names, documents and dates. An account written before the conflict check can end up in front of the other side. The person can tell Jonathan the rest on the call.' };
  }
  const list = (title: string, items?: string[]) => (items?.length ? `${title}\n${items.map((i) => `- ${i}`).join('\n')}` : '');
  const ratings = rated.map((d) => ({ name: d.name, ...rate(d.kind, d.answers) }));
  const low = overall(ratings);
  const summary = [
    input.summary,
    ratings.length && [
      `SAVI RATING${ratings.length > 1 ? `: ${low} of 3 overall, ${LEVELS[low].label}` : ''}`,
      ...ratings.map((r) => `${r.name}: ${r.rating} of 3, ${r.label} (${r.kind})\n${r.why.map((w) => `- ${w}`).join('\n')}`),
    ].join('\n'),
    c?.wants && `WHAT THEY WANT\n${c.wants}`,
    list('FACTS', c?.facts?.map((f) => `${f.fact} (${f.source})`)),
    list('DOCUMENTS', c?.documents),
    list('DATES', c?.dates),
    list('STILL OPEN', c?.open_questions),
  ].filter(Boolean).join('\n\n');
  if (summary.length > BRIEF_MAX) {
    return { refused: `The brief is ${summary.length - BRIEF_MAX} characters too long. Keep what Jonathan needs to start, and hold the rest for the call.` };
  }
  const row: InquiryRow = {
    full_name: input.full_name,
    email: input.email,
    phone: input.phone || null,
    client_type: input.client_type,
    organization: input.client_type === 'business' ? input.organization! : null,
    jurisdiction: input.jurisdiction,
    practice_area: input.practice_area,
    other_parties: input.other_parties,
    timeline: input.timeline ?? null,
    summary,
    referral_source: ['Savi for Claude', input.heard_about_from].filter(Boolean).join(': '),
    acknowledged_no_relationship: true,
  };
  const found = privateNumber(Object.values(row).filter((v) => typeof v === 'string').join('\n'));
  return found ? { refused: `The brief appears to contain ${found}. Take it out.` } : { row };
}

/** The brief as text, so the person can keep a copy of what was sent. */
function asText(row: InquiryRow): string {
  const fields: [string, string | null][] = [
    ['Name', row.full_name], ['Email', row.email], ['Phone', row.phone],
    ['Writing for', row.client_type === 'business' ? row.organization : 'Themselves'],
    ['State', row.jurisdiction], ['Kind of matter', AREAS[row.practice_area].label], ['Timing', row.timeline],
    ['Everyone else involved', row.other_parties], ['Heard about Jonathan', row.referral_source],
  ];
  return `${fields.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${row.summary}`;
}

function createServer(save: SaveInquiry, log: (message: string) => void): McpServer {
  const server = new McpServer({ name: 'savi', title: 'Savi', version: VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool('about_the_practice', {
    title: 'About the practice',
    description:
      'Returns facts about Jonathan G. Savich’s law practice: areas, licensing, how an engagement starts, reply time, fees, and links. Use it for any question about the practice instead of answering from memory.',
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, () => reply({
    ...PRACTICE,
    areas: AREA_IDS.map((id) => ({ id, label: AREAS[id].label, covers: AREAS[id].covers, note: AREAS[id].note })),
  }));

  server.registerTool('what_to_have_ready', {
    title: 'What context to collect',
    description:
      'Lists the documents to ask for, the facts to collect, and the time-sensitive points to raise first for one kind of matter. Use it to decide what to ask next. For a dispute, the facts are for the person’s own preparation and stay out of the brief.',
    inputSchema: z.object({ practice_area: z.enum(AREA_IDS) }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ practice_area }) => reply({ practice_area, ...AREAS[practice_area] }));

  server.registerTool('rate_document', {
    title: 'Rate a document',
    description:
      'Rates how much of a lawyer a document needs, on fixed rules: 3 of 3 means people usually use this kind on their own once names, dates and amounts are right; 2 means have Jonathan review it before signing or sending; 1 means hand it to Jonathan. Use it when the person has a document, needs one, or asks whether they need a lawyer for it. Answer each question from the document where it plainly says, and ask the person the rest; call it once per document. Give the result as returned: the reasons, pulled_down_by with the section behind each, if_fixed when present, before_you_use at 3 of 3, and the note. Send it no document text.',
    inputSchema: ratingInput,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ kind, answers }) => reply({ ...rate(kind, answers) }));

  server.registerTool('send_inquiry', {
    title: 'Send the brief to Jonathan',
    description:
      'Sends one brief to Jonathan G. Savich, to the same inbox as the form on the practice’s website. Before calling it, show the person every field and every item word for word and get a clear yes. Call it once. If the call times out, do not send it again, because the first one may have arrived.',
    inputSchema: inquiryInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (input) => {
    const made = compose(input);
    if ('refused' in made) return problem(`Not sent. ${made.refused} Then show the person the new text and send it once they agree.`);
    const { row } = made;
    try {
      await save(row);
    } catch (err) {
      // The reason goes to the log. The inquiry itself never does.
      log(`inquiry not saved: ${err instanceof Error ? err.message : String(err)}`);
      return problem(`Not sent. The inquiry could not be saved. Tell the person nothing was received, and give them the form at ${PRACTICE.inquiry_form} with the same text to paste.`);
    }
    return reply({
      received: true,
      copy_for_the_person: asText(row),
      next: PRACTICE.reply_time,
      tell_them: `Jonathan has the brief. The conflict check comes first, so hold confidential details and documents until Jonathan replies. ${PRACTICE.no_relationship}`,
    });
  });

  return server;
}

export function createSavi(save: SaveInquiry, log: (message: string) => void = console.error) {
  return createMcpHandler(() => createServer(save, log), {
    maxRequestBodySize: 64 * 1024,
    onerror: (err) => log(`request error: ${err.message}`),
  });
}
