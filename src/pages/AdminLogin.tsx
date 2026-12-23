import { PasswordInput } from '../components/Journey';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldCheck, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AdminLogin() {
  const { loginWithEmail, navigate, user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await loginWithEmail(String(fields.get('email')).trim(), String(fields.get('password')), true);
      navigate('/admin');
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Could not reach the server. Please retry.'
          : err instanceof Error
            ? err.message
            : 'Sign in failed.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      className="min-h-screen grid place-items-center bg-slate-950 p-5"
      style={{
        backgroundImage:
          "linear-gradient(120deg,#071f2cea,#003e4080),url('/travel/kerala/eravikulam-national-park.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <section className="w-full max-w-md bg-white rounded-3xl shadow-xl p-6 sm:p-9">
        <div className="flex gap-2 items-center text-sm font-bold tracking-wide text-slate-900">
          <ShieldCheck className="text-blue-700" />
          VOYANTA AI
        </div>
        {user ? (
          <div className="mt-6 space-y-4">
            <h1 className="text-2xl font-bold">Access denied</h1>
            <p className="text-sm text-slate-600">Your account does not have administrator access.</p>
            <button
              className="text-sm font-semibold text-blue-700"
              onClick={async () => {
                await logout();
                navigate('/admin');
              }}
            >
              Sign out and switch accounts
            </button>
          </div>
        ) : (
          <>
            <h1 className="mt-6 font-display text-2xl font-bold text-slate-900">Administrator sign in</h1>
            <p className="mt-2 text-sm text-slate-600">Use your administrator account to open the console.</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <label className="block text-sm font-semibold">
                Email address
                <input
                  className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                />
              </label>
              <div className="block text-sm font-semibold">
                <label htmlFor="admin-password">Password</label>
                <PasswordInput
                  className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={256}
                  required
                />
              </div>
              {error && (
                <p role="alert" className="rounded-xl p-3 text-sm bg-red-50 text-red-800">
                  {error}
                </p>
              )}
              <button
                disabled={busy}
                className="flex items-center justify-center gap-2 w-full rounded-xl bg-blue-700 p-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                type="submit"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                {busy ? 'Signing in...' : 'Sign in to dashboard'}
              </button>
            </form>
            <details className="mt-4 text-sm text-slate-600">
              <summary className="cursor-pointer font-semibold text-teal-800">Trouble signing in?</summary>
              <p className="mt-2">
                Ask the database operator to verify your administrator access or reset your password. Sign in
                again after a reset.
              </p>
            </details>
          </>
        )}
        <button
          onClick={() => navigate('/')}
          className="mt-6 flex items-center gap-2 text-sm text-slate-600 hover:text-blue-700"
        >
          <ArrowLeft size={15} />
          Back to VOYANTA
        </button>
      </section>
    </main>
  );
}
