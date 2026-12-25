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
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#241016]/55 p-4"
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
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#521B29]/20 bg-[#FFF9F0] shadow-[0_28px_70px_-20px_rgba(52,15,25,0.5)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#340F19] bg-gradient-to-r from-[#340F19] via-[#521B29] to-[#762B3C] px-5 py-4 text-[#FFF9F0]">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#F3EDE2] shrink-0" />
                <h2 id="render-permission-title" className="font-display text-base font-semibold">
                  Permission required to render page scripts
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close permission dialog"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#FFF9F0]/80 hover:bg-[#FFF9F0]/15 hover:text-[#FFF9F0] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-sm text-[#4A2530] bg-[#F3EDE2]/35">
              <div className="flex items-center gap-2 rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3 py-2 font-mono text-xs text-[#241016]">
                <Globe className="h-3.5 w-3.5 shrink-0 text-[#521B29]" />
                <span className="truncate">{prompt.url}</span>
              </div>

              <p className="text-xs leading-relaxed text-[#5A3F47]">
                {prompt.isBotBlock
                  ? 'This site rejected a direct server fetch. Grant PageLens permission to load the URL in an isolated headless browser, capture its rendered DOM and styles, and calculate full grades.'
                  : 'This URL returned a client-rendered JavaScript/React app shell with minimal raw HTML. Grant PageLens permission to open it in an isolated headless browser, run its scripts to render the page, and calculate full grades.'}
              </p>

              <div className="rounded-xl border border-[#DDD0C2] bg-[#FFF9F0] p-3 text-[11.5px] leading-relaxed text-[#5A3F47]">
                <strong className="text-[#241016]">What gets accessed:</strong> Public rendered HTML,
                computed fonts/colors/contrast, tap targets, performance timing, and a viewport
                preview inside an isolated incognito browser context.
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[#241016] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#521B29] cursor-pointer"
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
                  className="rounded-lg border border-[#DDD0C2] bg-[#FFF9F0] px-3.5 py-2 text-xs font-medium text-[#241016] hover:border-[#521B29] cursor-pointer"
                >
                  Paste HTML Instead
                </button>
                <button
                  type="button"
                  onClick={() => onGrant(prompt.url, rememberSession)}
                  className="rounded-lg bg-gradient-to-r from-[#521B29] to-[#762B3C] px-4 py-2 text-xs font-semibold text-[#FFF9F0] shadow-[0_8px_20px_-10px_rgba(82,27,41,0.55)] hover:opacity-95 cursor-pointer"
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
