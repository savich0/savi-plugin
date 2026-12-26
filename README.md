# Savi

The client assistant for the law practice of Jonathan G. Savich, packaged as a Claude plugin marketplace and an MCP connector. Clients: start with [the plugin's own page](plugin/README.md), which covers what Savi does, how to install it, and what it sends.

## What is here

```
.claude-plugin/marketplace.json   the marketplace a client adds: savich0/savi-plugin
plugin/                           the plugin: five skills and the connector's address
server/supabase/functions/savi/   the connector, a Supabase Edge Function
  practice.ts                     facts about the practice and what to gather. Edit here
  server.ts                       the three tools and their checks
tools/ground-rules.md             the rules every skill carries. Edit here
tools/build.mjs                   copies both into the plugin
PRIVACY.md                        the privacy notice the plugin links to
```

## How it is meant to work

**The inquiry is short on purpose.** Savi collects what a conflict check needs and stops. It does not run a full interview before Jonathan knows who is on the other side. The person sees every field and approves it before anything is sent.

**Everything else stays with the client.** Explaining a document, building a matter file and preparing for a call all happen in the client's own Claude. Nothing from them reaches the connector.

**The connector has no special access.** It writes to the website's `intake_submissions` table with the public key and the same database rules as the website form, so it can add an inquiry and cannot read one. New inquiries appear in the site's admin page and trigger the usual email. Their "heard about me" field starts with "Savi for Claude".

**Everything here is public.** Never add client names, deal terms, or material from another firm.

## Change it

Requires Node 22.18 or later.

```bash
cd server && npm install
npm run build    # after editing practice.ts or ground-rules.md
npm test         # the connector, the generated files, and the plugin's own checks
```

Raise `version` in `plugin/.claude-plugin/plugin.json` with every release, or installed copies will not update.

## Deploy the connector

From `server/`, with the Supabase CLI signed in:

```bash
npx supabase functions deploy savi --project-ref mucifouwtigejpgrtxdr --no-verify-jwt
```

JWT verification is off because Claude connects without a Supabase account. If the address ever changes, update `plugin/.mcp.json` and `plugin/README.md`.
