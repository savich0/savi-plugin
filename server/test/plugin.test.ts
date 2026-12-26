import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const plugin = join(root, 'plugin');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});
const json = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));

test('the connector address works in the Claude app', () => {
  // The app does not ask for plugin settings, so an address that depends on one is ignored there.
  const { url } = json('plugin/.mcp.json').mcpServers.savi;
  assert.match(url, /^https:\/\/[^$]+$/);
  assert.equal(json('plugin/.claude-plugin/plugin.json').userConfig, undefined);
  assert.ok(readFileSync(join(plugin, 'README.md'), 'utf8').includes(url));
});

test('every skill has a name that matches its folder, a description that fits, and working links', () => {
  const skills = join(plugin, 'skills');
  const names = readdirSync(skills);
  for (const name of names) {
    const text = readFileSync(join(skills, name, 'SKILL.md'), 'utf8');
    assert.equal(text.match(/^name: (.+)$/m)?.[1], name);
    const description = text.match(/^description: (.+)$/m)?.[1] ?? '';
    assert.ok(description.length > 50 && description.length <= 1024, `${name}: ${description.length}`);
    for (const [, link] of text.matchAll(/\]\((references\/[^)]+)\)/g)) {
      assert.ok(existsSync(join(skills, name, link)), `${name} links to ${link}`);
    }
    for (const [, other] of text.matchAll(/`((?:start|explain|organize|prepare|about|rate)-[a-z-]+)`/g)) {
      assert.ok(names.includes(other), `${name} mentions ${other}`);
    }
  }
});

test('drafting is never described to clients without saying it is not available yet', () => {
  for (const file of files(plugin).filter((f) => f.endsWith('.md') || f.endsWith('.json'))) {
    for (const part of readFileSync(file, 'utf8').split(/\n+/)) {
      if (/first drafts?/i.test(part)) assert.match(part, /not available yet/i, `${file}: ${part}`);
    }
  }
});

test('nothing shipped to clients contains private material', () => {
  // FalloneSV is named once, in the practice facts, as it is on the website.
  const allowed = 'FalloneSV (Fallone, PLLC)';
  for (const file of files(plugin)) {
    const text = readFileSync(file, 'utf8').replaceAll(allowed, '');
    assert.doesNotMatch(text, /fallone|savi firm|dropbox|binder|service_role|sb_secret|eyJ[\w-]{20}/i, file);
  }
});

test('the rating rules the skills use match the connector', async () => {
  const { CONCERN_IDS, KIND_IDS } = await import('../supabase/functions/savi/rating.ts');
  const text = readFileSync(join(plugin, 'skills/rate-document/references/rating.md'), 'utf8');
  for (const id of [...KIND_IDS, ...CONCERN_IDS]) assert.ok(text.includes(`\`${id}\``), id);
});
