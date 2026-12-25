import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { AuditRecord, PillarId } from '../types/audit';
import {
  AI_STUDIO_CHAT_URL,
  buildQuickFixPrompt,
  resolveAiStudioOrigin,
} from '../lib/aiStudioHandoff';
import { triggerFileDownload } from '../lib/storage';
import { SPRING_CRISP } from './LensMotion';

interface AiStudioQuickFixModalProps {
  open: boolean;
  onClose: () => void;
  audit: AuditRecord;
  selectedPillar: PillarId;
  onNotify?: (msg: string) => void;
}

export function AiStudioQuickFixModal({
  open,
  onClose,
  audit,
  selectedPillar,
  onNotify,
}: AiStudioQuickFixModalProps) {
  const originCheck = useMemo(() => resolveAiStudioOrigin(audit), [audit]);
  const isVerifiedAiStudio = originCheck.status === 'detected';

  const generatedText = useMemo(
    () => buildQuickFixPrompt(audit, selectedPillar, originCheck),
    [audit, selectedPillar, originCheck],
  );

  const [promptText, setPromptText] = useState(generatedText);
  const [permissionGranted, setPermissionGranted] = useState(isVerifiedAiStudio);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setPromptText(generatedText);
      setPermissionGranted(isVerifiedAiStudio);
      setCopied(false);
    }
  }, [open, generatedText, isVerifiedAiStudio]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const canProceed = isVerifiedAiStudio || permissionGranted;

  const copyToClipboard = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      onNotify?.('Quick fixes copied — paste in your Google AI Studio chat');
      window.setTimeout(() => setCopied(false), 2400);
      return true;
    } catch {
      onNotify?.('Select the text above and press Ctrl+C / Cmd+C to copy');
      return false;
    }
  };

  const handleDownloadTxt = () => {
    const slug =
      audit.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 32) || 'pagelens';
    triggerFileDownload(
      `${slug}-quick-fixes.txt`,
      promptText,
      'text/plain;charset=utf-8',
    );
    onNotify?.('Downloaded quick-fix text file');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#241016]/55 p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="aistudio-quickfix-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={SPRING_CRISP}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-[660px] flex-col overflow-hidden rounded-2xl border border-[#521B29]/20 bg-[#FFF9F0] shadow-[0_32px_78px_-20px_rgba(52,15,25,0.48)] transform-gpu"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] px-5 py-4 text-[#FFF9F0]">
              <div className="min-w-0">
                <h2
                  id="aistudio-quickfix-title"
                  className="font-display text-lg font-semibold text-[#FFF9F0]"
                >
                  Open Quick Fixes in Google AI Studio
                </h2>
                <p className="mt-0.5 truncate font-mono text-xs text-[#F3EDE2]/85">
                  {audit.title}
                  {audit.targetUrl ? ` · ${audit.targetUrl}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick fixes dialog"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#FFF9F0]/25 text-[#FFF9F0] transition-colors hover:bg-[#FFF9F0]/15 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 bg-[#F3EDE2]/45">
              {/* Origin Verification Banner */}
              {isVerifiedAiStudio ? (
                <div className="rounded-xl border border-[#059669]/30 bg-[#059669]/8 p-3.5 text-xs text-[#241016]">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                    <div className="space-y-1">
                      <div className="font-semibold text-[#059669]">
                        {originCheck.label} — verified
                      </div>
                      <ul className="space-y-0.5 text-[#4A2530]">
                        {originCheck.signals.map((sig, i) => (
                          <li key={i} className="flex items-center gap-1.5">
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-[#059669]" />
                            <span>{sig}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#521B29]/25 bg-[#FAF1EE] p-3.5 text-xs text-[#4A2530]">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
                    <div className="space-y-2">
                      <div>
                        <div className="font-semibold text-[#521B29]">
                          Permission required: {originCheck.label}
                        </div>
                        <p className="mt-0.5 leading-relaxed text-[#5A3F47]">
                          We checked this website’s URL and HTML and couldn’t confirm it was built with Google AI Studio.
                        </p>
                      </div>
                      <ul className="space-y-0.5 text-[11px] text-[#5A3F47]">
                        {originCheck.signals.map((sig, i) => (
                          <li key={i}>• {sig}</li>
                        ))}
                      </ul>
                      <label className="flex items-start gap-2 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] p-2.5 font-medium text-[#241016] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={permissionGranted}
                          onChange={(e) => setPermissionGranted(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#521B29] cursor-pointer"
                        />
                        <span>
                          I have permission to work on this website and want to copy &amp; open these quick-fix steps in my Google AI Studio chat anyway.
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Editable Quick Fix Text Form */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="quickfix-prompt-textarea"
                    className="text-xs font-semibold text-[#241016]"
                  >
                    Quick-fix instructions (text form — editable)
                  </label>
                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="flex items-center gap-1 rounded-md border border-[#DDD0C2] bg-[#FFF9F0] px-2.5 py-1 text-[11px] font-medium text-[#4A2530] transition-colors hover:border-[#521B29] hover:text-[#521B29] cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download .txt</span>
                  </button>
                </div>
                <textarea
                  id="quickfix-prompt-textarea"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  rows={11}
                  spellCheck={false}
                  className="w-full rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3 font-mono text-[11.5px] leading-relaxed text-[#241016] focus:border-[#521B29] focus:outline-none"
                />
                <p className="text-[11px] leading-relaxed text-[#785B63]">
                  Clicking “Copy &amp; Open AI Studio Chat” copies this full text automatically—just press <span className="font-mono font-semibold text-[#5A3F47]">Ctrl+V</span> / <span className="font-mono font-semibold text-[#5A3F47]">Cmd+V</span> in your Google AI Studio chat (browser security blocks apps from typing into another site directly).
                </p>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#DDD0C2] bg-[#EAE1D3] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2 text-xs font-medium text-[#5A3F47] transition-colors hover:border-[#521B29] hover:text-[#241016] cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canProceed}
                  onClick={() => void copyToClipboard()}
                  className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    canProceed
                      ? 'border-[#521B29]/35 bg-[#FFF9F0] text-[#521B29] hover:bg-[#FAF1EE] cursor-pointer'
                      : 'border-[#DDD0C2] bg-[#EAE1D3] text-[#8E757D] cursor-not-allowed'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied Text</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Text Only</span>
                    </>
                  )}
                </button>

                {canProceed ? (
                  <a
                    href={AI_STUDIO_CHAT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void copyToClipboard();
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-4 py-2 text-xs font-semibold text-[#FFF9F0] shadow-[0_8px_20px_-10px_rgba(82,27,41,0.5)] transition-opacity hover:opacity-95 cursor-pointer"
                  >
                    <span>Copy &amp; Open AI Studio Chat</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex items-center gap-1.5 rounded-lg bg-[#C6B2A6] px-4 py-2 text-xs font-semibold text-[#FFF9F0] cursor-not-allowed"
                  >
                    <span>Confirm Permission to Open</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
