import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import FormField from '../../components/FormField';
import AlertBox from '../../components/AlertBox';

/**
 * Generic list + create form for simple masters (customers, suppliers, materials, expense categories).
 * config: { title, path, fields: [{ name, label, type?, required? }], columns: [name...] }
 */
export default function MasterPage({ config, onChanged }) {
  const { businessId } = useParams();
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => ledger.list(businessId, config.path).then(setItems).catch((e) => setError(errorMessage(e)));
  useEffect(() => { setItems([]); setForm({}); load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [businessId, config.path]);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = Object.fromEntries(
        config.fields.map((f) => [f.name, form[f.name] === undefined || form[f.name] === '' ? null : form[f.name]]),
      );
      await ledger.create(businessId, config.path, body);
      setForm({});
      await load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h1 className="mb-3 text-xl font-semibold">{config.title}</h1>
        {items.length === 0 && <p className="text-slate-600">None yet.</p>}
        <table className="w-full text-sm">
          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-b">
                {config.columns.map((c) => <td key={c} className="py-2">{it[c] ?? '—'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <form onSubmit={onSubmit} className="space-y-3 rounded-lg bg-white p-5 shadow">
        <h2 className="font-semibold">Add {config.singular}</h2>
        <AlertBox>{error}</AlertBox>
        {config.fields.map((f) => (
          <FormField key={f.name} id={`${config.path}-${f.name}`} label={f.label}
            type={f.type || 'text'} required={f.required} step={f.step}
            value={form[f.name] ?? ''}
            onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
        ))}
        <button disabled={busy}
          className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-60">
          Save
        </button>
      </form>
    </div>
  );
}
