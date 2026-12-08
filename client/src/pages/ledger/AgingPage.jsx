import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';

const BUCKET_LABELS = [
  ['not_due', 'Not yet due'],
  ['0_30', '0–30 days overdue'],
  ['31_60', '31–60 days'],
  ['61_90', '61–90 days'],
  ['90_plus', '90+ days'],
];

export default function AgingPage() {
  const { businessId } = useParams();
  const [type, setType] = useState('receivable');
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    ledger.aging(businessId, { type, as_of: asOf })
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [businessId, type, asOf]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold">Aging analysis</h1>
        <div className="flex gap-3 text-sm">
          <div className="flex overflow-hidden rounded-md border">
            {[['receivable', 'Receivables'], ['payable', 'Payables']].map(([v, label]) => (
              <button key={v} onClick={() => setType(v)}
                className={`px-3 py-2 ${type === v ? 'bg-emerald-600 text-white' : 'bg-white hover:bg-slate-100'}`}>
                {label}
              </button>
            ))}
          </div>
          <label>
            <span className="sr-only">As of</span>
            <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="rounded-md border px-2 py-2" />
          </label>
        </div>
      </div>
      <AlertBox>{error}</AlertBox>
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
            {BUCKET_LABELS.map(([k, label]) => (
              <div key={k} className="rounded-lg bg-white p-3 shadow">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="mt-1 font-semibold"><Money value={data.buckets[k]} /></div>
              </div>
            ))}
            <div className="rounded-lg bg-emerald-50 p-3 shadow">
              <div className="text-xs text-slate-600">Total</div>
              <div className="mt-1 font-semibold"><Money value={data.total} /></div>
            </div>
          </div>

          <section>
            <h2 className="mb-2 font-semibold">By {type === 'receivable' ? 'customer' : 'supplier'}</h2>
            <div className="overflow-x-auto rounded-lg bg-white shadow">
              <table className="w-full text-sm">
                <thead className="bg-slate-100 text-left"><tr>
                  <th className="p-2">Name</th><th className="p-2 text-right">Total</th>
                  <th className="p-2 text-right">Oldest (days overdue)</th>
                </tr></thead>
                <tbody>
                  {data.parties.map((p) => (
                    <tr key={p.party_id} className="border-t">
                      <td className="p-2">{p.party_name}</td>
                      <td className="p-2 text-right"><Money value={p.total} /></td>
                      <td className="p-2 text-right">{p.oldest_days_overdue < 0 ? 'not due' : p.oldest_days_overdue}</td>
                    </tr>
                  ))}
                  {data.parties.length === 0 && <tr><td colSpan={3} className="p-3 text-slate-500">Nothing outstanding.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
