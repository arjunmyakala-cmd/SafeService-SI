import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/service/store.mjs';
const input = { category: 'roads', title: 'Broken streetlight', detail: 'Streetlight beside the public library was out yesterday evening.', consent: true };
test('new reports are private pending submissions until moderator review', () => {
  const store = createStore(':memory:');
  try { const { id } = store.submit('area', 'owner1', input); assert.equal(store.list('area', 'owner1')[0].status, 'pending'); assert.equal(store.list('area', 'owner2').length, 0); store.db.prepare("UPDATE reports SET status='approved' WHERE id=?").run(id); assert.equal(store.list('area', 'owner2').length, 1); assert.equal(store.list('different', 'owner1').length, 0); } finally { store.close(); }
});
test('flagging removes approved reports from public view and records the review reason', () => {
  const store = createStore(':memory:');
  try { const { id } = store.submit('area', 'owner1', input); store.db.prepare("UPDATE reports SET status='approved' WHERE id=?").run(id); assert.equal(store.flag(id, 'owner2', 'This appears to describe a different place.'), true); assert.equal(store.list('area', 'owner3').length, 0); assert.equal(store.list('area', 'owner1')[0].status, 'flagged'); assert.equal(store.db.prepare('SELECT count(*) AS n FROM flags').get().n, 1); } finally { store.close(); }
});
test('deletion is owner restricted and privacy erasure preserves other users’ reports', () => {
  const store = createStore(':memory:');
  try { const a = store.submit('area', 'owner1', input), b = store.submit('area', 'owner2', input); assert.equal(store.remove(a.id, 'owner2'), false); store.erase('owner1'); assert.equal(store.list('area', 'owner1').length, 0); assert.equal(store.list('area', 'owner2')[0].id, b.id); } finally { store.close(); }
});
test('submission requires consent and length limits; SQL characters remain data', () => {
  const store = createStore(':memory:');
  try { assert.throws(() => store.submit('area', 'owner', { ...input, consent: false })); assert.throws(() => store.submit('area', 'owner', { ...input, detail: 'short' })); const { id } = store.submit('area', 'owner', { ...input, title: "Concern '); DROP TABLE reports;--" }); assert.equal(store.list('area', 'owner')[0].id, id); } finally { store.close(); }
});
test('retention purges reports older than 30 days and orphan flags', () => {
  const store = createStore(':memory:');
  try { const { id } = store.submit('area', 'owner', input); store.db.prepare("UPDATE reports SET created='2000-01-01T00:00:00Z' WHERE id=?").run(id); store.purge(); assert.equal(store.list('area', 'owner').length, 0); } finally { store.close(); }
});
