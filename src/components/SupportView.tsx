import {
  ArrowLeft,
  ArrowUpRight,
  Download,
  HelpCircle,
  LifeBuoy,
  Puzzle,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import React from 'react';
import { CHROME_WEBSTORE_URL } from '../lib/extensionLink';

interface SupportViewProps {
  onBackHome: () => void;
  onOpenPrivacy: () => void;
  onOpenInstall: () => void;
}

const FAQS = [
  {
    q: 'Why does Quick Check work on localhost, while Google Test, Similar Sites, and Rivals do not?',
    a: 'Quick Check runs completely inside your own Chrome browser, so it can inspect any page you can open—including localhost and private staging sites. Google Test, Similar Sites, and Rivals run on external servers that can only reach publicly accessible http/https websites.',
  },
  {
    q: 'What if the Google Test is slow or shows an error?',
    a: 'PageLens first sends the page URL to the PageLens server (pagelens-api.vercel.app). If the server is busy or slow, the extension automatically tries Google PageSpeed Insights (www.googleapis.com) directly. Wait a few seconds and retry if Google itself is rate-limiting requests.',
  },
  {
    q: 'Why does Chrome ask for site permission when I click a button?',
    a: 'Optional http/https host permissions are not requested at install time. Chrome asks only when needed so PageLens can read the specific page you choose to check.',
  },
  {
    q: 'Why are the Chrome Web Store screenshots labeled "Sample data shown"?',
    a: 'The preview screenshots use a safe test page with sample data to illustrate each report tab without exposing a private client website.',
  },
  {
    q: 'Where is my history stored, and how do I clear it?',
    a: 'Your last 60 results and latest report stay locally in your computer’s Chrome extension storage. You can clear them inside the extension history view or by removing PageLens from chrome://extensions.',
  },
  {
    q: 'Does PageLens use ads, accounts, or sell my data?',
    a: 'No. PageLens has no ads, requires no sign-in for the Chrome extension, never sells data to third parties, and bundles all code (including axe-core 4.14.1) inside the package with no remote code.',
  },
];

const TROUBLESHOOTING = [
  {
    title: 'Quick Check shows no results or fails to read a tab',
    fix: 'Chrome blocks extensions from reading chrome://, edge://, and Chrome Web Store pages. Switch to a regular http:// or https:// web page and press "Check this page" again.',
  },
  {
    title: 'AI Review or AI Check button returns a server error',
    fix: 'Make sure the website you are testing has visible text (not an empty login wall), check your internet connection, and retry. If you self-host the backend, verify GEMINI_API_KEY is set and check /api/health.',
  },
  {
    title: 'PDF or HTML report does not download',
    fix: 'Check that Chrome downloads are allowed for the extension side panel or open the exported report page and choose Print → Save as PDF.',
  },
  {
    title: 'Scores differ slightly from another speed tool',
    fix: 'Quick Check measures your live browser session and device memory directly, while Google Test uses Google Lighthouse’s simulated phone/computer profile.',
  },
];

export function SupportView({
  onBackHome,
  onOpenPrivacy,
  onOpenInstall,
}: SupportViewProps) {
  return (
    <div className="mx-auto max-w-[920px] space-y-10">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A3F47] transition-colors hover:text-[#521B29] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to PageLens</span>
        </button>
        <span className="font-mono text-xs text-[#785B63]">
          Extension v2.2.0 · Help &amp; Support
        </span>
      </div>

      {/* Header */}
      <header className="grid gap-6 border-b border-[#DDD0C2] pb-8 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[#521B29]">
            <LifeBuoy className="h-4 w-4" />
            <span>Support</span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#241016] sm:text-4xl">
            PageLens Help &amp; Troubleshooting
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#5A3F47] sm:text-base">
            Quick answers for installing, running, and troubleshooting PageLens: Website Speed, SEO &amp; Writing Style Checker (v2.2.0).
          </p>
          <p className="text-xs text-[#785B63]">
            Developer: <span className="font-medium text-[#241016]">Atif Ubed</span> · Category: Developer Tools · Language: English
          </p>
        </div>
        <img
          src="/assets/aistudio/promo-small-440x280_c3c8ddd0.png"
          alt="PageLens — Page Insights & Website Analytics"
          className="aspect-[440/280] w-full max-w-[220px] shrink-0 rounded-xl border border-[#521B29]/20 object-cover shadow-[0_12px_28px_-14px_rgba(82,27,41,0.45)]"
        />
      </header>

      {/* Quick Actions */}
      <section className="grid gap-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={onOpenInstall}
          className="flex flex-col items-start gap-2 rounded-xl surface-plate-interactive p-5 text-left hover:border-[#521B29] cursor-pointer"
        >
          <Download className="h-4 w-4 text-[#521B29]" />
          <div className="text-sm font-semibold text-[#241016]">Install Guide</div>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            Step-by-step setup for Chrome Side Panel and Popup mode.
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenPrivacy}
          className="flex flex-col items-start gap-2 rounded-xl surface-plate-interactive p-5 text-left hover:border-[#521B29] cursor-pointer"
        >
          <ShieldCheck className="h-4 w-4 text-[#059669]" />
          <div className="text-sm font-semibold text-[#241016]">Privacy Policy</div>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            Exact details on what stays local and what is sent on request.
          </p>
        </button>

        <a
          href={CHROME_WEBSTORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col items-start gap-2 rounded-xl surface-plate-interactive p-5 text-left hover:border-[#521B29] cursor-pointer"
        >
          <div className="flex w-full items-center justify-between">
            <Puzzle className="h-4 w-4 text-[#762B3C]" />
            <ArrowUpRight className="h-3.5 w-3.5 text-[#785B63]" />
          </div>
          <div className="text-sm font-semibold text-[#241016]">Add Extension</div>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            Install PageLens 2.2.0 directly from the Chrome Web Store.
          </p>
        </a>
      </section>

      {/* Common Fixes */}
      <section className="space-y-4 border-t border-[#DDD0C2] pt-8">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-[#521B29]" />
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Troubleshooting common issues
          </h2>
        </div>

        <div className="divide-y divide-[#EAE1D3] rounded-2xl surface-plate overflow-hidden">
          {TROUBLESHOOTING.map((item) => (
            <div key={item.title} className="p-5 space-y-1.5 transition-colors hover:bg-[#F3EDE2]/65">
              <div className="text-sm font-semibold text-[#241016]">{item.title}</div>
              <p className="text-sm leading-relaxed text-[#4A2530]">{item.fix}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="space-y-4 border-t border-[#DDD0C2] pt-8">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[#521B29]" />
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Frequently asked questions
          </h2>
        </div>

        <div className="divide-y divide-[#EAE1D3] rounded-2xl surface-plate overflow-hidden">
          {FAQS.map((item) => (
            <div key={item.q} className="p-5 space-y-1.5 transition-colors hover:bg-[#F3EDE2]/65">
              <h3 className="text-sm font-semibold text-[#241016]">{item.q}</h3>
              <p className="text-sm leading-relaxed text-[#4A2530]">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Contact / Reporting Issues */}
      <section className="rounded-2xl surface-burgundy p-6 text-[#FFF9F0] space-y-3">
        <h2 className="font-display text-xl font-semibold">Need more help?</h2>
        <p className="text-sm leading-relaxed text-[#EEDEE2]">
          When reporting a bug with PageLens 2.2.0, please include your Chrome version, the feature you ran (Quick Check, Google Test, Similar Sites, Rivals, AI Review, or AI Check), and whether the page is public or localhost. You can also use the Chrome Web Store Support tab on the PageLens listing page to reach the team.
        </p>
        <p className="text-xs leading-relaxed text-[#E2C2CA]">
          <span className="font-semibold text-[#FFF9F0]">Built by:</span> Lead Developers Syed Sufiyan Ali &amp; Atif Ubed Soomro · Co-Developers Arham Qureshi &amp; Bilal Abbasi · Special thanks to Atif Ubed Soomro for his work on the Chrome Extension.
        </p>
        <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
          <a
            href="/api/health"
            className="rounded-lg border border-[#FFF9F0]/30 bg-[#762B3C] px-3.5 py-2 font-semibold text-[#FFF9F0] hover:bg-[#521B29]"
          >
            Check API Status
          </a>
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="rounded-lg border border-[#FFF9F0]/25 px-3.5 py-2 font-medium text-[#FFF9F0] hover:bg-[#FFF9F0]/10 cursor-pointer"
          >
            View Privacy Policy
          </button>
        </div>
      </section>
    </div>
  );
}
