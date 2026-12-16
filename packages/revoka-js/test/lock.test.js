import { test } from 'node:test';
import assert from 'node:assert/strict';

// TODO (Day 2): replace todo tests with real ones as you implement src/lock.js
test('signs and verifies a confirmed intent', { todo: true }, () => {});
test('rejects an intent without user confirmation', { todo: true }, () => {});
test('rejects a lock for the wrong site (aud)', { todo: true }, () => {});
test('rejects an expired lock', { todo: true }, () => {});
test('rejects a replayed jti', { todo: true }, () => {});
test('sanity', () => assert.equal(1 + 1, 2));
