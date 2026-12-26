# Savi

Savi works inside your own Claude. It explains legal documents in plain English, helps you organize a matter, and gets you ready for a call. When you need a lawyer, it asks what is going on, organizes the answers, and hands Jonathan G. Savich a brief when you say so. You explain your matter once, and Jonathan starts with the facts.

## How it works

1. **Savi collects the context.** One short question at a time: who is involved, what you want, what is on paper, and what is still open.
2. **Savi decides what happens next.** If you only need to understand a document or get organized, it helps you do that. If you need a lawyer, it goes to Jonathan.
3. **Jonathan gets the brief.** You read it word for word first, and nothing is sent until you say yes.

**Planned, not available yet:** for simple matters, Savi will be able to give you a first draft from Jonathan's own baseline. Today Savi does not draft legal documents, and anything that needs a lawyer goes to Jonathan.

## What you can ask for

| Ask for | What you get |
| --- | --- |
| "I need Jonathan's help with a supply agreement" | A few questions, then a brief for Jonathan, shown to you word for word and sent only after you say yes |
| "Explain this lease to me" | What it says in plain English, section by section, with questions to ask a lawyer |
| "Help me get my papers in order" | A matter file with the people, documents, dates and open questions, which you keep |
| "I have a call with Jonathan on Thursday" | A one-page brief with your key facts, dates and questions |
| "What does Jonathan handle?" | Plain facts about the practice and how an engagement starts |

You can also pick one yourself. Type `/` and choose `start-a-matter`, `explain-document`, `organize-matter`, `prepare-for-call` or `about-the-practice`.

## Install

**In the Claude app** (web or desktop)

1. Open **Customize**, then **Plugins**.
2. Select **Add**, then **Add marketplace**, and enter `savich0/savi-plugin`.
3. Select **Savi** and add it.
4. Open Savi's **Connectors** tab and add the Savi connector. This is what lets Savi send your brief. Everything else works without it.

**In Claude Code**

```
/plugin marketplace add savich0/savi-plugin
/plugin install savi@savi-client
```

**Connector only**

If you cannot add plugins, open **Customize**, then **Connectors**, select **Add custom connector**, and enter:

```
https://mucifouwtigejpgrtxdr.supabase.co/functions/v1/savi
```

It needs no sign-in. Savi can collect your context and send a brief, without the document and matter tools.

On a Team or Enterprise plan, an owner of your organization may need to add the plugin or connector for you.

## What is sent, and what is not

- **Sent, only when you approve it:** your name, email and phone, whether you are writing for a business and its name, the state, the kind of matter, the timing, the other people involved, how you heard about Jonathan, a short summary, and the context you approved: what you want, key facts, the names of documents, dates and open questions. It goes to the same private inbox as the form on Jonathan's website.
- **Not sent to Jonathan:** your documents, your matter file, your call brief, and the rest of your conversation.
- **Do not include:** Social Security, bank or card numbers, passwords or medical details. The connector refuses a brief that appears to contain a Social Security or card number.
- **In a dispute,** Savi sends only names, documents and dates. Save the story for your call with Jonathan.
- Savi runs no programs on your computer and has no analytics.

Your conversation itself is handled by Anthropic under the terms of your Claude account. See the [privacy notice](https://github.com/savich0/savi-plugin/blob/main/PRIVACY.md).

## Please read

- Savi is not a lawyer and does not give legal advice. It can make mistakes, so check anything important against the document itself.
- Using Savi or sending a brief does not create an attorney-client relationship. One begins only after a conflict check and a signed engagement letter.
- What you type to an AI assistant may not be protected by attorney-client privilege. Keep confidential details for your conversation with Jonathan.
- If you have a court date or a response deadline close by, do not wait for a reply. Contact a lawyer directly.

**Attorney advertising.** Jonathan G. Savich is responsible for this content. Licensed to practice law in Texas only. Not certified by the Texas Board of Legal Specialization.

## Help

If Savi says the connector is not connected, add it from the plugin's **Connectors** tab, or run `/mcp` in Claude Code. If it still does not work, use the [inquiry form](https://savich0.github.io/github.io/work-with-me.html).
