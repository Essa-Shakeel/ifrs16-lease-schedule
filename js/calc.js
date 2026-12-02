// IFRS 16 lease maths. Pure functions, no DOM.
import { pv, round2 } from './fin.js';

export const FREQ = { monthly: 12, quarterly: 4, annual: 1 };
const MAX_PERIODS = 600;

/** Periodic rate from an effective annual rate (percent): (1 + r)^(1/f) - 1. */
export const periodic = (annualPct, f) => (1 + Math.max(0, Number(annualPct) || 0) / 100) ** (1 / f) - 1;

/**
 * Build liability and ROU schedules.
 * inp: {payment, freq, periods, timing:'arrears'|'advance', rate (%), idc, incentive, restoration}
 * Restoration is entered as an amount already at present value and booked as a provision (not unwound).
 */
export function lease(inp) {
  const f = FREQ[inp.freq] || 12;
  const n = Math.min(MAX_PERIODS, Math.max(0, Math.floor(Number(inp.periods) || 0)));
  const P = Math.max(0, Number(inp.payment) || 0);
  const idc = Math.max(0, Number(inp.idc) || 0);
  const incentive = Math.max(0, Number(inp.incentive) || 0);
  const restoration = Math.max(0, Number(inp.restoration) || 0);
  const due = inp.timing === 'advance' ? 1 : 0;
  const i = periodic(inp.rate, f);
  // IFRS 16.26: liability is the PV of payments not yet paid. In advance, payment 1 is paid at commencement
  // (credited to cash, added to the ROU asset), so the liability covers the remaining n-1 payments.
  const paidAtStart = n && due ? P : 0;
  const liability = n ? round2(round2(pv(i, n, P, 0, due)) - paidAtStart) : 0;
  const rou = round2(liability + paidAtStart + idc + restoration - incentive);

  const liab = [], depn = [];
  const m = n - due; // payments still to come after commencement; later rows are empty
  let open = liability, rouBal = rou;
  for (let k = 1; k <= n; k++) {
    const live = k <= m;
    // last payment: interest is the plug that takes the balance to exactly zero (clears cent rounding)
    const interest = !live ? 0 : k === m ? round2(P - open) : round2(open * i);
    const payment = live ? P : 0;
    const close = round2(open + interest - payment);
    const last = k === n;
    liab.push({ k, year: Math.ceil(k / f), open, interest, payment, close });
    open = close;
    const d = last ? rouBal : round2(rou / n);
    rouBal = round2(rouBal - d);
    depn.push({ k, year: Math.ceil(k / f), depreciation: d, close: rouBal });
  }
  const bal = (k) => (k >= n ? 0 : liab[k - 1].close);
  const yr1 = Math.min(f, n);
  const nonCurrent = n ? bal(yr1 + f) : 0;
  const current = n ? round2(bal(yr1) - nonCurrent) : 0;
  const totalInterest = round2(liab.reduce((s, r) => s + r.interest, 0));
  return {
    f, n, i, liability, rou, liab, depn, yr1Close: n ? bal(yr1) : 0, current, nonCurrent, totalInterest,
    journal: journal(liab, depn, liability, rou, idc, incentive, restoration, paidAtStart),
  };
}

/** Journal lines [period, account, debit, credit]. Period 0 is commencement. */
function journal(liab, depn, liability, rou, idc, incentive, restoration, paidAtStart) {
  const J = [];
  if (liab.length) {
    J.push([0, 'Right-of-use asset', rou, 0], [0, 'Cash (incentive received)', incentive, 0],
      [0, 'Lease liability', 0, liability], [0, 'Cash (first payment, in advance)', 0, paidAtStart],
      [0, 'Cash (initial direct costs)', 0, idc], [0, 'Restoration provision', 0, restoration]);
  }
  liab.forEach((r, x) => {
    J.push([r.k, 'Interest expense', r.interest, 0], [r.k, 'Lease liability', 0, r.interest],
      [r.k, 'Lease liability', r.payment, 0], [r.k, 'Cash', 0, r.payment],
      [r.k, 'Depreciation expense, ROU asset', depn[x].depreciation, 0], [r.k, 'Accumulated depreciation, ROU asset', 0, depn[x].depreciation]);
  });
  return J.filter((l) => l[2] || l[3]);
}

/** Turn key,value rows (from parseCSV) into inputs. Unknown keys are ignored. */
export function inputsFromRows(rows) {
  const out = {};
  const num = ['payment', 'periods', 'rate', 'idc', 'incentive', 'restoration'];
  for (const [k, v] of rows) {
    if (num.includes(k)) { const x = parseFloat(String(v).replace(/[$,\s]/g, '')); if (Number.isFinite(x)) out[k] = x; }
    else if (k === 'freq' && FREQ[v]) out.freq = v;
    else if (k === 'timing' && (v === 'advance' || v === 'arrears')) out.timing = v;
  }
  return out;
}
