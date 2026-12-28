import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const stats = read('summary.json');
const sources = read('sources.json');
const {categories, types, capabilities, designRoles, designDecisions} = read('taxonomy.json');
const urls = read('review/urls.json').results;
const repos = read('review/repositories.json').results;
const separate = read('review/separate.json');
const products = Object.keys(categories).flatMap(category => {
  const list = read('products/' + category + '.json');
  assert.equal(list.length, stats.byCategory[category]);
  for (const p of list) {
    assert.equal(p.category, category);
    assert.equal(p.status, p.designReview ? 'identified' : 'candidate');
    if (['product_design', 'graphic_design'].includes(p.category)) assert.ok(p.designReview);
    if (p.designReview) {
      const {role, decision, sources, checkedAt} = p.designReview;
      assert.ok(p.type && p.capabilities.length);
      assert.ok(p.capabilities.every(c => c.checkedAt === checkedAt));
      assert.equal(new Set(p.capabilities.map(c => c.capability)).size, p.capabilities.length);
      for (const alias of p.aliases ?? []) assert.ok(alias.trim());
      assert.ok(Object.hasOwn(designRoles, role) && Object.hasOwn(designDecisions, decision));
      const origin = role.startsWith('g_') ? 'graphic_design' : 'product_design';
      if (['core', 'specialist', 'reserve'].includes(decision)) assert.equal(category, origin);
      if (decision === 'related') assert.notEqual(category, origin);
      const ai = p.capabilities.filter(c => c.capability.startsWith('ai_'));
      if (['core', 'specialist'].includes(decision)) {
        assert.ok(ai.length && sources.ai, 'Missing AI evidence for ' + p.id);
      }
      if (decision === 'hold') assert.equal(ai.length, 0);
      for (const c of ai) assert.equal(c.source, sources.ai);
      assert.equal(Boolean(sources.ai), ai.length > 0);
      if (role === 'handoff') assert.ok(p.secondaryCategories.includes('product_design'));
      assert.ok(p.secondaryCategories.every(id => id !== category && Object.hasOwn(categories, id)));
      assert.equal(new Set(p.secondaryCategories).size, p.secondaryCategories.length);
      assert.ok(sources.features && sources.plans);
      for (const uri of Object.values(sources)) {
        const url = new URL(uri);
        assert.equal(url.protocol, 'https:');
        assert.ok(!url.username && !url.password);
      }
      assert.match(checkedAt, /^\d{4}-\d{2}-\d{2}$/);
      for (const field of ['output', 'controls', 'handoff', 'access', 'limits']) {
        assert.ok(p.designReview[field]?.trim());
      }
    }
    assert.ok(p.type === null || Object.hasOwn(types, p.type));
    assert.ok(!p.flags.includes('repository_archived'));
    assert.ok(!p.refs.some(r => r.lifecycle === 'discontinued'));
    for (const c of p.capabilities ?? []) {
      assert.ok(Object.hasOwn(capabilities, c.capability));
      assert.equal(c.status, 'documented');
      assert.ok(c.source.startsWith('https://'));
    }
  }
  return list;
});
const all = products.concat(separate);
const unique = values => assert.equal(new Set(values).size, values.length);
unique(all.map(x => x.id));
unique(products.flatMap(x => [x.name, ...(x.aliases ?? [])]).map(name => name.toLowerCase().replace(/[^a-z0-9]/g, '')));
unique(products.map(x => x.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')));
const refs = all.flatMap(x => x.refs);
const official = refs.filter(ref => ref.source === 'official').map(ref => ref.url);
unique(sources.official.urls);
assert.deepEqual(official.sort(), [...sources.official.urls].sort());
unique(refs.map(x => x.source + '/' + x.key));
assert.equal(stats.sourceRows, refs.length + stats.excludedBeforeGrouping);
assert.equal(stats.sourceRows - stats.excludedBeforeGrouping - stats.grouped - separate.length, products.length);
assert.ok(refs.every(x => Object.hasOwn(stats.inputs, x.source)));
for (const [source, count] of Object.entries(stats.inputs)) {
  assert.equal(refs.filter(r => r.source === source).length, count);
}
for (const row of all) {
  assert.ok(row.refs.length && row.name && row.id);
  for (const url of [row.url, ...row.refs.map(r => r.url).filter(Boolean)]) {
    const target = new URL(url);
    assert.ok(/^https?:$/.test(target.protocol) && !target.username && !target.password);
    assert.ok(urls[url] && (urls[url].http || urls[url].curlError));
  }
  for (const repo of row.repositories ?? []) assert.ok(repos[repo]);
}
assert.equal(stats.grouped, refs.length - all.length);
assert.equal(stats.products, products.length);
for (const [status, count] of Object.entries(stats.byStatus)) {
  assert.equal(products.filter(x => x.status === status).length, count);
}
for (const key of Object.keys(designDecisions)) {
  assert.equal(products.filter(x => x.designReview?.decision === key).length, stats.designDecisions[key]);
}
assert.equal(products.filter(x => x.designReview).length, stats.byStatus.identified);
assert.equal(stats.checkedUrls, Object.keys(urls).length);
assert.equal(stats.primaryHttp200, products.filter(p => urls[p.url].http === 200).length);
assert.equal(stats.flagged, products.filter(p => p.flags.length).length);
for (const [key, count] of Object.entries(stats.separate)) assert.equal(separate.filter(x => x.reason === key).length, count);
for (const [key, count] of Object.entries(stats.byRule)) assert.equal(products.filter(x => x.rule === key).length, count);
for (const category of Object.keys(categories)) {
  const selected = products.filter(p => p.category === category && ['core', 'specialist'].includes(p.designReview?.decision));
  assert.ok(selected.length <= 100, 'Selection too large for ' + category);
  assert.ok(selected.every(p => p.status === 'identified' && p.designReview.sources.ai));
}
const providers = read('models/provider-ids.json');
unique(providers.map(p => p.provider));
assert.equal(providers.length, stats.providers);
for (const p of providers) unique(p.ids);
const ids = providers.flatMap(p => p.ids);
assert.equal(ids.length, stats.offers);
assert.equal(new Set(ids).size, stats.distinctIdStrings);
const discovery = read('../flows/discovery.json');
assert.equal(discovery.status, 'unverified');
unique(discovery.references.map(r => r.id));
for (const r of discovery.references) {
  assert.equal(r.url, 'https://n8n.io/workflows/' + r.id + '/');
  assert.ok(Number.isInteger(r.views) && r.views >= 0);
}
console.log('OK', {inputs: refs.length, products: products.length, ...stats.byStatus, separate: separate.length,
  urls: Object.keys(urls).length, providers: providers.length, templates: discovery.references.length});
