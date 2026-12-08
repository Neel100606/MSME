import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBusiness } from '../api/businesses';
import { ledger, dashboard } from '../api/ledger';
import BarChart from '../components/BarChart';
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
  const [monthly, setMonthly] = useState([]);
  const [overdue, setOverdue] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setBiz(null);
    setSum(null);
    setError('');
    getBusiness(businessId)
      .then((b) => { setBiz(b); selectBusiness(b.id); })
      .then(() => ledger.summary(businessId))
      .then(setSum)
      .then(() => Promise.all([dashboard.monthly(businessId, 12), dashboard.overdue(businessId)]))
      .then(([m, o]) => { setMonthly(m); setOverdue(o); })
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

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg bg-white p-4 shadow">
          <h3 className="mb-2 text-sm font-medium text-slate-500">Income vs expenses (12 months)</h3>
          <BarChart data={monthly} label="Income versus expenses by month"
            series={[{ key: 'revenue', label: 'Sales (revenue)', color: '#059669' }, { key: 'expenses', label: 'Expenses', color: '#e11d48' }]} />
        </section>
        <section className="rounded-lg bg-white p-4 shadow">
          <h3 className="mb-2 text-sm font-medium text-slate-500">Cash in vs cash out (12 months)</h3>
          <BarChart data={monthly} label="Cash inflow and outflow by month"
            series={[{ key: 'cash_in', label: 'Cash received', color: '#0284c7' }, { key: 'cash_out', label: 'Paid out', color: '#d97706' }]} />
        </section>
      </div>

      <section className="rounded-lg bg-white p-4 shadow">
        <h3 className="mb-2 text-sm font-medium text-slate-500">Overdue invoices</h3>
        {overdue.length === 0 && <p className="text-sm text-slate-500">Nothing overdue.</p>}
        <ul className="divide-y text-sm">
          {overdue.map((o) => (
            <li key={o.id} className="flex justify-between py-2">
              <span>{o.number} · {o.party_name} · {o.days_overdue} days overdue</span>
              <Money value={o.outstanding} />
            </li>
          ))}
        </ul>
      </section>

      <nav className="flex flex-wrap gap-2 text-sm">
        {[['customers', 'Customers'], ['suppliers', 'Suppliers'], ['materials', 'Materials'],
          ['invoices', 'Invoices'], ['receipts', 'Receipts'], ['bills', 'Bills'],
          ['supplier-payments', 'Supplier payments'], ['expenses', 'Expenses'], ['masters', 'Expense categories'], ['aging', 'Aging'], ['documents', 'Documents'], ['reports', 'Reports'], ['insights', 'Insights & forecasts'], ['copilot', 'Copilot']]
          .map(([path, label]) => (
            <Link key={path} to={`/b/${businessId}/${path}`} className="rounded-md border bg-white px-3 py-1 hover:bg-slate-100">
              {label}
            </Link>
          ))}
      </nav>
    </section>
  );
}
