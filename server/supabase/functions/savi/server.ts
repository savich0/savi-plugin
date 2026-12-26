// The Savi connector: a small, stateless MCP server.
//
// It can do three things: describe the practice, list what to have ready for a
// kind of matter, and deliver one short inquiry. It cannot read inquiries back,
// and it holds no client record. An inquiry is written with the same public key
// and the same database rules as the form on the website, so the connector has no
// more access than any visitor to the site.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AREA_IDS, AREAS, PRACTICE } from './practice.ts';

export const VERSION = '1.0.0';

export const TIMELINES = ['urgent', 'weeks', 'months', 'exploring'] as const;
export const SUMMARY_MAX = 1500;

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

const INSTRUCTIONS = `Savi is the client assistant for the law practice of Jonathan G. Savich, an attorney licensed in Texas. Use these tools when the person asks about Jonathan or the practice, wants to know what to have ready, or wants to contact Jonathan about a legal matter.

You are the person's assistant, not a lawyer. Do not give legal advice: no opinion on what the law requires, whether a term is fair, enforceable or safe to sign, when a legal deadline falls, or who would win. Say that the question is for Jonathan.

Tell the person once, early: there is no attorney-client relationship until Jonathan has checked for conflicts and both sides have signed an engagement letter, and what they type to an AI assistant may not be privileged.

An inquiry is short on purpose. Jonathan has to check for conflicts before hearing details, so gather only who the person is, everyone else involved by name, the state, the timing, and two or three neutral sentences on what they need. Leave out admissions, strategy, and anything they would only tell a lawyer. Never include Social Security, bank or card numbers, passwords or medical details.`;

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
  heard_about_from: line(150).optional().describe('How they heard about Jonathan, if they said'),
  person_approved_this_text: z.literal(true).describe(
    'True only if you showed the person every field exactly as it will be sent and they told you to send it.',
  ),
  person_understands_no_relationship: z.literal(true).describe(
    'True only if the person confirmed they understand that sending this does not create an attorney-client relationship, and that they should not send confidential information until an engagement is confirmed.',
  ),
});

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
    title: 'What to have ready',
    description:
      'Lists the documents to find, the facts to know, and the time-sensitive points to raise first for one kind of matter. It is for the person’s own preparation. None of it needs to go into an inquiry.',
    inputSchema: z.object({ practice_area: z.enum(AREA_IDS) }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ practice_area }) => reply({ practice_area, ...AREAS[practice_area] }));

  server.registerTool('send_inquiry', {
    title: 'Send an inquiry to Jonathan',
    description:
      'Sends one short inquiry to Jonathan G. Savich, the same as the form on the practice’s website. Before calling it, show the person every field exactly as it will be sent and get a clear yes. Call it once. If the call times out, do not send it again, because the first one may have arrived.',
    inputSchema: inquiryInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (input) => {
    if (input.client_type === 'business' && !input.organization) {
      return problem('Not sent. Ask for the business’s exact legal name, then show the person the inquiry again.');
    }
    const found = privateNumber(Object.values(input).filter((v) => typeof v === 'string').join('\n'));
    if (found) {
      return problem(`Not sent. The inquiry appears to contain ${found}. Take it out, show the person the new text, and send it once they agree.`);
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
      summary: input.summary,
      referral_source: ['Savi for Claude', input.heard_about_from].filter(Boolean).join(': '),
      acknowledged_no_relationship: true,
    };
    try {
      await save(row);
    } catch (err) {
      // The reason goes to the log. The inquiry itself never does.
      log(`inquiry not saved: ${err instanceof Error ? err.message : String(err)}`);
      return problem(`Not sent. The inquiry could not be saved. Tell the person nothing was received, and give them the form at ${PRACTICE.inquiry_form} with the same text to paste.`);
    }
    return reply({
      received: true,
      next: PRACTICE.reply_time,
      tell_them: `Jonathan has the inquiry. The conflict check comes first, so hold details and documents until Jonathan replies. ${PRACTICE.no_relationship}`,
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
