import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { register } from '../api/auth';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import FormField from '../components/FormField';
import AlertBox from '../components/AlertBox';

export default function RegisterPage() {
  const { user, saveSession } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ full_name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/businesses" replace />;

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      saveSession(await register(form));
      navigate('/businesses', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Registration failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow">
        <h1 className="text-xl font-semibold">Create your account</h1>
        <AlertBox>{error}</AlertBox>
        <FormField label="Full name" id="full_name" required value={form.full_name}
          onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        <FormField label="Email" id="email" type="email" required value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <FormField label="Password (min 8 characters)" id="password" type="password" required minLength={8}
          autoComplete="new-password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button disabled={busy}
          className="w-full rounded-md bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? 'Creating…' : 'Create account'}
        </button>
        <p className="text-center text-sm text-slate-600">
          Already registered? <Link className="text-emerald-700 underline" to="/login">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
