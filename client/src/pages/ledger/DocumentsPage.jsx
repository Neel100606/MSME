import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, errorMessage } from '../../api/client';
import { ledger } from '../../api/ledger';
import AlertBox from '../../components/AlertBox';

const ENTITIES = [
  { type: 'customer', label: 'Customer', path: 'customers' },
  { type: 'supplier', label: 'Supplier', path: 'suppliers' },
  { type: 'invoice', label: 'Sales invoice', path: 'invoices' },
  { type: 'bill', label: 'Purchase bill', path: 'bills' },
  { type: 'receipt', label: 'Receipt', path: 'receipts' },
  { type: 'supplier_payment', label: 'Supplier payment', path: 'supplier-payments' },
  { type: 'expense', label: 'Expense', path: 'expenses' },
];

const labelOf = (e) => e.name || e.invoice_number || e.bill_number
  || (e.party_name ? `${e.party_name} · ${e.date || e.expense_date || ''} · ₹${e.amount}` : null)
  || e.vendor || `#${e.id}`;

/** Opens a stored file with the auth header, since a plain link cannot send the token. */
async function openFile(businessId, doc) {
  const res = await api.get(`/businesses/${businessId}/documents/${doc.id}/content`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function DocumentsPage() {
  const { businessId } = useParams();
  const [entityType, setEntityType] = useState('invoice');
  const [options, setOptions] = useState([]);
  const [entityId, setEntityId] = useState('');
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const entity = ENTITIES.find((e) => e.type === entityType);

  const loadDocs = () => ledger.list(businessId, 'documents').then(setDocs).catch((e) => setError(errorMessage(e)));
  useEffect(() => { loadDocs(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [businessId]);

  useEffect(() => {
    setEntityId('');
    setOptions([]);
    ledger.list(businessId, entity.path).then(setOptions).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, entityType]);

  async function onUpload(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('entity_type', entityType);
      fd.append('entity_id', entityId);
      fd.append('file', file);
      await api.post(`/businesses/${businessId}/documents`, fd);
      setFile(null);
      e.target.reset();
      await loadDocs();
    } catch (err) {
      setError(errorMessage(err, 'Upload failed'));
    } finally {
      setBusy(false);
    }
  }

  const nameOf = (type, id) => `${ENTITIES.find((x) => x.type === type)?.label ?? type} #${id}`;

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h1 className="mb-3 text-xl font-semibold">Documents</h1>
        <AlertBox>{error}</AlertBox>
        <ul className="divide-y rounded-lg bg-white shadow">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div>
                <div className="font-medium">{d.original_name}</div>
                <div className="text-slate-500">{nameOf(d.entity_type, d.entity_id)} · {(d.size_bytes / 1024).toFixed(0)} KB</div>
              </div>
              <button className="text-emerald-700 hover:underline" onClick={() => openFile(businessId, d)}>open</button>
            </li>
          ))}
          {docs.length === 0 && <li className="p-3 text-slate-500">No documents yet.</li>}
        </ul>
      </section>

      <form onSubmit={onUpload} className="space-y-3 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">Upload a document</h2>
        <p className="text-xs text-slate-500">PDF, JPG or PNG, up to 10 MB. Linked to one record.</p>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Record type</span>
          <select className="mt-1 w-full rounded-md border px-3 py-2" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
            {ENTITIES.map((x) => <option key={x.type} value={x.type}>{x.label}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Record</span>
          <select required className="mt-1 w-full rounded-md border px-3 py-2" value={entityId} onChange={(e) => setEntityId(e.target.value)}>
            <option value="">Select…</option>
            {options.map((o) => <option key={o.id} value={o.id}>{labelOf(o)}</option>)}
          </select>
        </label>
        <input required type="file" accept="application/pdf,image/png,image/jpeg"
          onChange={(e) => setFile(e.target.files[0] || null)} className="block text-sm" />
        <button disabled={busy || !file || !entityId}
          className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? 'Uploading…' : 'Upload'}
        </button>
      </form>
    </div>
  );
}
