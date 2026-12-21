import { AnimatePresence, motion } from 'framer-motion';
import { Lock, LogOut, ShieldCheck, X } from 'lucide-react';
import React, { useState } from 'react';
import { loginOrg, logoutOrg, setupOrgAdmin } from '../lib/auth';
import type { OrgSessionInfo } from '../lib/auth';
import { EASE_EDITORIAL, SPRING_CRISP } from './LensMotion';

interface OrgAuthModalProps {
  open: boolean;
  setupRequired: boolean;
  session: OrgSessionInfo | null;
  onClose: () => void;
  onAuthenticated: (session: OrgSessionInfo) => void;
  onSignedOut: () => void;
}

export function OrgAuthModal({
  open,
  setupRequired,
  session,
  onClose,
  onAuthenticated,
  onSignedOut,
}: OrgAuthModalProps) {
  const [orgId, setOrgId] = useState('default');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (setupRequired) {
        const created = await setupOrgAdmin({
          orgId: orgId.trim() || 'default',
          email: email.trim(),
          password,
        });
        setPassword('');
        onAuthenticated(created);
        onClose();
      } else {
        const signedIn = await loginOrg({
          email: email.trim(),
          password,
        });
        setPassword('');
        onAuthenticated(signedIn);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    try {
      await logoutOrg();
      onSignedOut();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EASE_EDITORIAL }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#241016]/45 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={SPRING_CRISP}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#E5D8CE] bg-[#FFFFFF] p-6 shadow-[0_24px_60px_-20px_rgba(59,10,22,0.28)]"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F3ECE2] text-[#241016]">
                  {session ? (
                    <ShieldCheck className="h-4.5 w-4.5 text-[#1A6A4A]" />
                  ) : (
                    <Lock className="h-4.5 w-4.5 text-[#5C1025]" />
                  )}
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#241016]">
                    {session
                      ? 'Organization Session'
                      : setupRequired
                        ? 'Set Up Organization Admin'
                        : 'Organization Sign-In'}
                  </h2>
                  <p className="text-xs text-[#66635E]">
                    {session
                      ? `Isolated workspace: ${session.orgId}`
                      : setupRequired
                        ? 'Claim the initial admin account once to lock history and audit logs.'
                        : 'Sign in to sync scans, trends, and audit logs for your org.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sign-in dialog"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5D8CE] text-[#5E4B50] hover:border-[#241016] hover:text-[#241016] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {session ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-[#E5D8CE] bg-[#FBF7F2] p-4 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#66635E]">Account</span>
                    <span className="font-medium text-[#241016]">{session.email}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#66635E]">Organization</span>
                    <span className="font-mono text-[#241016]">{session.orgId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#66635E]">Role</span>
                    <span className="font-medium capitalize text-[#241016]">{session.role}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#66635E]">Session expires</span>
                    <span className="font-mono text-[#5E4B50]">
                      {new Date(session.expiresAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-[#66635E]">
                  Your session token stays in memory only and clears automatically when you refresh or close the tab.
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#B42318] transition-colors hover:bg-[#FEF3F2] disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{submitting ? 'Signing out...' : 'Sign Out'}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                {setupRequired && (
                  <div>
                    <label className="block text-xs font-medium text-[#241016]" htmlFor="org-id-input">
                      Organization ID
                    </label>
                    <input
                      id="org-id-input"
                      type="text"
                      required
                      value={orgId}
                      onChange={(e) => setOrgId(e.target.value)}
                      placeholder="acme-web"
                      className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 font-mono text-sm text-[#241016] focus:border-[#241016] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#241016]" htmlFor="org-email-input">
                    Work Email
                  </label>
                  <input
                    id="org-email-input"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 text-sm text-[#241016] focus:border-[#241016] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#241016]" htmlFor="org-password-input">
                    Password
                  </label>
                  <input
                    id="org-password-input"
                    type="password"
                    required
                    minLength={setupRequired ? 12 : 1}
                    autoComplete={setupRequired ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={setupRequired ? 'At least 12 characters' : 'Enter password'}
                    className="mt-1 w-full rounded-lg border border-[#D6C2B8] bg-[#FBF7F2] px-3 py-2 text-sm text-[#241016] focus:border-[#241016] focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="rounded-lg border border-[#B42318]/25 bg-[#FEF3F2] px-3 py-2 text-xs text-[#7D1B14]">
                    {error}
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-[#66635E]">
                  Session tokens stay in memory only (never stored in browser localStorage). Sensitive fields are redacted before storage or AI processing.
                </p>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-[#241016] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#4A1A26] disabled:opacity-60 cursor-pointer"
                >
                  {submitting
                    ? setupRequired
                      ? 'Creating admin...'
                      : 'Signing in...'
                    : setupRequired
                      ? 'Claim Org Admin & Sign In'
                      : 'Sign In'}
                </button>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
