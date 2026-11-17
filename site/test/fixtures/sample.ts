import { strict as assert } from 'node:assert';

// #region outer
export function add(a: number, b: number): number {
  // #region inner
  const sum = a + b;
  // #endregion inner
  return sum;
}
// #endregion outer

assert.equal(add(1, 2), 3);
