// UI wiring for IFRS 16 Lease Schedule.
import { $, money, num, pct, kpis, table, readForm, writeForm, onInput, parseCSV, toCSV, download, readFile, store, ready } from './ui.js';
import { lineChart } from './chart.js';
import { lease, inputsFromRows } from './calc.js';

const saved = store('ifrs16-lease-schedule');
const EXAMPLE = { payment: 4850, freq: 'monthly', periods: 60, timing: 'arrears', rate: 6.25, idc: 3200, incentive: 5000, restoration: 0 };
const BLANK = { payment: 0, freq: 'monthly', periods: 0, timing: 'arrears', rate: 0, idc: 0, incentive: 0, restoration: 0 };
const form = $('#inputs');
writeForm(form, saved.get(EXAMPLE));

const FREQ_WORD = { monthly: 'monthly', quarterly: 'quarterly', annual: 'annual' };

function render() {
  const inp = readForm(form);
  saved.set(inp);
  const r = lease(inp);

  kpis($('#kpis'), [
    { label: 'Lease liability at start', value: money(r.liability), tone: 'main' },
    { label: 'Right-of-use asset', value: money(r.rou) },
    { label: 'Periodic rate', value: pct(r.i, 4) },
    { label: 'Total interest', value: money(r.totalInterest) },
    { label: 'Current portion, end of year 1', value: money(r.current) },
    { label: 'Non-current portion', value: money(r.nonCurrent) },
  ]);

  $('#verdict').textContent = r.n
    ? `${num(r.n)} ${FREQ_WORD[inp.freq] || 'monthly'} payments of ${money(inp.payment)} discounted at ${pct(r.i, 4)} per period give a liability of ${money(r.liability)}. Interest over the term is ${money(r.totalInterest)}.`
    : 'Enter a payment and a term to build the schedules.';

  const periodLabel = (k) => `${k} (yr ${Math.ceil(k / r.f)})`;
  table($('#liab'), ['Period', 'Opening', 'Interest', 'Payment', 'Closing'],
    r.liab.map((x) => [periodLabel(x.k), money(x.open), money(x.interest), money(x.payment), money(x.close)]), { num: [1, 2, 3, 4], tall: true });
  table($('#rou'), ['Period', 'Depreciation', 'Closing ROU asset'],
    r.depn.map((x) => [periodLabel(x.k), money(x.depreciation), money(x.close)]), { num: [1, 2], tall: true });
  table($('#jnl'), ['Period', 'Account', 'Debit', 'Credit'],
    r.journal.filter((l) => l[0] <= 3).map((l) => [l[0] === 0 ? 'Start' : l[0], l[1], l[2] ? money(l[2]) : '', l[3] ? money(l[3]) : '']), { num: [2, 3] });
  table($('#split'), ['Item', 'Amount'], [
    ['Closing liability, end of year 1', money(r.yr1Close)],
    ['Current (repaid within the next 12 months)', money(r.current)],
    ['Non-current', money(r.nonCurrent)],
  ], { num: [1] });

  $('#next').textContent = r.n
    ? 'Agree the borrowing rate and term with your auditor, then post the commencement entry and export the CSV for the full journal set. Re-run the schedule if the term, payments or rate change.'
    : 'Load the example to see a worked Windsor office lease, or type your own terms.';

  lineChart($('#chart'), {
    labels: r.liab.map((x) => String(x.k)),
    series: [{ name: 'Lease liability', data: r.liab.map((x) => x.close) }, { name: 'ROU asset', data: r.depn.map((x) => x.close) }],
    y: (v) => money(v, 0),
  });
}

function csvOut() {
  const inp = readForm(form), r = lease(inp);
  const rows = Object.keys(EXAMPLE).map((k) => [k, inp[k]]);
  rows.push([], ['Liability schedule'], ['period', 'year', 'opening', 'interest', 'payment', 'closing']);
  r.liab.forEach((x) => rows.push([x.k, x.year, x.open.toFixed(2), x.interest.toFixed(2), x.payment.toFixed(2), x.close.toFixed(2)]));
  rows.push([], ['ROU schedule'], ['period', 'year', 'depreciation', 'closing']);
  r.depn.forEach((x) => rows.push([x.k, x.year, x.depreciation.toFixed(2), x.close.toFixed(2)]));
  rows.push([], ['Journal entries'], ['period (0 = start)', 'account', 'debit', 'credit']);
  r.journal.forEach((l) => rows.push([l[0], l[1], l[2].toFixed(2), l[3].toFixed(2)]));
  download('lease-schedule.csv', toCSV(rows));
}

function apply(text) {
  const got = inputsFromRows(parseCSV(text));
  writeForm(form, { ...readForm(form), ...got });
  render();
}

onInput(form, render);
$('#example').addEventListener('click', () => { writeForm(form, EXAMPLE); render(); });
$('#clear').addEventListener('click', () => { saved.clear(); writeForm(form, BLANK); $('#paste').value = ''; render(); });
$('#export').addEventListener('click', csvOut);
$('#apply').addEventListener('click', () => apply($('#paste').value));
$('#file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { const t = await readFile(f); $('#paste').value = t; apply(t); } });

render();
ready();
