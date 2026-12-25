import { ArrowLeft, CheckCircle2, Globe, Lock, ShieldCheck, XCircle } from 'lucide-react';
import React from 'react';

interface PrivacyPolicyViewProps {
  onBackHome: () => void;
  onOpenInstall: () => void;
}

const FEATURE_DATA_FLOW = [
  {
    feature: 'Quick Check',
    where: 'Inside your Chrome browser only',
    sent: 'Nothing leaves your computer.',
    details:
      'Checks load time (main content, first paint, page jumps, frozen time), memory (RAM), total page size, Google listing signals (robots.txt, sitemap, noindex, canonical), SEO basics, accessibility, HTTPS & security headers, images, outside scripts, phone layout, reading level, broken links, "Fix these first" priorities, and comparison with your last check of the same page.',
  },
  {
    feature: 'Google Test',
    where: 'PageLens server or Google directly',
    sent: 'Only the public page address (URL).',
    details:
      'Runs real Google Lighthouse scores (the same engine as PageSpeed Insights) for phone or computer via pagelens-api.vercel.app. If the PageLens server is slow or down, the extension requests www.googleapis.com directly.',
  },
  {
    feature: 'Similar Sites & Rivals',
    where: 'PageLens server (pagelens-api.vercel.app)',
    sent: 'Page address (URL), title, and short description.',
    details:
      'Finds related websites and compares up to 4 competing pages for speed, size, SEO, and more. Rival pages are fetched by the server—never directly from your browser. Public addresses only (not localhost).',
  },
  {
    feature: 'AI Review & AI Check',
    where: 'AI endpoint (pagelens-sigma.vercel.app)',
    sent: 'Only when you press the button.',
    details:
      'A cleaned copy of the page is sent only when you click "Grade this page." Selected or pasted text is sent only when you click "Check Originality."',
  },
  {
    feature: 'Download Report',
    where: 'Local file on your computer',
    sent: 'Nothing is uploaded.',
    details:
      'Exports your full report as a PDF or standalone web page so you can save or share it yourself.',
  },
  {
    feature: 'History',
    where: 'Your browser storage (chrome.storage)',
    sent: 'Stays on your computer.',
    details:
      'Keeps your last 60 results and your latest report locally so you can compare progress over time. No account required.',
  },
];

const PERMISSIONS = [
  {
    name: 'activeTab & scripting',
    reason:
      'Run page measurements and tests inside the tab you are currently viewing, only when you press a button.',
  },
  {
    name: 'storage',
    reason: 'Save your last 60 check results and your last report locally on your computer.',
  },
  {
    name: 'sidePanel',
    reason: 'Display PageLens alongside the web page. Clicking the toolbar icon opens the side panel.',
  },
  {
    name: 'pagelens-api.vercel.app',
    reason:
      'Send the public page address (and title/description for Similar Sites & Rivals) to the PageLens server for Google speed tests, Similar Sites, and Rivals.',
  },
  {
    name: 'www.googleapis.com',
    reason:
      'Ask Google PageSpeed Insights directly for the speed test if the PageLens server is slow or unavailable.',
  },
  {
    name: 'pagelens-sigma.vercel.app',
    reason: 'Run AI Review ("Grade this page") and AI Check ("Check Originality") only when you press their button.',
  },
  {
    name: 'Optional host permissions (http / https)',
    reason:
      'Requested only when needed so Chrome can read the page you choose to inspect. Not requested at install time.',
  },
];

const NOT_COLLECTED = [
  'Personal information (name, email, address, phone)',
  'Health information',
  'Financial or payment information',
  'Authentication information or passwords',
  'Location data',
  'General browsing or user activity tracking',
  'Personal communications',
];

const CERTIFICATIONS = [
  'We do not sell user data to third parties.',
  'We do not use or transfer data for purposes unrelated to PageLens’s core functionality.',
  'We do not use data to determine creditworthiness or for lending purposes.',
  'No ads. No account required. No remote executable code.',
];

export function PrivacyPolicyView({ onBackHome, onOpenInstall }: PrivacyPolicyViewProps) {
  return (
    <div className="mx-auto max-w-[920px] space-y-10">
      {/* Top breadcrumb */}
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
          Extension v2.2.0 · Chrome Web Store Policy
        </span>
      </div>

      {/* Header */}
      <header className="grid gap-6 border-b border-[#DDD0C2] pb-8 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[#521B29]">
            <ShieldCheck className="h-4 w-4" />
            <span>Privacy Policy</span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#241016] sm:text-4xl">
            PageLens: Website Speed, SEO &amp; Writing Style Checker
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#5A3F47] sm:text-base">
            Plain-English explanation of what the PageLens Chrome extension reads, what stays on your computer, and what is sent only when you press a button.
          </p>
          <p className="text-xs text-[#785B63]">
            Developer: <span className="font-medium text-[#241016]">Atif Ubed</span> · Category: Developer Tools · Last updated: December 21, 2026
          </p>
        </div>
        <img
          src="/assets/aistudio/promo-small-440x280_c3c8ddd0.png"
          alt="PageLens — Page Insights & Website Analytics"
          className="aspect-[440/280] w-full max-w-[220px] shrink-0 rounded-xl border border-[#521B29]/20 object-cover shadow-[0_12px_28px_-14px_rgba(82,27,41,0.45)]"
        />
      </header>

      {/* Verbatim Chrome Web Store Summary */}
      <section className="rounded-2xl border border-[#521B29]/25 bg-[#FAF1EE] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_12px_28px_-22px_rgba(82,27,41,0.2)] space-y-1.5">
        <div className="font-mono text-xs font-semibold text-[#521B29]">
          Summary
        </div>
        <p className="text-sm leading-relaxed text-[#241016]">
          PageLens checks the page you choose. Quick Check runs in your browser and sends nothing. Google Test sends the page address to Google. Similar Sites and Rivals send the page address, title and short description to find matching sites, and the server reads rival pages. AI Review and AI Check send page content or text only when you press their button. Your last 60 results are saved on your computer only. We do not sell data, show ads or ask you to sign in.
        </p>
      </section>

      {/* Highlights strip */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl surface-plate-interactive p-5 space-y-1.5">
          <Lock className="h-4 w-4 text-[#059669]" />
          <h2 className="text-sm font-semibold text-[#241016]">Quick Check stays local</h2>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            Runs entirely inside your own Chrome browser. Nothing leaves your computer.
          </p>
        </div>
        <div className="rounded-xl surface-plate-interactive p-5 space-y-1.5">
          <Globe className="h-4 w-4 text-[#521B29]" />
          <h2 className="text-sm font-semibold text-[#241016]">No ads, no account</h2>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            No sign-in is required for the extension, and data is never sold or used for ads.
          </p>
        </div>
        <div className="rounded-xl surface-plate-interactive p-5 space-y-1.5">
          <ShieldCheck className="h-4 w-4 text-[#241016]" />
          <h2 className="text-sm font-semibold text-[#241016]">No remote code</h2>
          <p className="text-xs leading-relaxed text-[#5A3F47]">
            All executable code—including axe-core 4.14.1 (MPL-2.0, Deque Systems)—is bundled in the package.
          </p>
        </div>
      </section>

      {/* Single Purpose */}
      <section className="space-y-3 border-t border-[#DDD0C2] pt-8">
        <h2 className="font-display text-2xl font-semibold text-[#241016]">Single purpose</h2>
        <p className="text-sm leading-relaxed text-[#4A2530]">
          PageLens has one purpose: check the web page you are viewing and report its speed, Google indexing, SEO, accessibility, safety, and quality results in plain English.
        </p>
      </section>

      {/* Data Flow by Feature */}
      <section className="space-y-4 border-t border-[#DDD0C2] pt-8">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            What each feature sends
          </h2>
          <p className="mt-1 text-sm text-[#5A3F47]">
            Network requests happen only for public websites when you run the corresponding tool.
          </p>
        </div>

        <div className="divide-y divide-[#EAE1D3] rounded-2xl surface-plate overflow-hidden">
          {FEATURE_DATA_FLOW.map((item) => (
            <div key={item.feature} className="grid gap-3 p-5 transition-colors hover:bg-[#F3EDE2]/65 sm:grid-cols-[200px_1fr]">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#241016]">{item.feature}</div>
                <div className="text-xs text-[#785B63]">{item.where}</div>
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#521B29]">{item.sent}</div>
                <p className="text-sm leading-relaxed text-[#4A2530]">{item.details}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Chrome Permissions */}
      <section className="space-y-4 border-t border-[#DDD0C2] pt-8">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Permissions and why we ask for them
          </h2>
          <p className="mt-1 text-sm text-[#5A3F47]">
            Optional site permissions are not requested when you install PageLens.
          </p>
        </div>

        <div className="divide-y divide-[#EAE1D3] rounded-2xl surface-plate overflow-hidden">
          {PERMISSIONS.map((perm) => (
            <div key={perm.name} className="grid gap-2 p-5 transition-colors hover:bg-[#F3EDE2]/65 sm:grid-cols-[260px_1fr] sm:items-baseline">
              <code className="font-mono text-xs font-semibold text-[#241016]">{perm.name}</code>
              <p className="text-sm leading-relaxed text-[#4A2530]">{perm.reason}</p>
            </div>
          ))}
        </div>

        <div className="rounded-xl surface-recessed p-4 text-xs leading-relaxed text-[#4A2530]">
          <span className="font-semibold text-[#241016]">Remote code:</span> No remote code is loaded or executed.{' '}
          <span className="font-mono">axe-core 4.14.1</span> (MPL-2.0, Deque Systems) is bundled directly inside the extension ZIP.
        </div>
      </section>

      {/* Chrome Web Store Data Disclosures */}
      <section className="space-y-4 border-t border-[#DDD0C2] pt-8">
        <h2 className="font-display text-2xl font-semibold text-[#241016]">
          Data collection &amp; use disclosures
        </h2>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl surface-plate p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#241016]">Data processed on request</h3>
            <ul className="space-y-2.5 text-sm text-[#4A2530]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
                <span>
                  <strong>Website content:</strong> Page address, title, and short description for Similar Sites &amp; Rivals. A cleaned copy of the page is sent only when you press &ldquo;Grade this page.&rdquo; Text is sent only when you press &ldquo;Check Originality.&rdquo;
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#521B29]" />
                <span>
                  <strong>Web history:</strong> Only the address (URL) of the specific page you choose to check.
                </span>
              </li>
            </ul>
          </div>

          <div className="rounded-2xl surface-plate p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#241016]">Data never collected</h3>
            <ul className="space-y-2 text-sm text-[#4A2530]">
              {NOT_COLLECTED.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#785B63]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Limited Use Commitments */}
      <section className="space-y-3 border-t border-[#DDD0C2] pt-8">
        <h2 className="font-display text-2xl font-semibold text-[#241016]">
          Our commitments (Limited Use)
        </h2>
        <div className="rounded-2xl surface-plate p-5">
          <ul className="space-y-2.5 text-sm text-[#4A2530]">
            {CERTIFICATIONS.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Retention & Deletion */}
      <section className="space-y-3 border-t border-[#DDD0C2] pt-8">
        <h2 className="font-display text-2xl font-semibold text-[#241016]">
          Storage &amp; deleting your data
        </h2>
        <p className="text-sm leading-relaxed text-[#4A2530]">
          Your last 60 PageLens results and latest report are saved locally on your computer inside Chrome extension storage. You can delete them at any time by clearing the extension’s history or removing PageLens from <span className="font-mono text-xs">chrome://extensions</span>.
        </p>
        <p className="text-sm leading-relaxed text-[#4A2530]">
          If you use PageLens on a public site with Google Test, Similar Sites, Rivals, AI Review, or AI Check, only the minimum data needed to run that single request is sent to the corresponding service (<span className="font-mono text-xs">pagelens-api.vercel.app</span>, <span className="font-mono text-xs">www.googleapis.com</span>, or <span className="font-mono text-xs">pagelens-sigma.vercel.app</span>). Google Test, Similar Sites, and Rivals work only on public addresses (not localhost).
        </p>
      </section>

      {/* Footer note */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-[#DDD0C2] pt-8 text-xs text-[#5A3F47]">
        <div>
          <span className="font-semibold text-[#241016]">PageLens 2.2.0</span> · Made by Atif Ubed
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onOpenInstall}
            className="font-semibold text-[#521B29] hover:underline underline-offset-4 cursor-pointer"
          >
            Install Extension Guide
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="font-medium text-[#241016] hover:underline underline-offset-4 cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </section>
    </div>
  );
}
