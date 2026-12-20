import { useState } from 'react';
import { api } from '../api.js';
import ThemeToggle from './ThemeToggle.jsx';

export default function AuthView({ authStatus, onAuthSuccess, addToast, theme, onToggleTheme }) {
  const [mode, setMode] = useState(authStatus?.needsBootstrap ? 'register' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [visible, setVisible] = useState(false);

  const isReg = mode === 'register';
  const registrationOpen = authStatus ? Boolean(authStatus.registrationOpen) : true;

  const pwRules = {
    len: password.length >= 12,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    num: /[0-9]/.test(password),
    sym: /[^A-Za-z0-9]/.test(password)
  };

  function switchMode(nextMode) {
    setMode(nextMode);
    setVisible(false);
    setPassword('');
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const payload = { email: email.trim(), password };
    if (isReg) {
      payload.name = name.trim();
    }

    const endpoint = isReg ? '/api/auth/register' : '/api/auth/login';
    try {
      const data = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      onAuthSuccess(data.user);
      addToast(`Welcome, ${data.user.name}`);
    } catch (err) {
      const msg = err.message || 'Authentication failed';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="auth-screen" className="auth-screen">
      <aside className="welcome-panel">
          <div className="brand-row">
            <div className="brand-mark" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                <path d="m3.3 7 8.7 5 8.7-5" />
                <path d="M12 22V12" />
              </svg>
            </div>
            <h1 className="brand-title">Smart Inventory</h1>
          </div>

        <div className="welcome-copy">
          <p>From shelf<br />to <em>shipment.</em></p>
          <span>Manage stock, deliveries and your fleet in one workspace.</span>
        </div>
        <img className="warehouse" src="/warehouse.svg" width="680" height="466" alt="" />
      </aside>

      <div className="auth-form-side">
        <ThemeToggle theme={theme} onToggle={onToggleTheme} className="btn theme-toggle-btn" />
        <div className="auth-card">
          <h2>{isReg ? (authStatus?.needsBootstrap ? 'Set up your workspace' : 'Create your account') : 'Welcome back'}</h2>
          <p className="intro">{isReg ? (authStatus?.needsBootstrap ? 'Create the first administrator account to get started.' : 'Enter your details to join the team.') : 'Sign in to your Smart Inventory account.'}</p>
          <form id="auth-form" className="form-stack" onSubmit={handleSubmit}>
            {isReg && (
              <div className="field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  required minLength={2} maxLength={100}
                  type="text"
                  autoComplete="name"
                  placeholder="Your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-email">Work email</label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="password-field">
                <input
                  id="auth-password"
                  type={visible ? 'text' : 'password'}
                  maxLength={128}
                  minLength={isReg ? 12 : 1}
                  autoComplete={isReg ? 'new-password' : 'current-password'}
                  required
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button className="reveal" type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>
                    {visible && <path d="M3 3L21 21"/>}
                  </svg>
                </button>
              </div>
            </div>

            {isReg && (
              <ul className="pw-checklist" aria-label="Password requirements">
                <li className={pwRules.len ? 'pass' : ''}>12+ characters</li>
                <li className={pwRules.upper ? 'pass' : ''}>Uppercase letter</li>
                <li className={pwRules.lower ? 'pass' : ''}>Lowercase letter</li>
                <li className={pwRules.num ? 'pass' : ''}>Number</li>
                <li className={pwRules.sym ? 'pass' : ''}>Special symbol</li>
              </ul>
            )}

            {error && (
              <p id="auth-error" className="form-error" role="alert">
                {error}
              </p>
            )}

            <button id="auth-submit" type="submit" className="btn btn-primary btn-full" disabled={submitting}>
              {submitting ? 'Please wait…' : isReg ? 'Create account' : 'Sign in'}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>
            </button>
          </form>

          {registrationOpen && (
            <p className="auth-footnote">
              {isReg ? 'Already have an account? ' : 'New here? '}
              <button type="button" disabled={submitting} onClick={() => switchMode(isReg ? 'login' : 'register')}>
                {isReg ? 'Sign in' : 'Create account'}
              </button>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
