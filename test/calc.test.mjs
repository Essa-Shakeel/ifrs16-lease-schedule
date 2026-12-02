import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lease, periodic, inputsFromRows } from '../js/calc.js';

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);
const base = { payment: 1000, freq: 'annual', periods: 3, timing: 'arrears', rate: 5, idc: 0, incentive: 0, restoration: 0 };

test('spec: 1000/yr arrears 3 years at 5% gives liability 2723.25', () => near(lease(base).liability, 2723.25));

test('arrears schedule by hand: interest 136.16, 92.97, 47.62; closing 1859.41, 952.38, 0', () => {
  const r = lease(base);
  assert.deepEqual(r.liab.map((x) => x.interest), [136.16, 92.97, 47.62]);
  assert.deepEqual(r.liab.map((x) => x.close), [1859.41, 952.38, 0]);
  near(r.totalInterest, 276.75);
});

// Hand-worked: payments 2 and 3 at ends of years 1 and 2: 1000/1.05 + 1000/1.05^2 = 952.38 + 907.03 = 1859.41.
// Payment 1 is paid at commencement, so it sits in ROU (1859.41 + 1000 = 2859.41, the annuity-due PV), not in the liability.
test('advance: liability 1859.41 (first payment excluded), ROU 2859.41, closing 952.38, 0, 0', () => {
  const r = lease({ ...base, timing: 'advance' });
  near(r.liability, 1859.41);
  near(r.rou, 2859.41);
  assert.deepEqual(r.liab.map((x) => x.interest), [92.97, 47.62, 0]);
  assert.deepEqual(r.liab.map((x) => x.close), [952.38, 0, 0]);
  assert.ok(r.journal.some((l) => l[0] === 0 && l[3] === 1000));
  near(r.journal.reduce((s, l) => s + l[2], 0), r.journal.reduce((s, l) => s + l[3], 0), 0.001);
});

test('ROU = liability + IDC + restoration - incentive, depreciated straight-line', () => {
  const r = lease({ ...base, idc: 100, incentive: 50, restoration: 30 });
  near(r.rou, 2803.25);
  assert.deepEqual(r.depn.map((x) => x.depreciation), [934.42, 934.42, 934.41]);
  assert.equal(r.depn[2].close, 0);
});

test('current / non-current split at end of year 1: 907.03 / 952.38', () => {
  const r = lease(base);
  near(r.yr1Close, 1859.41);
  near(r.current, 907.03);
  near(r.nonCurrent, 952.38);
});

test('periodic rate: 100% annual is 2^(1/12)-1 = 5.9463% monthly; 6.25% compounds back', () => {
  near(periodic(100, 12), 0.0594631, 1e-7);
  near((1 + periodic(6.25, 12)) ** 12, 1.0625, 1e-12);
});

test('Windsor office lease: liability about 250,400, ends at zero, interest = payments - liability', () => {
  const r = lease({ payment: 4850, freq: 'monthly', periods: 60, timing: 'arrears', rate: 6.25, idc: 3200, incentive: 5000, restoration: 0 });
  near(r.liability, 250400.14);
  near(r.rou, r.liability - 1800);
  assert.equal(r.liab.length, 60);
  assert.equal(r.liab[59].close, 0);
  near(r.totalInterest, 4850 * 60 - r.liability);
  near(r.liab[0].interest, r.liability * 0.00506483, 0.02);
});

test('zero rate: liability is simply payments added up, no interest', () => {
  const r = lease({ ...base, rate: 0 });
  near(r.liability, 3000);
  assert.equal(r.totalInterest, 0);
});

test('empty and negative input give zeros, no NaN', () => {
  const r = lease({ payment: -5, freq: 'monthly', periods: 0, rate: 5 });
  assert.equal(r.liability, 0);
  assert.equal(r.liab.length, 0);
  assert.equal(r.current, 0);
  assert.equal(r.journal.length, 0);
});

test('term shorter than a year: nothing is non-current', () => {
  const r = lease({ ...base, freq: 'monthly', periods: 6, rate: 0 });
  near(r.yr1Close, 0);
  near(r.nonCurrent, 0);
});

test('journal entries balance, commencement included', () => {
  const r = lease({ ...base, idc: 100, incentive: 50, restoration: 30 });
  near(r.journal.reduce((s, l) => s + l[2], 0), r.journal.reduce((s, l) => s + l[3], 0), 0.001);
});

test('quarterly, 12 payments of 100 at 0%: year 1 closes at 800, current 400, non-current 400', () => {
  const r = lease({ payment: 100, freq: 'quarterly', periods: 12, timing: 'arrears', rate: 0 });
  near(r.yr1Close, 800);
  near(r.current, 400);
  near(r.nonCurrent, 400);
});

test('import rows', () => {
  assert.deepEqual(inputsFromRows([['payment', '4,850'], ['freq', 'monthly'], ['timing', 'advance'], ['junk', '1']]), { payment: 4850, freq: 'monthly', timing: 'advance' });
});
