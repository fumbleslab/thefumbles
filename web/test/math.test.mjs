import test from 'node:test';
import assert from 'node:assert/strict';
import { groupError, MILESTONES } from '../src/math.js';
import { traits, fumbleSVG } from '../src/fumble.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test('majority vote matches the closed form for 3', () => {
  for (const p of [0.01, 0.1, 0.3]) near(groupError(3, p), 3 * p * p * (1 - p) + p ** 3);
});
test('edges', () => {
  assert.equal(groupError(17, 0), 0);
  assert.equal(groupError(17, 1), 1);
  near(groupError(1, 0.2), 0.2);
  near(groupError(4, 0.2), groupError(3, 0.2));
  near(groupError(101, 0.5), 0.5);
});
test('more members help below 50%, hurt above', () => {
  assert.ok(groupError(49, 0.1) < groupError(17, 0.1));
  assert.ok(groupError(49, 0.6) > groupError(17, 0.6));
});
test('surface code sizes are 2d^2-1, gross code is 144+144', () => {
  assert.deepEqual(MILESTONES.map((m) => m.n), [2 * 9 - 1, 2 * 25 - 1, 2 * 49 - 1, 288]);
});
test('same address, same Fumble, any letter case', () => {
  const a = '0xAbCdEf0000000000000000000000000000000001';
  assert.deepEqual(traits(a), traits(a.toLowerCase()));
  assert.match(fumbleSVG(a), /^<svg/);
  assert.doesNotMatch(fumbleSVG(a, { state: 'wrong' }), /undefined|NaN/);
});
