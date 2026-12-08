import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import FormField from '../../components/FormField';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';

export const invoiceKind = {
  title: 'Sales invoices',
  path: 'invoices',
  partyPath: 'customers',
  partyField: 'customer_id',
  partyLabel: 'Customer',
  newLabel: 'New invoice',
  dateLabel: 'Invoice date',
  numberKey: 'invoice_number',
};

export const billKind = {
  title: 'Purchase bills',
  path: 'bills',
  partyPath: 'suppliers',
  partyField: 'supplier_id',
  partyLabel: 'Supplier',
  newLabel: 'New bill',
  dateLabel: 'Bill date',
  numberKey: 'bill_number',
};

const today = () => new Date().toISOString().slice(0, 10);
const blankLine = () => ({ description: '', qty: 1, rate: '' });

/** List + create form for sales invoices (revenue) and purchase bills (payables). */
export default function DocumentPage({ kind }) {
  const { businessId } = useParams();
  const [docs, setDocs] = useState([]);
  const [parties, setParties] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    [kind.partyField]: '', issue_date: today(), due_date: today(), notes: '', lines: [blankLine()],
  });

  const refresh = () => ledger.list(businessId, kind.path).then(setDocs).catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    setDocs([]);
    refresh();
    ledger.list(businessId, kind.partyPath).then(setParties);
    ledger.list(businessId, 'materials').then(setMaterials);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [businessId, kind.path]);

  const total = useMemo(
    () => form.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0),
    [form.lines],
  );

  const setLine = (i, patch) => setForm({ ...form, lines: form.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await ledger.create(businessId, kind.path, {
        [kind.partyField]: Number(form[kind.partyField]),
        issue_date: form.issue_date,
        due_date: form.due_date,
        notes: form.notes || null,
        lines: form.lines.map((l) => ({
          material_id: l.material_id ? Number(l.material_id) : null,
          description: l.description || (materials.find((m) => String(m.id) === l.material_id)?.name ?? ''),
          qty: Number(l.qty),
          rate: Number(l.rate),
        })),
      });
      setForm({ ...form, lines: [blankLine()], notes: '' });
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onVoid(id) {
    if (!window.confirm('Void this document? This cannot be undone.')) return;
    try {
      await ledger.action(businessId, kind.path, id, 'void');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <h1 className="mb-3 text-xl font-semibold">{kind.title}</h1>
        <div className="overflow-x-auto rounded-lg bg-white shadow">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left">
              <tr>
                <th className="p-2">Number</th><th className="p-2">{kind.partyLabel}</th>
                <th className="p-2">Date</th><th className="p-2">Due</th>
                <th className="p-2 text-right">Total</th><th className="p-2 text-right">Outstanding</th>
                <th className="p-2">Status</th><th />
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="p-2">{d[kind.numberKey]}</td>
                  <td className="p-2">{d.party_name}</td>
                  <td className="p-2">{d.issue_date ?? d.invoice_date ?? d.bill_date}</td>
                  <td className="p-2">{d.due_date}</td>
                  <td className="p-2 text-right"><Money value={d.total_amount} /></td>
                  <td className="p-2 text-right"><Money value={d.outstanding_amount} /></td>
                  <td className="p-2">{d.status === 'void' ? 'void' : d.outstanding_amount > 0 ? 'open' : 'settled'}</td>
                  <td className="p-2">
                    {d.status !== 'void' && d.settled_amount === 0 && (
                      <button className="text-red-600 hover:underline" onClick={() => onVoid(d.id)}>void</button>
                    )}
                  </td>
                </tr>
              ))}
              {docs.length === 0 && <tr><td className="p-3 text-slate-500" colSpan={8}>No records yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <form onSubmit={onSubmit} className="space-y-4 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">{kind.newLabel}</h2>
        <AlertBox>{error}</AlertBox>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm">
            <span className="block font-medium text-slate-700">{kind.partyLabel}</span>
            <select required className="mt-1 w-full rounded-md border px-3 py-2"
              value={form[kind.partyField]} onChange={(e) => setForm({ ...form, [kind.partyField]: e.target.value })}>
              <option value="">Select…</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <FormField label={kind.dateLabel} id="issue_date" type="date" required value={form.issue_date}
            onChange={(e) => setForm({ ...form, issue_date: e.target.value })} />
          <FormField label="Due date" id="due_date" type="date" required value={form.due_date}
            onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
        </div>

        <div className="space-y-2">
          {form.lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2">
              <select className="col-span-4 rounded-md border px-2 py-2 text-sm" value={l.material_id || ''}
                onChange={(e) => setLine(i, { material_id: e.target.value })}>
                <option value="">Custom item</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input className="col-span-3 rounded-md border px-2 py-2 text-sm" placeholder="Description"
                value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
              <input className="col-span-2 rounded-md border px-2 py-2 text-sm" type="number" step="0.001" min="0" placeholder="Qty"
                value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} required />
              <input className="col-span-2 rounded-md border px-2 py-2 text-sm" type="number" step="0.01" min="0" placeholder="Rate ₹"
                value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} required />
              <button type="button" className="col-span-1 text-slate-500 hover:text-red-600"
                onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) || [blankLine()] })}
                disabled={form.lines.length === 1}>✕</button>
            </div>
          ))}
          <button type="button" className="text-sm text-emerald-700 hover:underline"
            onClick={() => setForm({ ...form, lines: [...form.lines, blankLine()] })}>+ Add line</button>
        </div>

        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">Total: <strong><Money value={total} /></strong> <span className="text-slate-400">(recomputed on the server)</span></p>
          <button disabled={busy} className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-60">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
