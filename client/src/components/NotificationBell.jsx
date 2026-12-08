import { useCallback, useEffect, useState } from 'react';
import { notifications as api } from '../api/ledger';
import { errorMessage } from '../api/client';

/** Header bell. Polls every minute while the page is open. */
export default function NotificationBell({ businessId }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.list(businessId).then(setData).catch((e) => setError(errorMessage(e))), [businessId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function check() {
    setBusy(true);
    setError('');
    try { await api.refresh(businessId); await load(); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  }

  async function markAll() {
    await api.readAll(businessId);
    await load();
  }

  return (
    <div className="relative">
      <button aria-label="Notifications" onClick={() => setOpen(!open)}
        className="relative rounded-md border px-3 py-1 hover:bg-slate-100">
        🔔
        {data.unread > 0 && (
          <span data-testid="unread-count" className="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-xs text-white">{data.unread}</span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 z-10 mt-2 w-96 rounded-lg border bg-white shadow-lg">
          <div className="flex items-center justify-between border-b p-3 text-sm">
            <strong>Notifications</strong>
            <span className="flex gap-3">
              <button onClick={check} disabled={busy} className="text-emerald-700 hover:underline disabled:opacity-60">{busy ? 'Checking…' : 'Check now'}</button>
              <button onClick={markAll} className="text-slate-600 hover:underline">Mark all read</button>
            </span>
          </div>
          {error && <p role="alert" className="p-3 text-sm text-red-600">{error}</p>}
          <ul className="max-h-96 divide-y overflow-y-auto text-sm">
            {data.items.map((n) => (
              <li key={n.id} className={`p-3 ${n.read ? 'text-slate-500' : ''}`}>
                <div className="font-medium">{n.title}</div>
                <div>{n.message}</div>
              </li>
            ))}
            {data.items.length === 0 && <li className="p-3 text-slate-500">You are all caught up.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
