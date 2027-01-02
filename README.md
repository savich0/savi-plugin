# Savi

An agent that collects context for the law practice of Jonathan G. Savich, packaged as a Claude plugin marketplace and an MCP connector. Clients: start with [the plugin's own page](plugin/README.md), which covers what Savi does, how to install it, and what it sends.

**Status: built, still experimental.** Keep this in step with the website and the plugin's own page.

## What is here

```
.claude-plugin/marketplace.json   the marketplace a client adds: savich0/savi-plugin
plugin/                           the plugin: six skills and the connector's address
server/supabase/functions/savi/   the connector, a Supabase Edge Function
  practice.ts                     facts about the practice and what to gather. Edit here
  rating.ts                       the document rating: kinds, questions and levels. Edit here
  server.ts                       the four tools and their checks
tools/ground-rules.md             the rules every skill carries. Edit here
tools/build.mjs                   copies both into the plugin
PRIVACY.md                        the privacy notice the plugin links to
```

## How it is meant to work

**Savi collects context, then decides.** It asks what is going on, one question at a time. If the person only needs to understand a document or get organized, it helps with that. Otherwise it hands Jonathan a brief: names for the conflict check, then what they want, facts with sources, documents, dates and open questions. The person reads the exact text before anything is sent.

**Savi rates documents.** Like a three-bar meter: 3 of 3 means people usually use this kind of document on their own once the names, dates and amounts are right; 2 means have Jonathan review it first; 1 means hand it to Jonathan. The kind of document sets the starting level, and each of eight yes-or-no questions (a dispute, a close or passed date, money already moved, changing an existing agreement, more than two sides, changed or custom terms, gaps, an unclear signer) can only lower it. "Unsure" counts as yes, and a kind Savi cannot place starts at 1. The rules are in `rating.ts`, not in a model, so the same answers always give the same rating. Inside Claude, the `rate-document` skill reads the document, answers what the text settles with the section behind it, and asks the person the rest; it then shows what pulled the rating down, what the person can fix to raise it, and a checklist before using a 3-of-3 document. It can rate a folder, one document at a time. No document text reaches the connector. If rated documents go to Jonathan, the connector works each rating out again and puts them in the brief under SAVI RATING, up to five. Which kinds start where is Jonathan's call: change `level` in `rating.ts` and rebuild.

**Planned, not built:** for simple matters, a first draft from Jonathan's own baseline. Until Jonathan decides how that works, Savi drafts nothing, and every place that mentions it says it is not available yet.

**Disputes stay short.** For a lawsuit, an investigation or a claim against the government, the connector refuses facts and takes only names, documents and dates. An account written before the conflict check can hurt the client and can disqualify Jonathan.

**Everything else stays with the client.** Explaining a document, building a matter file and preparing for a call all happen in the client's own Claude. Nothing from them reaches the connector.

**The connector has no special access.** It writes to the website's `intake_submissions` table with the public key and the same database rules as the website form, so it can add a brief and cannot read one. The whole brief goes in the `summary` column, which holds 3,000 characters. New briefs appear in the site's admin page and trigger the usual email. Their "heard about me" field starts with "Savi for Claude".

**Everything here is public.** Never add client names, deal terms, or material from another firm.

## Change it

Requires Node 22.18 or later.

```bash
cd server && npm install
npm run build    # after editing practice.ts, rating.ts or ground-rules.md
npm test         # the connector, the generated files, and the plugin's own checks
```

Raise `version` in `plugin/.claude-plugin/plugin.json` with every release, or installed copies will not update.

## Deploy the connector

From `server/`, with the Supabase CLI signed in:

```bash
npx supabase functions deploy savi --project-ref mucifouwtigejpgrtxdr --no-verify-jwt
```

JWT verification is off because Claude connects without a Supabase account. If the address ever changes, update `plugin/.mcp.json` and `plugin/README.md`.
