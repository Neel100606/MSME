import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, errorMessage } from '../../api/client';
import { downloadReport } from '../../api/ledger';
import AlertBox from '../../components/AlertBox';

const today = () => new Date().toISOString().slice(0, 10);

export default function ReportsPage() {
  const { businessId } = useParams();
  const [reports, setReports] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [asOf, setAsOf] = useState(today());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.get(`/businesses/${businessId}/reports`).then((r) => setReports(r.data.items)).catch((e) => setError(errorMessage(e)));
  }, [businessId]);

  const paramsFor = (key) => (key === 'customer-outstanding' || key === 'supplier-payables'
    ? { as_of: asOf }
    : { ...(from ? { from } : {}), ...(to ? { to } : {}) });

  async function download(key, format) {
    setError('');
    setBusy(`${key}-${format}`);
    try {
      await downloadReport(businessId, key, format, paramsFor(key));
    } catch (err) {
      setError(errorMessage(err, 'Download failed'));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Reports</h1>
      <AlertBox>{error}</AlertBox>
      <div className="flex flex-wrap gap-4 rounded-lg bg-white p-4 shadow text-sm">
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 rounded-md border px-2 py-1" /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 rounded-md border px-2 py-1" /></label>
        <label>Balances as of <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="ml-1 rounded-md border px-2 py-1" /></label>
      </div>
      <ul className="divide-y rounded-lg bg-white shadow">
        {reports.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="font-medium">{r.title}</span>
            <span className="flex gap-2 text-sm">
              {['csv', 'xlsx', 'pdf'].map((f) => (
                <button key={f} disabled={busy === `${r.key}-${f}`} onClick={() => download(r.key, f)}
                  className="rounded-md border px-3 py-1 hover:bg-slate-100 disabled:opacity-60">
                  {busy === `${r.key}-${f}` ? '…' : f.toUpperCase()}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
