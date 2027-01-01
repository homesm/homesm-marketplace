// The pattern subset of HomeSM's module for described devices, as the check
// reads it (lib/pattern.mjs): the same patterns refused, the same sizes and
// anchors as the module's own tests (crates/homesm-described/src/pattern.rs).

import assert from 'node:assert/strict';
import test from 'node:test';

import { MDNS_PROGRAM, announcedPattern, anchored, fixedStarts, parsePattern, programSize } from '../lib/pattern.mjs';

test('what the module does not support is refused', () => {
  for (const p of ['\\bword', '(?=x)', 'a**', '(', '[z-a]', 'a{1,500}', '[\\D]', '*a', '\\p{L}']) {
    assert.throws(() => parsePattern(p), undefined, p);
  }
  for (const p of ['^[A-Za-z0-9_-]+$', '^(on|off)$', '^\\d{1,3}(\\.\\d{1,3}){3}$', '^(?:a|b)*c$', 'x{', '^\\w+\\.local$']) {
    assert.doesNotThrow(() => parsePattern(p), p);
  }
});

test('anchored means every alternative, and an escaped $ is a character', () => {
  const a = (p) => anchored(parsePattern(p));
  assert.equal(a('^example-plug-[0-9a-f]{6}$'), true);
  assert.equal(a('^a$|^b$'), true);
  assert.equal(a('^(?:a|.*)$'), true);
  assert.equal(a('^example|.*$'), false);
  assert.equal(a('^a|b$'), false);
  assert.equal(a('^abc\\$'), false);
  assert.deepEqual(fixedStarts(parsePattern('^plug-[0-9]+$|^ep1$')), ['plug-', 'ep1']);
  assert.deepEqual(fixedStarts(parsePattern('^.*$')), ['']);
  assert.deepEqual(fixedStarts(parsePattern('^ab?c$')), ['a']);
});

test('a pattern over what a device announces is small', () => {
  assert.equal(programSize(parsePattern('^example-plug-[0-9a-f]{6}$')), 22);
  assert.ok(programSize(parsePattern('^a{100}$')) <= MDNS_PROGRAM);
  assert.match(announcedPattern('^a{100}b{100}$').problem, /too long/);
  assert.match(announcedPattern('^acme|.*$').problem, /anchored/);
  assert.deepEqual(announcedPattern('^acme-[0-9]+$').starts, ['acme-']);
});
