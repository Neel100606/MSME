import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ml } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';
import { formatINR } from '../../lib/format';

/** Two lines: committed (known items only) and run-rate (adds average daily sales). */
function ForecastChart({ points, safe }) {
  if (!points?.length) return null;
  const W = 720; const H = 220; const pad = 40;
  const values = points.flatMap((p) => [p.committed_balance, p.run_rate_low, p.run_rate_high, safe]);
  const min = Math.min(...values); const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i) => pad + (i / Math.max(1, points.length - 1)) * (W - pad - 8);
  const y = (v) => H - 20 - ((v - min) / span) * (H - 40);
  const line = (key) => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const band = `${points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.run_rate_high).toFixed(1)}`).join(' ')} ${
    points.slice().reverse().map((p, i) => `L${x(points.length - 1 - i).toFixed(1)},${y(p.run_rate_low).toFixed(1)}`).join(' ')} Z`;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Projected cash balance">
        <path d={band} fill="#a7f3d0" opacity="0.5" />
        <line x1={pad} x2={W} y1={y(safe)} y2={y(safe)} stroke="#e11d48" strokeDasharray="4 4" />
        <path d={line('run_rate_balance')} fill="none" stroke="#059669" strokeWidth="2" />
        <path d={line('committed_balance')} fill="none" stroke="#0f172a" strokeWidth="2" />
        <text x={4} y={y(min) + 4} fontSize="10" fill="#64748b">{Math.round(min / 1000)}k</text>
        <text x={4} y={y(max) + 4} fontSize="10" fill="#64748b">{Math.round(max / 1000)}k</text>
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
        <span><span className="mr-1 inline-block h-2 w-3 bg-slate-900" />Committed (known items only)</span>
        <span><span className="mr-1 inline-block h-2 w-3 bg-emerald-600" />Run-rate scenario</span>
        <span><span className="mr-1 inline-block h-2 w-3 bg-emerald-200" />Run-rate range</span>
        <span><span className="mr-1 inline-block h-2 w-3 border-t-2 border-dashed border-rose-600" />Safe threshold</span>
      </figcaption>
    </figure>
  );
}

export default function InsightsPage() {
  const { businessId } = useParams();
  const [horizon, setHorizon] = useState(30);
  const [fc, setFc] = useState(null);
  const [risk, setRisk] = useState([]);
  const [anom, setAnom] = useState(null);
  const [available, setAvailable] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { ml.status(businessId).then((s) => setAvailable(s.available)).catch(() => setAvailable(false)); }, [businessId]);

  useEffect(() => {
    setError('');
    ml.cashForecast(businessId, horizon).then(setFc).catch((e) => setError(errorMessage(e)));
  }, [businessId, horizon]);

  async function loadRisk() {
    setBusy(true);
    try { setRisk(await ml.customerRisk(businessId)); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  }

  async function runAnomalies() {
    setBusy(true);
    try { setAnom(await ml.expenseAnomalies(businessId)); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  }

  useEffect(() => { loadRisk(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [businessId]);

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Insights & forecasts</h1>
      {available === false && <AlertBox>The AI service is offline. Forecasts and risk scores are unavailable.</AlertBox>}
      <AlertBox>{error}</AlertBox>

      <section className="space-y-4 rounded-lg bg-white p-5 shadow">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Cash-flow forecast</h2>
          <div className="flex overflow-hidden rounded-md border text-sm">
            {[7, 30, 90].map((h) => (
              <button key={h} onClick={() => setHorizon(h)}
                className={`px-3 py-1 ${horizon === h ? 'bg-emerald-600 text-white' : 'bg-white hover:bg-slate-100'}`}>{h} days</button>
            ))}
          </div>
        </div>
        {fc && (
          <>
            <p className="text-sm text-slate-600">
              Today's balance: <strong><Money value={fc.opening_balance} /></strong>.{' '}
              Predicted (not actual) figures below.
            </p>
            {fc.shortage ? (
              <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                <strong>Shortage warning:</strong> the committed balance falls to{' '}
                <Money value={fc.shortage.projected_balance} /> on {fc.shortage.first_day} ({fc.shortage.days_from_now} days from now).
                <ul className="ml-5 mt-1 list-disc">
                  {fc.shortage.suggested_actions.map((a) => <li key={a}>{a}</li>)}
                </ul>
              </div>
            ) : (
              <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">No shortage predicted in this window on committed items.</p>
            )}
            <ForecastChart points={fc.points} safe={0} />
            <div className="grid gap-3 text-xs text-slate-600 md:grid-cols-2">
              <div>
                <p className="font-medium text-slate-700">Built from</p>
                <p>{fc.basis.expected_collections} receivable(s) worth {formatINR(fc.basis.expected_collections_total)}, shifted by each customer's payment history.</p>
                <p>{fc.basis.scheduled_payments} supplier bill(s) worth {formatINR(fc.basis.scheduled_payments_total)}, on due date.</p>
                <p>Operating expenses: {formatINR(fc.basis.daily_expense_run_rate)} per day (90-day average).</p>
              </div>
              <div>
                <p className="font-medium text-slate-700">Caveats</p>
                <ul className="list-disc pl-4">{fc.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="space-y-3 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">Customer payment-delay risk</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500"><tr><th>Customer</th><th>Risk</th><th>Why</th></tr></thead>
          <tbody>
            {risk.map((r) => (
              <tr key={r.customer_id} className="border-t align-top">
                <td className="py-2">{r.name}</td>
                <td className="py-2">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${
                    r.risk_level === 'High' ? 'bg-rose-100 text-rose-800' : r.risk_level === 'Medium' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {r.risk_level}
                  </span>
                </td>
                <td className="py-2 text-slate-600">{r.reasons.join(' ')}</td>
              </tr>
            ))}
            {risk.length === 0 && <tr><td colSpan={3} className="py-3 text-slate-500">No customers yet.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="space-y-3 rounded-lg bg-white p-5 shadow">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Unusual expenses (for review)</h2>
          <button disabled={busy} onClick={runAnomalies} className="rounded-md border px-3 py-1 text-sm hover:bg-slate-100 disabled:opacity-60">
            {busy ? 'Checking…' : 'Run check'}
          </button>
        </div>
        {anom && (
          <>
            <p className="text-xs text-slate-500">Methods: {anom.methods.join(', ') || 'none'}. Flags are prompts to review, not findings of wrongdoing.</p>
            <ul className="divide-y text-sm">
              {anom.flags.map((f) => (
                <li key={f.expense_id} className="py-2">
                  <span className={`mr-2 rounded px-2 py-0.5 text-xs ${f.severity === 'high' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{f.severity}</span>
                  Expense #{f.expense_id}: {f.reasons.join(' ')}
                </li>
              ))}
              {anom.flags.length === 0 && <li className="py-2 text-slate-500">Nothing unusual found.</li>}
            </ul>
            {anom.category_spikes.map((s) => (
              <p key={s.category} className="text-sm text-amber-800">
                {s.category}: this month {formatINR(s.current_month_total)} vs usual {formatINR(s.prior_monthly_average)} ({s.ratio}×).
              </p>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
