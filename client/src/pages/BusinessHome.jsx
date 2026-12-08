import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { getBusiness } from '../api/businesses';
import { errorMessage } from '../api/client';
import { useBusiness } from '../context/BusinessContext';
import { formatINR } from '../lib/format';
import AlertBox from '../components/AlertBox';

/** Landing page for one business. Feature modules will hang off this in later phases. */
export default function BusinessHome() {
  const { businessId } = useParams();
  const { selectBusiness } = useBusiness();
  const [biz, setBiz] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setBiz(null);
    setError('');
    getBusiness(businessId)
      .then((b) => { setBiz(b); selectBusiness(b.id); })
      .catch((err) => setError(errorMessage(err, 'Business not found')));
  }, [businessId, selectBusiness]);

  if (error) return <AlertBox>{error}</AlertBox>;
  if (!biz) return <p className="text-slate-500">Loading…</p>;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{biz.name}</h1>
      <p className="text-slate-600">
        Opening cash balance: <strong>{formatINR(biz.opening_cash_balance)}</strong>
      </p>
      <p className="text-sm text-slate-500">Dashboard modules arrive in later phases.</p>
    </section>
  );
}

export function RedirectToBusinesses() {
  return <Navigate to="/businesses" replace />;
}
