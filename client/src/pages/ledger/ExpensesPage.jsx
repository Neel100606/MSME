import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import FormField from '../../components/FormField';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';

const today = () => new Date().toISOString().slice(0, 10);

export default function ExpensesPage() {
  const { businessId } = useParams();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ category_id: '', amount: '', expense_date: today(), vendor: '', description: '' });

  const refresh = () => ledger.list(businessId, 'expenses').then(setItems).catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    refresh();
    ledger.list(businessId, 'expense-categories').then(setCategories);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [businessId]);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      await ledger.create(businessId, 'expenses', {
        category_id: Number(form.category_id),
        amount: Number(form.amount),
        expense_date: form.expense_date,
        vendor: form.vendor || null,
        description: form.description || null,
      });
      setForm({ ...form, amount: '', vendor: '', description: '' });
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h1 className="mb-3 text-xl font-semibold">Expenses</h1>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500"><tr><th>Date</th><th>Category</th><th>Vendor</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id} className="border-t">
                <td className="py-2">{e.expense_date}</td><td>{e.category_name}</td><td>{e.vendor || '—'}</td>
                <td className="text-right"><Money value={e.amount} /></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={4} className="py-3 text-slate-500">No expenses yet.</td></tr>}
          </tbody>
        </table>
      </section>
      <form onSubmit={onSubmit} className="space-y-3 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">Record expense</h2>
        <AlertBox>{error}</AlertBox>
        {categories.length === 0 && <p className="text-sm text-amber-700">Create an expense category first (Masters).</p>}
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Category</span>
          <select required className="mt-1 w-full rounded-md border px-3 py-2" value={form.category_id}
            onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
            <option value="">Select…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <FormField label="Amount (₹)" id="exp-amount" type="number" step="0.01" min="0.01" required value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <FormField label="Date" id="exp-date" type="date" required value={form.expense_date}
          onChange={(e) => setForm({ ...form, expense_date: e.target.value })} />
        <FormField label="Vendor (optional)" id="exp-vendor" value={form.vendor}
          onChange={(e) => setForm({ ...form, vendor: e.target.value })} />
        <FormField label="Description (optional)" id="exp-desc" value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <button className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700">Save expense</button>
      </form>
    </div>
  );
}
