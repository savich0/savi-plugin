import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { BRIEF_MAX, createSavi, type InquiryRow, privateNumber, SUMMARY_MAX } from '../supabase/functions/savi/server.ts';
import { CONCERN_IDS, KIND_IDS, KINDS, rate } from '../supabase/functions/savi/rating.ts';

const inquiry = {
  full_name: 'Dana Example',
  email: 'dana@example.com',
  client_type: 'business',
  organization: 'Harbor Lane Coffee LLC',
  jurisdiction: 'Texas',
  practice_area: 'contracts',
  other_parties: 'Pinewood Roasters Inc.',
  timeline: 'urgent',
  summary: 'Received a notice of termination dated December 1, 2026. The notice asks for a reply by January 5, 2027.',
  person_approved_this_text: true,
  person_understands_no_relationship: true,
};

/** A real MCP client talking to the connector, with the database replaced. */
async function connect(save: (row: InquiryRow) => Promise<void> = async () => {}) {
  const logs: string[] = [];
  const savi = createSavi(save, (m) => logs.push(m));
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://savi.test/savi'), {
    fetch: (url, init) => savi.fetch(new Request(url, init)),
  }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, text: (r.content as { text: string }[])[0].text, data: r.structuredContent as any };
  };
  return { client, call, logs };
}

test('offers four tools, and only one of them can write', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => [t.name, t.annotations?.readOnlyHint]), [
    ['about_the_practice', true], ['what_to_have_ready', true], ['rate_document', true], ['send_inquiry', false],
  ]);
  assert.match(client.getInstructions() ?? '', /not a lawyer/);
});

test('describes the practice and what to have ready', async () => {
  const { call } = await connect();
  const about = await call('about_the_practice');
  assert.equal(about.data.licensed_in, 'Texas only');
  assert.deepEqual(about.data.areas.map((a: { id: string }) => a.id), ['corporate', 'constitutional', 'contracts', 'ai_governance', 'other']);
  assert.match(about.data.how_savi_works, /not available yet/);
  const ready = await call('what_to_have_ready', { practice_area: 'constitutional' });
  assert.ok(ready.data.documents.length && ready.data.time_sensitive.length);
});

test('saves an approved inquiry in the shape the website uses', async () => {
  const rows: InquiryRow[] = [];
  const { call } = await connect(async (row) => { rows.push(row); });
  const sent = await call('send_inquiry', { ...inquiry, heard_about_from: 'a friend' });
  assert.equal(sent.data.received, true);
  assert.deepEqual(rows, [{
    full_name: 'Dana Example',
    email: 'dana@example.com',
    phone: null,
    client_type: 'business',
    organization: 'Harbor Lane Coffee LLC',
    jurisdiction: 'Texas',
    practice_area: 'contracts',
    other_parties: 'Pinewood Roasters Inc.',
    timeline: 'urgent',
    summary: inquiry.summary,
    referral_source: 'Savi for Claude: a friend',
    acknowledged_no_relationship: true,
  }]);
});

const context = {
  is_dispute: false,
  wants: 'A signed supply agreement by January 15',
  facts: [{ fact: 'Price is $9.10 a pound', source: 'email of December 2' }],
  documents: ['Email thread, December 2026, unsigned'],
  dates: ['January 15, 2027: target signing date'],
  open_questions: ['Who pays for freight?'],
};

test('hands Jonathan the collected context as one organized brief, and returns a copy', async () => {
  const rows: InquiryRow[] = [];
  const { call } = await connect(async (row) => { rows.push(row); });
  const sent = await call('send_inquiry', { ...inquiry, summary: 'Wants a supply agreement.', context });
  assert.equal(sent.error, false, sent.text);
  assert.equal(rows[0].summary, `Wants a supply agreement.

WHAT THEY WANT
A signed supply agreement by January 15

FACTS
- Price is $9.10 a pound (email of December 2)

DOCUMENTS
- Email thread, December 2026, unsigned

DATES
- January 15, 2027: target signing date

STILL OPEN
- Who pays for freight?`);
  for (const [key, value] of Object.entries(rows[0])) {
    if (typeof value === 'string' && !['client_type', 'practice_area'].includes(key)) assert.ok(sent.data.copy_for_the_person.includes(value), key);
  }
});

test('keeps the story out of a dispute, but still sends names, documents and dates', async () => {
  const rows: InquiryRow[] = [];
  const { call } = await connect(async (row) => { rows.push(row); });
  for (const args of [
    { ...inquiry, context: { ...context, is_dispute: true } },
    { ...inquiry, practice_area: 'constitutional', context },
  ]) {
    const r = await call('send_inquiry', args);
    assert.equal(r.error, true);
    assert.match(r.text, /Not sent.*dispute/);
  }
  assert.equal(rows.length, 0);
  const { facts: _, ...paper } = context;
  assert.equal((await call('send_inquiry', { ...inquiry, context: { ...paper, is_dispute: true } })).data.received, true);
  assert.equal(rows.length, 1);
});

test('sends nothing unless the inquiry is approved, complete and safe', async () => {
  let saved = 0;
  const { call } = await connect(async () => { saved++; });
  const { person_approved_this_text: _, ...unapproved } = inquiry;
  const { organization: __, ...unnamed } = inquiry;
  const refused: [string, Record<string, unknown>, RegExp][] = [
    ['not approved', unapproved, /person_approved_this_text/],
    ['approval is false', { ...inquiry, person_approved_this_text: false }, /person_approved_this_text/],
    ['relationship notice not accepted', { ...inquiry, person_understands_no_relationship: false }, /person_understands_no_relationship/],
    ['bad email', { ...inquiry, email: 'dana@example' }, /not a complete email address/],
    ['nobody named for the conflict check', { ...inquiry, other_parties: ' ' }, /other_parties/],
    ['business without a name', unnamed, /exact legal name/],
    ['too long', { ...inquiry, summary: 'x'.repeat(SUMMARY_MAX + 1) }, /summary/],
    ['Social Security number', { ...inquiry, summary: 'My number is 123-45-6789, please help.' }, /Social Security/],
    ['private number inside the context', { ...inquiry, context: { ...context, facts: [{ fact: 'SSN 123-45-6789', source: 'client said' }] } }, /Social Security/],
    ['brief too long for the database', { ...inquiry, summary: 'x'.repeat(SUMMARY_MAX), context: { ...context, documents: Array(12).fill('d'.repeat(200)) } }, /characters too long/],
    ['card number', { ...inquiry, other_parties: 'Card 4111 1111 1111 1111' }, /card number/],
  ];
  for (const [why, args, message] of refused) {
    const r = await call('send_inquiry', args);
    assert.equal(r.error, true, why);
    assert.match(r.text, message, why);
  }
  assert.equal(saved, 0);
  assert.equal(BRIEF_MAX, 3000, 'the database accepts 3,000 characters');
});

test('says plainly when an inquiry was not saved, and logs no client details', async () => {
  const { call, logs } = await connect(async () => { throw new Error('database answered 500'); });
  const r = await call('send_inquiry', inquiry);
  assert.equal(r.error, true);
  assert.match(r.text, /Not sent.*work-with-me\.html/s);
  assert.deepEqual(logs, ['inquiry not saved: database answered 500']);
});

test('tells ordinary numbers from private ones', () => {
  for (const ok of ['Call 512-555-0142', 'Invoice 20261201000345', 'EIN 12-3456789', '$1,250,000 on 2026-12-01']) {
    assert.equal(privateNumber(ok), null, ok);
  }
});

test('refuses an oversized request and anything but POST', async () => {
  const savi = createSavi(async () => {}, () => {});
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(70_000) } });
  assert.equal((await savi.fetch(new Request('http://savi.test/savi', { method: 'POST', headers, body: big }))).status, 413);
  assert.equal((await savi.fetch(new Request('http://savi.test/savi'))).status, 405);
});

const clean = Object.fromEntries(CONCERN_IDS.map((id) => [id, 'no'])) as Record<(typeof CONCERN_IDS)[number], 'no'>;

test('rates a document like the old three-tier meter: use it, review it, or hand it over', async () => {
  const { call } = await connect();
  const nda = await call('rate_document', { kind: 'nda', answers: clean });
  assert.equal(nda.error, false, nda.text);
  assert.equal(nda.data.rating, 3);
  assert.equal(nda.data.meter, '■■■');
  assert.equal(nda.data.label, 'Use it on your own');
  assert.match(nda.data.not_advice, /not legal advice/);
  assert.equal((await call('rate_document', { kind: 'offer_letter', answers: clean })).data.rating, 2);
  assert.equal((await call('rate_document', { kind: 'lease', answers: clean })).data.rating, 1);
  assert.equal((await call('rate_document', { kind: 'other', answers: clean })).data.label, 'Hand it to Jonathan');
});

test('a concern only ever lowers the rating, and unsure counts as yes', () => {
  assert.equal(rate('nda', { ...clean, changed_or_custom_terms: 'yes' }).rating, 2);
  assert.equal(rate('nda', { ...clean, gaps_or_mismatches: 'unsure' }).rating, 2);
  assert.match(rate('nda', { ...clean, gaps_or_mismatches: 'unsure' }).why.join(' '), /treated as yes/);
  assert.equal(rate('nda', { ...clean, dispute: 'yes' }).rating, 1);
  assert.equal(rate('standard_safe', { ...clean, money_already_moved: 'yes' }).rating, 1);
  assert.equal(rate('nda', {}).rating, 1, 'no answers at all rates lowest');
  for (const kind of KIND_IDS) {
    const base = rate(kind, clean).rating;
    assert.equal(base, KINDS[kind].level, kind);
    for (const id of CONCERN_IDS) {
      for (const a of ['yes', 'unsure'] as const) assert.ok(rate(kind, { ...clean, [id]: a }).rating <= base, `${kind} ${id}`);
    }
  }
});

test('refuses a rating it cannot work out', async () => {
  const { call } = await connect();
  assert.equal((await call('rate_document', { kind: 'nda', answers: { ...clean, dispute: 'maybe' } })).error, true);
  const { dispute: _, ...missing } = clean;
  assert.equal((await call('rate_document', { kind: 'nda', answers: missing })).error, true);
  assert.equal((await call('rate_document', { kind: 'will', answers: clean })).error, true);
});

test('puts the rating in the brief, worked out again by the connector', async () => {
  const rows: InquiryRow[] = [];
  const { call } = await connect(async (row) => { rows.push(row); });
  const sent = await call('send_inquiry', {
    ...inquiry, timeline: 'weeks', summary: 'Wants a supply agreement reviewed.',
    document_ratings: [{ name: 'Supply agreement draft, Dec 2026', kind: 'service_agreement', answers: { ...clean, changed_or_custom_terms: 'yes' } }],
  });
  assert.equal(sent.error, false, sent.text);
  assert.match(rows[0].summary, /SAVI RATING\nSupply agreement draft, Dec 2026: 2 of 3, Have Jonathan review it first \(Service or supply agreement\)\n- Service or supply agreement: documents of this kind start at 2 of 3\.\n- The usual form was changed/);
  assert.ok(sent.data.copy_for_the_person.includes('SAVI RATING'));
});

test('a rated dispute keeps its story out of the brief', async () => {
  const { call } = await connect();
  const r = await call('send_inquiry', {
    ...inquiry, context, document_ratings: [{ name: 'Demand letter, Dec 1', kind: 'demand_or_dispute_letter', answers: { ...clean, dispute: 'yes' } }],
  });
  assert.equal(r.error, true);
  assert.match(r.text, /dispute/);
});

test('says what pulled the rating down, and what the person can fix to raise it', async () => {
  const { call } = await connect();
  const gaps = (await call('rate_document', { kind: 'nda', answers: { ...clean, gaps_or_mismatches: 'yes' } })).data;
  assert.equal(gaps.rating, 2);
  assert.deepEqual(gaps.pulled_down_by, [{ question: 'gaps_or_mismatches', answer: 'yes', to: 2 }]);
  assert.equal(gaps.if_fixed.rating, 3);
  assert.match(gaps.if_fixed.do_this[0], /Fill every blank/);
  assert.equal(gaps.before_you_use, undefined, 'no checklist until it rates 3');
  // Fixing a blank does not help when a dispute holds it at 1.
  const both = rate('nda', { ...clean, gaps_or_mismatches: 'yes', dispute: 'yes' });
  assert.equal(both.rating, 1);
  assert.equal(both.if_fixed, undefined);
  // A concern that does not lower the kind's level is a reason, not a pull.
  assert.deepEqual(rate('lease', { ...clean, gaps_or_mismatches: 'yes' }).pulled_down_by, []);
});

test('gives a checklist before using a 3 of 3 document, and only then', () => {
  const nda = rate('nda', clean);
  assert.ok(nda.before_you_use!.some((c) => /exact legal name/.test(c)));
  for (const kind of KIND_IDS) {
    const r = rate(kind, clean);
    assert.equal(Boolean(r.before_you_use), r.rating === 3, kind);
  }
});

test('carries several rated documents into one brief, lowest first', async () => {
  const rows: InquiryRow[] = [];
  const { call } = await connect(async (row) => { rows.push(row); });
  const sent = await call('send_inquiry', {
    ...inquiry, timeline: 'weeks', summary: 'Wants two documents looked at before a meeting.',
    document_ratings: [
      { name: 'Mutual NDA, Dec 2026', kind: 'nda', answers: clean },
      { name: 'Office lease, Dec 2026', kind: 'lease', answers: clean },
    ],
  });
  assert.equal(sent.error, false, sent.text);
  assert.match(rows[0].summary, /SAVI RATING: 1 of 3 overall, Hand it to Jonathan\nMutual NDA, Dec 2026: 3 of 3[\s\S]*Office lease, Dec 2026: 1 of 3/);
  const six = Array.from({ length: 6 }, (_, i) => ({ name: `Doc ${i + 1}`, kind: 'nda', answers: clean }));
  assert.equal((await call('send_inquiry', { ...inquiry, document_ratings: six })).error, true);
});
