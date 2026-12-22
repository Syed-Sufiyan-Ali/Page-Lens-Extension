import { AnimatePresence, motion } from 'framer-motion';
import { Globe, ShieldCheck, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { SPRING_CRISP } from './LensMotion';

interface RenderPermissionModalProps {
  prompt: {
    url: string;
    reason: string;
    isBotBlock?: boolean;
  } | null;
  onGrant: (url: string, rememberSession: boolean) => void;
  onFallbackToPaste: () => void;
  onClose: () => void;
}

export function RenderPermissionModal({
  prompt,
  onGrant,
  onFallbackToPaste,
  onClose,
}: RenderPermissionModalProps) {
  const [rememberSession, setRememberSession] = useState(true);

  useEffect(() => {
    if (!prompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prompt, onClose]);

  return (
    <AnimatePresence>
      {prompt && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#241016]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="render-permission-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={SPRING_CRISP}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#DECFC2] bg-[#FAF7F4] shadow-[0_28px_70px_-20px_rgba(36,16,22,0.5)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#E5D8CE] bg-gradient-to-r from-[#3B0A16] via-[#5C1025] to-[#8A1C3A] px-5 py-4 text-[#FAF7F4]">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#FDE68A] shrink-0" />
                <h2 id="render-permission-title" className="font-display text-base font-semibold">
                  Permission required to render page scripts
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close permission dialog"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#FAF7F4]/80 hover:bg-[#FAF7F4]/15 hover:text-[#FAF7F4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-sm text-[#3A3430]">
              <div className="flex items-center gap-2 rounded-lg border border-[#DECFC2] bg-[#FFFFFF] px-3 py-2 font-mono text-xs text-[#241016]">
                <Globe className="h-3.5 w-3.5 shrink-0 text-[#5C1025]" />
                <span className="truncate">{prompt.url}</span>
              </div>

              <p className="text-xs leading-relaxed text-[#5E4B50]">
                {prompt.isBotBlock
                  ? 'This site rejected a direct server fetch. Grant PageLens permission to load the URL in an isolated headless browser, capture its rendered DOM and styles, and calculate full grades.'
                  : 'This URL returned a client-rendered JavaScript/React app shell with minimal raw HTML. Grant PageLens permission to open it in an isolated headless browser, run its scripts to render the page, and calculate full grades.'}
              </p>

              <div className="rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-3 text-[11.5px] leading-relaxed text-[#5E4B50]">
                <strong className="text-[#241016]">What gets accessed:</strong> Public rendered HTML,
                computed fonts/colors/contrast, tap targets, performance timing, and a viewport
                preview inside an isolated incognito browser context.
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[#241016] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#5C1025] cursor-pointer"
                />
                <span>Remember permission for JavaScript sites during this session</span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onFallbackToPaste();
                  }}
                  className="rounded-lg border border-[#D6C2B8] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#241016] hover:border-[#241016] cursor-pointer"
                >
                  Paste HTML Instead
                </button>
                <button
                  type="button"
                  onClick={() => onGrant(prompt.url, rememberSession)}
                  className="rounded-lg bg-gradient-to-r from-[#B4340A] via-[#5C1025] to-[#8A1C3A] px-4 py-2 text-xs font-semibold text-[#FFFFFF] shadow-[0_8px_20px_-10px_rgba(92,16,37,0.55)] hover:brightness-105 cursor-pointer"
                >
                  Grant Permission &amp; Render Page
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
