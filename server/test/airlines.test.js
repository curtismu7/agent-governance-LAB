// PingAir Airlines (a fictional airline) is the default story. A fresh run shows it, no other pack's brand or finance wording leaks into it,
// and the three older packs still render their own brand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AIRLINE, findRetiredNames } from '../src/brand/airlineBrand.js';
import { HELP_SECTIONS } from '../../web/src/helpContent.js';
import { DEFAULT_CAST, DEFAULT_VERTICAL, VERTICALS, loadCast, unfilled } from '../src/cast.js';
import { buildStory } from '../src/story.js';
import { MOCK_TABLE } from '../src/mockTable.js';
import { DIAGRAM_NAMES, buildDiagram } from '../src/diagramData.js';
import { Engine } from '../src/engine.js';
import { seedAgents } from '../src/catalog.js';
import { seedGateways } from '../src/gateway.js';
import { get, json, withServer } from './helpers.js';

// The rendered airline run: story, every Mock scenario, diagrams, the seeded agents and gateways, and a Live snapshot.
const render = (cast, vertical) => JSON.stringify([
  buildStory(cast, vertical), MOCK_TABLE.verticals[vertical], DIAGRAM_NAMES.map((n) => buildDiagram(cast, n)), seedAgents(cast), seedGateways(cast), new Engine(cast).snapshot(),
]);

test('the default is the airlines pack, with the shared airline name and host', () => {
  assert.equal(DEFAULT_VERTICAL, AIRLINE.vertical);
  assert.equal(DEFAULT_CAST, VERTICALS.airlines);
  assert.deepEqual([DEFAULT_CAST.castBrand, DEFAULT_CAST.castHost], [AIRLINE.name, AIRLINE.host]);
  assert.equal(loadCast(null).castBrand, AIRLINE.name);
  assert.equal(loadCast('/nonexistent').castHost, AIRLINE.host);
});

test('a fresh run with no vertical shows the shared airline; an unknown vertical falls back to it; the older packs answer by id', async () => {
  await withServer(async (url) => {
    const fresh = await json(await get(url, '/api/story'));
    assert.equal(fresh.vertical, AIRLINE.vertical); assert.equal(fresh.cast.castBrand, AIRLINE.name);
    assert.ok((fresh.talkTrack[0].say + fresh.why.say).includes(AIRLINE.name));
    assert.deepEqual(fresh.verticals, ['finance', 'health', 'retail', 'airlines']);
    const state = await json(await get(url, '/api/state?mode=mock'));
    assert.equal(state.vertical, AIRLINE.vertical);
    assert.equal((await json(await get(url, '/api/story?vertical=nope'))).cast.castBrand, AIRLINE.name);
    for (const [id, brand] of [['finance', 'Fabrikam Bank'], ['health', 'Contoso Health'], ['retail', 'Northwind Retail']]) {
      const s = await json(await get(url, `/api/story?vertical=${id}`));
      assert.equal(s.cast.castBrand, brand, id); assert.equal(s.vertical, id);
      assert.ok(render(s.cast, id).includes(brand), `${id} renders its own brand`);
    }
  });
});

test('the page intro (shown above every tab) names the shared airline by default, each older pack its own brand', async () => {
  await withServer(async (url) => {
    const fresh = await json(await get(url, '/api/story'));
    assert.ok(fresh.intro.includes(`nobody knows what they reach. ${AIRLINE.name} has agents in AWS, Google, Azure and three SaaS platforms. The claim`));
    for (const [id, brand] of [['finance', 'Fabrikam Bank'], ['health', 'Contoso Health'], ['retail', 'Northwind Retail']]) {
      const intro = (await json(await get(url, `/api/story?vertical=${id}`))).intro;
      assert.ok(intro.includes(`${brand} has agents in AWS`), id);
      assert.deepEqual(findRetiredNames(intro), [], id);
      assert.ok(!/\{\{/.test(intro), id);
    }
  });
});

test('the real airline run, rendered help and generated artifacts leave no retired name or other pack wording', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const generated = ['server/src/mockTable.json', 'docs/talk-track.md', 'content-pack.json', 'customer.config.example.json'].map((f) => fs.readFileSync(path.join(root, f), 'utf8'));
  const text = render(DEFAULT_CAST, 'airlines');
  assert.deepEqual(findRetiredNames(JSON.stringify([text, HELP_SECTIONS, generated])), []);
  assert.deepEqual(unfilled(text, DEFAULT_CAST), []);
  const mine = new Set(Object.values(DEFAULT_CAST));
  const others = Object.entries(VERTICALS).filter(([v]) => v !== 'airlines').flatMap(([, c]) => [c.castBrand, c.castHost, c.castAdmin, c.castAdmin2, c.castCustodian, c.castCustodian2, c.castCustodian3, c.castOutsider, c.castTeam]).filter((x) => !mine.has(x));
  const retired = ['Meridian Air', 'Skyline Air', 'Northwind', 'Contoso', 'Fabrikam', 'Harbor', 'Vellum', 'Tessera', 'Meridian Journeys', 'ledger', 'fraud', 'treasury', 'collections', 'pharmacy', 'patient', 'clinical', 'post-journal', 'send-statement', 'score-transaction'];
  for (const w of [...others, ...retired]) assert.ok(!new RegExp(`(?<![A-Za-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'i').test(text), `the airline run mentions ${w}`);
});

test('the airline pack: airline domains and the canonical people, all synthetic', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => DEFAULT_CAST[`castDomain${n}`]), ['reservations', 'loyalty', 'flight-ops', 'baggage', 'crew-scheduling', 'check-in']);
  assert.deepEqual([DEFAULT_CAST.castAdmin, DEFAULT_CAST.castCustodian, DEFAULT_CAST.castCustodian2], ['priya.nair', 'emma.hartley', 'noah.reyes']);
  const e = new Engine(DEFAULT_CAST);
  assert.ok(e.snapshot().agents.some((a) => a.name === 'reservations-assistant'));
  assert.ok(seedGateways(DEFAULT_CAST).some((g) => g.name === 'reservations-gateway' && g.pinnedEndpoint === null));
});

test("a colleague's saved old-brand override still wins until they remove it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agl-airline-brand-'));
  const file = path.join(dir, 'customer.config.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ cast: { brand: 'AirGuard Airlines' } }));
    assert.equal(loadCast(file).castBrand, 'AirGuard Airlines');
    fs.writeFileSync(file, JSON.stringify({ cast: { custodian: DEFAULT_CAST.castCustodian } }));
    assert.equal(loadCast(file).castBrand, AIRLINE.name);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
