import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createSavi, type InquiryRow, privateNumber, SUMMARY_MAX } from '../supabase/functions/savi/server.ts';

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

test('offers three tools, and only one of them can write', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => [t.name, t.annotations?.readOnlyHint]), [
    ['about_the_practice', true], ['what_to_have_ready', true], ['send_inquiry', false],
  ]);
  assert.match(client.getInstructions() ?? '', /not a lawyer/);
});

test('describes the practice and what to have ready', async () => {
  const { call } = await connect();
  const about = await call('about_the_practice');
  assert.equal(about.data.licensed_in, 'Texas only');
  assert.equal(about.data.areas.length, 6);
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
    ['card number', { ...inquiry, other_parties: 'Card 4111 1111 1111 1111' }, /card number/],
  ];
  for (const [why, args, message] of refused) {
    const r = await call('send_inquiry', args);
    assert.equal(r.error, true, why);
    assert.match(r.text, message, why);
  }
  assert.equal(saved, 0);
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
