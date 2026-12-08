import { Link, Navigate, Outlet, useMatch, useNavigate } from 'react-router-dom';
import NotificationBell from './NotificationBell';
import { useAuth } from '../context/AuthContext';
import { useBusiness } from '../context/BusinessContext';

export function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-6 text-slate-500">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const { businesses, active, selectBusiness } = useBusiness();
  const navigate = useNavigate();
  const match = useMatch('/b/:businessId/*');
  const currentBusinessId = match?.params.businessId;

  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-white px-4 py-3">
        <Link to="/businesses" className="font-semibold text-emerald-700">MSME Copilot AI</Link>
        <div className="flex items-center gap-3 text-sm">
          {businesses.length > 0 && (
            <label className="flex items-center gap-2">
              <span className="text-slate-500">Business</span>
              <select
                aria-label="Active business"
                className="rounded-md border border-slate-300 bg-white px-2 py-1"
                value={active?.id || ''}
                onChange={(e) => {
                  selectBusiness(e.target.value);
                  navigate(`/b/${e.target.value}`);
                }}
              >
                {!active && <option value="">Select…</option>}
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
          )}
          {currentBusinessId && <NotificationBell key={currentBusinessId} businessId={currentBusinessId} />}
          <Link to="/businesses" className="text-slate-600 hover:underline">All businesses</Link>
          <span className="text-slate-500">{user?.full_name}</span>
          <button onClick={() => { logout(); navigate('/login'); }}
            className="rounded-md border px-3 py-1 hover:bg-slate-100">Log out</button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
