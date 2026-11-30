// AirGuard Airlines (a fictional airline) is the default story. A fresh run shows it, no other pack's brand or finance wording leaks into it,
// and the three older packs still render their own brand.
import test from 'node:test';
import assert from 'node:assert/strict';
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

test('the default is the airlines pack: AirGuard Airlines, host airguard', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  assert.equal(DEFAULT_CAST, VERTICALS.airlines);
  assert.deepEqual([DEFAULT_CAST.castBrand, DEFAULT_CAST.castHost], ['AirGuard Airlines', 'airguard']);
  assert.equal(loadCast(null).castBrand, 'AirGuard Airlines');
  assert.equal(loadCast('/nonexistent').castHost, 'airguard');
});

test('a fresh run with no vertical shows AirGuard Airlines; an unknown vertical falls back to it; the older packs answer by id', async () => {
  await withServer(async (url) => {
    const fresh = await json(await get(url, '/api/story'));
    assert.equal(fresh.vertical, 'airlines'); assert.equal(fresh.cast.castBrand, 'AirGuard Airlines');
    assert.match(fresh.talkTrack[0].say + fresh.why.say, /AirGuard Airlines/);
    assert.deepEqual(fresh.verticals, ['finance', 'health', 'retail', 'airlines']);
    const state = await json(await get(url, '/api/state?mode=mock'));
    assert.equal(state.vertical, 'airlines');
    assert.equal((await json(await get(url, '/api/story?vertical=nope'))).cast.castBrand, 'AirGuard Airlines');
    for (const [id, brand] of [['finance', 'Fabrikam Bank'], ['health', 'Contoso Health'], ['retail', 'Northwind Retail']]) {
      const s = await json(await get(url, `/api/story?vertical=${id}`));
      assert.equal(s.cast.castBrand, brand, id); assert.equal(s.vertical, id);
      assert.ok(render(s.cast, id).includes(brand), `${id} renders its own brand`);
    }
  });
});

test('the page intro (shown above every tab) names the customer: AirGuard Airlines by default, each older pack its own brand', async () => {
  await withServer(async (url) => {
    const fresh = await json(await get(url, '/api/story'));
    assert.match(fresh.intro, /nobody knows what they reach\. AirGuard Airlines has agents in AWS, Google, Azure and three SaaS platforms\. The claim/);
    for (const [id, brand] of [['finance', 'Fabrikam Bank'], ['health', 'Contoso Health'], ['retail', 'Northwind Retail']]) {
      const intro = (await json(await get(url, `/api/story?vertical=${id}`))).intro;
      assert.ok(intro.includes(`${brand} has agents in AWS`), id);
      assert.ok(!/AirGuard|\{\{/.test(intro), id);
    }
  });
});

test('the airline run leaves no other pack\'s brand, host, person or finance wording anywhere in what it renders', () => {
  const text = render(DEFAULT_CAST, 'airlines');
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
