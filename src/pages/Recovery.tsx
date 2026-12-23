import { useEffect, useState } from 'react';
import { PasswordInput } from '../components/Journey';
import { useAuth } from '../context/AuthContext';
import { KeyRound, MailCheck, CircleCheck } from 'lucide-react';

export function Recovery() {
  const { setAuthModalOpen, navigate } = useAuth();
  const [email, setEmail] = useState(''),
    [submitted, setSubmitted] = useState(false),
    [busy, setBusy] = useState(false),
    [message, show] = useState(''),
    [delivery, setDelivery] = useState(0),
    [seconds, clock] = useState(0),
    [done, finish] = useState(false);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => clock(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function send(fields?: FormData) {
    if (busy) return;
    setBusy(true);
    show('');
    try {
      const response = await fetch('/api/auth/' + (fields ? 'reset' : 'forgot'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VOYANTA-SPA' },
        body: JSON.stringify({
          email: email.trim(),
          ...(fields ? { password: fields.get('password'), code: fields.get('code') } : {}),
        }),
      });
      const data = await response.json();
      show(data.message || data.error || 'Please try again.');
      if (response.ok) {
        if (fields) finish(true);
        else {
          show(
            'If this email has a password account, look for a message from VOYANTA AI. Check spam too. Only the latest code works.',
          );
          setDelivery((value) => value + 1);
          setSubmitted(true);
          clock(60);
        }
      }
    } catch {
      show('Cannot reach the server. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="panel recovery-card max-w-md mx-auto space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void send(submitted ? new FormData(e.currentTarget) : undefined);
      }}
    >
      <div className="inline-flex rounded-2xl bg-teal-50 text-teal-800 p-3" aria-hidden>
        {done ? <CircleCheck /> : submitted ? <MailCheck /> : <KeyRound />}
      </div>
      <h1 className="font-display text-2xl font-bold">
        {done ? 'Password updated' : submitted ? 'Choose a new password' : 'Recover your account'}
      </h1>
      {!submitted && (
        <p className="text-sm text-slate-600">
          Enter the email you used to sign up. We’ll send a six-digit code if you have a password account.
        </p>
      )}
      {!done && (
        <>
          <label className="block text-sm">
            Registered email
            <input
              readOnly={busy}
              type="email"
              required
              autoComplete="email"
              className="mt-2 w-full border rounded-xl p-3"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setSubmitted(false);
                show('');
                clock(0);
              }}
            />
          </label>
          {submitted && (
            <>
              <label className="block text-sm">
                Six-digit code · valid for 10 minutes
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="one-time-code"
                  key={delivery}
                  autoFocus
                  name="code"
                  required
                  maxLength={6}
                  className="mt-2 w-full border rounded-xl p-3 tracking-widest"
                />
              </label>
              <PasswordInput
                className="w-full border rounded-xl p-3"
                autoComplete="new-password"
                aria-label="New password"
                name="password"
                minLength={8}
                maxLength={256}
                required
                placeholder="New password (8+ characters)"
              />
              <button
                type="button"
                className="link block"
                disabled={busy || seconds > 0}
                onClick={() => void send()}
              >
                {seconds ? 'Resend in ' + seconds + 's' : 'Resend code'}
              </button>
            </>
          )}
          <button className="brandButton w-full" disabled={busy}>
            {busy ? 'Please wait...' : submitted ? 'Reset password' : 'Send verification code'}
          </button>
        </>
      )}
      <p className="text-sm text-slate-700 empty:hidden" role="status">
        {message}
      </p>
      <button
        type="button"
        className="link"
        onClick={() => {
          navigate('/');
          window.dispatchEvent(new Event('login'));
          setAuthModalOpen(true);
        }}
      >
        Back to sign in
      </button>
    </form>
  );
}
