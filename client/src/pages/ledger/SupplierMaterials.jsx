import { useEffect, useState } from 'react';
import { ledger } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import AlertBox from '../../components/AlertBox';
import Money from '../../components/Money';

/** Shows and edits which materials a supplier provides, with a supplier-specific price. */
export default function SupplierMaterials({ businessId, supplier }) {
  const [mappings, setMappings] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [materialId, setMaterialId] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supplier) return;
    ledger.materialsOfSupplier(businessId, supplier.id).then(setMappings).catch((e) => setError(errorMessage(e)));
  }, [businessId, supplier]);

  useEffect(() => {
    ledger.list(businessId, 'materials').then(setMaterials).catch(() => {});
  }, [businessId]);

  if (!supplier) return <p className="text-sm text-slate-500">Select a supplier to manage its materials.</p>;

  async function add(e) {
    e.preventDefault();
    setError('');
    try {
      const items = await ledger.mapMaterial(businessId, supplier.id, {
        material_id: Number(materialId),
        unit_price: price === '' ? null : Number(price),
      });
      setMappings(items);
      setMaterialId('');
      setPrice('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(mid) {
    await ledger.unmapMaterial(businessId, supplier.id, mid);
    setMappings(mappings.filter((m) => m.material_id !== mid));
  }

  return (
    <div className="space-y-3">
      <h3 className="font-semibold">Materials from {supplier.name}</h3>
      <AlertBox>{error}</AlertBox>
      <ul className="divide-y text-sm">
        {mappings.map((m) => (
          <li key={m.id} className="flex items-center justify-between py-2">
            <span>{m.material_name} <span className="text-slate-500">({m.unit})</span></span>
            <span className="flex items-center gap-3">
              {m.unit_price !== null ? <span><Money value={m.unit_price} /> / {m.unit}</span> : <span className="text-slate-400">no price</span>}
              <button className="text-red-600 hover:underline" onClick={() => remove(m.material_id)}>remove</button>
            </span>
          </li>
        ))}
        {mappings.length === 0 && <li className="py-2 text-slate-500">No materials mapped yet.</li>}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="block text-slate-700">Material</span>
          <select className="rounded-md border px-2 py-2" value={materialId} onChange={(e) => setMaterialId(e.target.value)} required>
            <option value="">Select…</option>
            {materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-slate-700">Price</span>
          <input type="number" step="0.01" className="w-32 rounded-md border px-2 py-2" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <button className="rounded-md border px-3 py-2 hover:bg-slate-100">Add / update</button>
      </form>
    </div>
  );
}
