import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBusiness } from '../api/businesses';
import { ledger } from '../api/ledger';
import { errorMessage } from '../api/client';
import { useBusiness } from '../context/BusinessContext';
import Money from '../components/Money';
import AlertBox from '../components/AlertBox';

function Card({ title, children, note }) {
  return (
    <div className="rounded-lg bg-white p-4 shadow">
      <h3 className="text-sm font-medium text-slate-500">{title}</h3>
      <div className="mt-2 space-y-1 text-sm">{children}</div>
      {note && <p className="mt-2 text-xs text-slate-400">{note}</p>}
    </div>
  );
}

const Row = ({ label, value }) => (
  <div className="flex justify-between"><span>{label}</span><Money value={value} /></div>
);

/** Business home. Revenue and cash are shown in separate cards on purpose. */
export default function BusinessHome() {
  const { businessId } = useParams();
  const { selectBusiness } = useBusiness();
  const [biz, setBiz] = useState(null);
  const [sum, setSum] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setBiz(null);
    setSum(null);
    setError('');
    getBusiness(businessId)
      .then((b) => { setBiz(b); selectBusiness(b.id); })
      .then(() => ledger.summary(businessId))
      .then(setSum)
      .catch((err) => setError(errorMessage(err, 'Business not found')));
  }, [businessId, selectBusiness]);

  if (error) return <AlertBox>{error}</AlertBox>;
  if (!biz || !sum) return <p className="text-slate-500">Loading…</p>;

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">{biz.name}</h1>

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Revenue (sales invoiced)" note="Accrual: when invoices are issued.">
          <Row label="Sales invoiced" value={sum.revenue.sales_invoiced} />
          <Row label="Purchases billed" value={sum.revenue.purchases_billed} />
          <Row label="Expenses" value={sum.revenue.expenses} />
          <div className="border-t pt-1 font-medium"><Row label="Accrual profit" value={sum.revenue.accrual_profit} /></div>
        </Card>
        <Card title="Cash" note="Actual money in and out.">
          <Row label="Cash received" value={sum.cash.cash_received} />
          <Row label="Paid to suppliers" value={sum.cash.cash_paid_to_suppliers} />
          <Row label="Expenses paid" value={sum.cash.expenses_paid} />
          <div className="border-t pt-1 font-medium"><Row label="Current cash balance" value={sum.cash.current_cash_balance} /></div>
        </Card>
        <Card title="Outstanding balances">
          <Row label="Receivables (customers owe you)" value={sum.balances.receivables_outstanding} />
          <Row label="Payables (you owe suppliers)" value={sum.balances.payables_outstanding} />
        </Card>
      </div>

      <nav className="flex flex-wrap gap-2 text-sm">
        {[['customers', 'Customers'], ['suppliers', 'Suppliers'], ['materials', 'Materials'],
          ['invoices', 'Invoices'], ['receipts', 'Receipts'], ['bills', 'Bills'],
          ['supplier-payments', 'Supplier payments'], ['expenses', 'Expenses'], ['masters', 'Expense categories'], ['aging', 'Aging'], ['documents', 'Documents']]
          .map(([path, label]) => (
            <Link key={path} to={`/b/${businessId}/${path}`} className="rounded-md border bg-white px-3 py-1 hover:bg-slate-100">
              {label}
            </Link>
          ))}
      </nav>
    </section>
  );
}
