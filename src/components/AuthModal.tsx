import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Lock, Mail, ShieldCheck, UserPlus, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useFocusTrap } from './FocusTrap';
import { isTypingTarget } from '../lib/dom';
import { ONBOARDING_ROLE_PROFILES } from '../engine/onboarding';
import type { OnboardingPersonaId } from '../engine/onboarding';
import { CAPABILITY_META, roleCapabilities } from '../engine/rbac';

export const AuthModal: React.FC = () => {
  const { authModalOpen, closeAuthModal, submitAuth, setOnboardingPersona } = useWorkspace();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [signupPersona, setSignupPersona] = useState<OnboardingPersonaId>('sec_eng');
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [revealIds, setRevealIds] = useState<Record<string, boolean>>({});
  const emailRef = useRef<HTMLInputElement>(null);
  const authTrapRef = useFocusTrap(authModalOpen, true);

  useEffect(() => {
    if (!authModalOpen) return;
    setError('');
    const timer = window.setTimeout(() => emailRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      // Never close mid-input: Escape while focus sits in a text control would
      // discard what the user is typing. Closing is allowed while a request is
      // in flight (the request completes and reports via toast).
      if (event.key === 'Escape' && !isTypingTarget(event.target)) {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [authModalOpen, closeAuthModal]);

  // Lock background scroll while the dialog is open.
  useEffect(() => {
    if (!authModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [authModalOpen]);

  if (!authModalOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!email.trim()) {
      setError('Enter your work email address.');
      return;
    }
    if (password.length < 8 && mode === 'signup') {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    setBusy(true);
    const result = await submitAuth({
      mode,
      email: email.trim(),
      password,
      displayName: displayName.trim() || undefined,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
    } else {
      setPassword('');
      if (mode === 'signup' && signupPersona) {
        try {
          setOnboardingPersona(signupPersona);
        } catch {
          // Persona sync is cosmetic onboarding polish; never fail sign-up.
        }
      }
    }
  };

  return (
    <div
      ref={authTrapRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tg-auth-title"
      onClick={() => closeAuthModal()}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#293638] bg-[#11191B] shadow-2xl overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-4 border-b border-[#293638]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-md border border-[#E99A65]/40 bg-[#E99A65]/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.14em] text-[#E99A65]">
              <ShieldCheck className="w-3.5 h-3.5" />
              THREADGLASS Account
            </div>
            <h2 id="tg-auth-title" className="mt-3 text-lg font-display font-semibold text-[#E9E7DF]">
              {mode === 'signin' ? 'Sign in to your workspace' : 'Create your account'}
            </h2>
            <p className="mt-1 text-xs text-[#A3B1AC] leading-relaxed">
              {mode === 'signin'
                ? 'Access cloud workspaces, PathSpec rules, billing and audit evidence.'
                : 'Start on the Foundation plan and upgrade whenever you are ready.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign-in dialog"
            className="p-2 rounded-md border border-[#293638] text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#182326]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#293638] bg-[#0B1012] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError('');
              }}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                mode === 'signin' ? 'bg-[#182326] text-[#E99A65]' : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError('');
              }}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                mode === 'signup' ? 'bg-[#182326] text-[#E99A65]' : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
              }`}
            >
              Create account
            </button>
          </div>

          {mode === 'signup' && (
            <label className="block space-y-1.5">
              <span className="text-[11px] font-medium text-[#A3B1AC]">Display name</span>
              <input
                type="text"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="name"
                maxLength={100}
                placeholder="Alex Morgan"
                className="w-full rounded-md border border-[#293638] bg-[#0B1012] px-3 py-2 text-xs text-[#E9E7DF] placeholder-[#A3B1AC]/70 focus:outline-none focus:border-[#E99A65]"
              />
            </label>
          )}

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[#A3B1AC]">Work email</span>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={emailRef}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
                maxLength={254}
                placeholder="you@company.com"
                className="w-full rounded-md border border-[#293638] bg-[#0B1012] pl-9 pr-3 py-2 text-xs text-[#E9E7DF] placeholder-[#A3B1AC]/70 focus:outline-none focus:border-[#E99A65]"
              />
            </div>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[#A3B1AC]">Password</span>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'signup' ? 8 : 1}
                maxLength={200}
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                className="w-full rounded-md border border-[#293638] bg-[#0B1012] pl-9 pr-3 py-2 text-xs text-[#E9E7DF] placeholder-[#A3B1AC]/70 focus:outline-none focus:border-[#E99A65]"
              />
            </div>
          </label>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[#F07167]/40 bg-[#F07167]/10 px-3 py-2 text-xs text-[#F07167]"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'signup' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#A3B1AC]">Pick your role persona</span>
                <span className="text-[10px] font-mono text-[#86C7CF]">
                  {signupPersona ? 'assigned → role assigned at sign-up' : 'pick one'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tg-flip-cards">
                {ONBOARDING_ROLE_PROFILES.map((profile) => {
                  const picked = signupPersona === profile.id;
                  const roleCaps = roleCapabilities(profile.mappedTenantRole);
                  return (
                    <div
                      key={profile.id}
                      className={`tg-flip-card ${flippedIds[profile.id] ? 'is-flipped' : ''}`}
                      onMouseEnter={() => setRevealIds((prev) => ({ ...prev, [profile.id]: true }))}
                      onMouseLeave={() => setRevealIds((prev) => ({ ...prev, [profile.id]: false }))}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSignupPersona(profile.id);
                          setFlippedIds((prev) => ({ ...prev, [profile.id]: !prev[profile.id] }));
                        }}
                        onFocus={() => setRevealIds((prev) => ({ ...prev, [profile.id]: true }))}
                        onBlur={() => setRevealIds((prev) => ({ ...prev, [profile.id]: false }))}
                        className={`tg-flip-inner w-full min-h-[44px] text-left rounded-lg border p-2 transition-colors ${
                          picked
                            ? 'border-[#22D3EE] bg-[#15242B]'
                            : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                        }`}
                      >
                        <div
                          className="tg-flip-front space-y-0.5"
                          aria-hidden={flippedIds[profile.id] || revealIds[profile.id] ? true : undefined}
                        >
                          <div className="text-[9px] font-semibold text-[#E9E7DF] leading-tight line-clamp-2">
                            {profile.label}
                          </div>
                          <div className="text-[8px] font-mono text-[#E99A65] truncate">
                            {profile.mappedTenantRole.toUpperCase()}
                          </div>
                        </div>
                        <div
                          className="tg-flip-back space-y-1"
                          aria-hidden={flippedIds[profile.id] || revealIds[profile.id] ? undefined : true}
                        >
                          <div className="flex flex-wrap gap-0.5">
                            {roleCaps.slice(0, 4).map((cap) => (
                              <span
                                key={cap}
                                className="tg-badge rounded-full border border-[#22D3EE]/30 px-1.5 py-1 text-[8px] font-mono text-[#A3B1AC]"
                              >
                                {CAPABILITY_META[cap].short}
                              </span>
                            ))}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#E99A65] px-4 py-2.5 text-xs font-semibold text-[#0B1012] hover:bg-[#e58a4d] disabled:opacity-50 transition-colors"
          >
            {mode === 'signup' ? (
              <>
                <UserPlus className="w-3.5 h-3.5" />
                {busy ? 'Creating account…' : 'Create account'}
              </>
            ) : (
              <>
                <ArrowRight className="w-3.5 h-3.5" />
                {busy ? 'Signing in…' : 'Sign in'}
              </>
            )}
          </button>

          <p className="text-[11px] text-[#A3B1AC] text-center leading-relaxed">
            Sessions use secure HttpOnly cookies. Continue in demo mode anytime without signing in.
          </p>
        </form>
      </div>
    </div>
  );
};
