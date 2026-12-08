import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import FormField from '../../components/FormField';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';

export const receiptKind = {
  title: 'Receipts (cash in)',
  path: 'receipts',
  partyPath: 'customers',
  partyField: 'customer_id',
  partyLabel: 'Customer',
  docPath: 'invoices',
  docLabel: 'Invoice',
  docNumberKey: 'invoice_number',
  dateKey: 'received_date',
  newLabel: 'Record receipt',
};

export const supplierPaymentKind = {
  title: 'Supplier payments (cash out)',
  path: 'supplier-payments',
  partyPath: 'suppliers',
  partyField: 'supplier_id',
  partyLabel: 'Supplier',
  docPath: 'bills',
  docLabel: 'Bill',
  docNumberKey: 'bill_number',
  dateKey: 'paid_date',
  newLabel: 'Record payment',
};

const today = () => new Date().toISOString().slice(0, 10);

/** Records cash in (receipts) or cash out (supplier payments), optionally settling open documents. */
export default function PaymentPage({ kind }) {
  const { businessId } = useParams();
  const [items, setItems] = useState([]);
  const [parties, setParties] = useState([]);
  const [open, setOpen] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ [kind.partyField]: '', amount: '', date: today(), method: 'bank_transfer', reference: '' });
  const [alloc, setAlloc] = useState({});

  const refresh = () => ledger.list(businessId, kind.path).then(setItems).catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    setItems([]);
    refresh();
    ledger.list(businessId, kind.partyPath).then(setParties);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [businessId, kind.path]);

  // Load the party's open documents whenever the party changes.
  useEffect(() => {
    const pid = form[kind.partyField];
    setAlloc({});
    if (!pid) { setOpen([]); return; }
    ledger.list(businessId, kind.docPath, { [kind.partyField]: pid })
      .then((docs) => setOpen(docs.filter((d) => d.status === 'open' && d.outstanding_amount > 0)))
      .catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form[kind.partyField], businessId]);

  const allocatedTotal = Object.values(alloc).reduce((s, v) => s + (Number(v) || 0), 0);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const allocations = Object.entries(alloc)
        .filter(([, v]) => Number(v) > 0)
        .map(([doc_id, amount]) => ({ doc_id: Number(doc_id), amount: Number(amount) }));
      await ledger.create(businessId, kind.path, {
        [kind.partyField]: Number(form[kind.partyField]),
        amount: Number(form.amount),
        date: form.date,
        method: form.method,
        reference: form.reference || null,
        allocations: allocations.length ? allocations : undefined,
      });
      setForm({ ...form, amount: '', reference: '' });
      setAlloc({});
      await refresh();
      const pid = form[kind.partyField];
      setOpen(((await ledger.list(businessId, kind.docPath, { [kind.partyField]: pid })) || [])
        .filter((d) => d.status === 'open' && d.outstanding_amount > 0));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <h1 className="mb-3 text-xl font-semibold">{kind.title}</h1>
        <div className="overflow-x-auto rounded-lg bg-white shadow">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left">
              <tr><th className="p-2">Date</th><th className="p-2">{kind.partyLabel}</th>
                <th className="p-2 text-right">Amount</th><th className="p-2 text-right">Allocated</th>
                <th className="p-2 text-right">Unallocated</th><th className="p-2">Method</th></tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="p-2">{p.date}</td><td className="p-2">{p.party_name}</td>
                  <td className="p-2 text-right"><Money value={p.amount} /></td>
                  <td className="p-2 text-right"><Money value={p.allocated_amount} /></td>
                  <td className="p-2 text-right"><Money value={p.unallocated_amount} /></td>
                  <td className="p-2">{p.method}</td>
                </tr>
              ))}
              {items.length === 0 && <tr><td className="p-3 text-slate-500" colSpan={6}>No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <form onSubmit={onSubmit} className="space-y-4 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">{kind.newLabel}</h2>
        <AlertBox>{error}</AlertBox>
        <div className="grid gap-4 md:grid-cols-4">
          <label className="text-sm md:col-span-2">
            <span className="block font-medium text-slate-700">{kind.partyLabel}</span>
            <select required className="mt-1 w-full rounded-md border px-3 py-2"
              value={form[kind.partyField]} onChange={(e) => setForm({ ...form, [kind.partyField]: e.target.value })}>
              <option value="">Select…</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <FormField label="Amount (₹)" id="pay-amount" type="number" step="0.01" min="0.01" required value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <FormField label="Date" id="pay-date" type="date" required value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Method</span>
            <select className="mt-1 w-full rounded-md border px-3 py-2" value={form.method}
              onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {['bank_transfer', 'cash', 'upi', 'cheque', 'card', 'other'].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <FormField label="Reference (optional)" id="pay-ref" value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })} />
        </div>

        {open.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Settle open {kind.docLabel.toLowerCase()}s (optional)</p>
            {open.map((d) => (
              <div key={d.id} className="flex items-center gap-3 text-sm">
                <span className="w-40">{d[kind.docNumberKey]}</span>
                <span className="w-32 text-slate-500">outstanding <Money value={d.outstanding_amount} /></span>
                <input type="number" step="0.01" min="0" max={d.outstanding_amount}
                  aria-label={`Amount for ${d[kind.docNumberKey]}`}
                  className="w-32 rounded-md border px-2 py-1"
                  value={alloc[d.id] ?? ''}
                  onChange={(e) => setAlloc({ ...alloc, [d.id]: e.target.value })} />
              </div>
            ))}
            <p className="text-xs text-slate-500">Allocated: <Money value={allocatedTotal} />. Any remainder stays unallocated as credit.</p>
          </div>
        )}

        <button disabled={busy} className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? 'Saving…' : kind.newLabel}
        </button>
      </form>
    </div>
  );
}
