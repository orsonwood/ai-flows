import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const stats = read('summary.json');
const {categories, types, capabilities} = read('taxonomy.json');
const urls = read('review/urls.json').results;
const repos = read('review/repositories.json').results;
const separate = read('review/separate.json');
const products = Object.keys(categories).flatMap(category => {
  const list = read('products/' + category + '.json');
  assert.equal(list.length, stats.byCategory[category]);
  for (const p of list) {
    assert.equal(p.category, category);
    assert.equal(p.status, 'candidate');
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
unique(products.map(x => x.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
unique(products.map(x => x.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')));
const refs = all.flatMap(x => x.refs);
unique(refs.map(x => x.source + '/' + x.key));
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
assert.equal(stats.checkedUrls, Object.keys(urls).length);
assert.equal(stats.primaryHttp200, products.filter(p => urls[p.url].http === 200).length);
assert.equal(stats.flagged, products.filter(p => p.flags.length).length);
for (const [key, count] of Object.entries(stats.separate)) assert.equal(separate.filter(x => x.reason === key).length, count);
for (const [key, count] of Object.entries(stats.byRule)) assert.equal(products.filter(x => x.rule === key).length, count);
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
console.log('OK', {inputs: refs.length, candidates: products.length, separate: separate.length,
  urls: Object.keys(urls).length, providers: providers.length, templates: discovery.references.length});
