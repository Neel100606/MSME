import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createBusiness } from '../api/businesses';
import { errorMessage } from '../api/client';
import { useBusiness } from '../context/BusinessContext';
import FormField from '../components/FormField';
import AlertBox from '../components/AlertBox';
import { formatINR } from '../lib/format';

export default function BusinessesPage() {
  const { businesses, loaded, refresh, selectBusiness } = useBusiness();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', gstin: '', business_type: '', opening_cash_balance: '0' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onCreate(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const biz = await createBusiness({
        name: form.name,
        gstin: form.gstin || null,
        business_type: form.business_type || null,
        opening_cash_balance: Number(form.opening_cash_balance) || 0,
      });
      await refresh();
      selectBusiness(biz.id);
      navigate(`/b/${biz.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not create business'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h1 className="mb-3 text-xl font-semibold">Your businesses</h1>
        {!loaded && <p className="text-slate-500">Loading…</p>}
        {loaded && businesses.length === 0 && (
          <p className="text-slate-600">No businesses yet. Create your first one.</p>
        )}
        <ul className="space-y-2">
          {businesses.map((b) => (
            <li key={b.id} className="rounded-lg border bg-white p-4">
              <Link to={`/b/${b.id}`} onClick={() => selectBusiness(b.id)} className="font-medium text-emerald-700 hover:underline">
                {b.name}
              </Link>
              <div className="text-sm text-slate-500">
                {b.business_type || 'Business'} · Opening cash {formatINR(b.opening_cash_balance)}
                {b.gstin ? ` · GSTIN ${b.gstin}` : ''}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={onCreate} className="space-y-4 rounded-lg bg-white p-6 shadow">
        <h2 className="text-lg font-semibold">Add a business</h2>
        <AlertBox>{error}</AlertBox>
        <FormField label="Business name" id="biz-name" required value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <FormField label="GSTIN (optional)" id="biz-gstin" value={form.gstin}
          onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} />
        <FormField label="Business type (optional)" id="biz-type" value={form.business_type}
          onChange={(e) => setForm({ ...form, business_type: e.target.value })} />
        <FormField label="Opening cash balance (₹)" id="biz-cash" type="number" step="0.01"
          value={form.opening_cash_balance}
          onChange={(e) => setForm({ ...form, opening_cash_balance: e.target.value })} />
        <button disabled={busy}
          className="w-full rounded-md bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? 'Saving…' : 'Create business'}
        </button>
      </form>
    </div>
  );
}
