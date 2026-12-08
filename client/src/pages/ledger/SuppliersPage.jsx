import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ledger } from '../../api/ledger';
import MasterPage from './MasterPage';
import SupplierMaterials from './SupplierMaterials';

const supplierConfig = {
  title: 'Suppliers',
  singular: 'supplier',
  path: 'suppliers',
  columns: ['name', 'phone', 'gstin'],
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'phone', label: 'Phone' },
    { name: 'gstin', label: 'GSTIN' },
  ],
};

export default function SuppliersPage() {
  const { businessId } = useParams();
  const [suppliers, setSuppliers] = useState([]);
  const [selected, setSelected] = useState(null);
  const reload = () => ledger.list(businessId, 'suppliers').then(setSuppliers);
  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [businessId]);

  return (
    <div className="space-y-6">
      <MasterPage config={supplierConfig} onChanged={reload} />
      <section className="rounded-lg bg-white p-5 shadow">
        <label className="mb-3 block text-sm">
          <span className="font-medium text-slate-700">Supplier</span>
          <select aria-label="Supplier for materials" className="mt-1 block w-full rounded-md border px-3 py-2"
            value={selected?.id || ''}
            onChange={(e) => setSelected(suppliers.find((s) => String(s.id) === e.target.value) || null)}>
            <option value="">Select a supplier…</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <SupplierMaterials businessId={businessId} supplier={selected} />
      </section>
    </div>
  );
}
