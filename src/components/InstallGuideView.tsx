import {
  ArrowUpRight,
  Check,
  Chrome,
  HelpCircle,
  Pin,
  Puzzle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import React from 'react';
import { CHROME_WEBSTORE_URL } from '../lib/extensionLink';

interface InstallGuideViewProps {
  onOpenPrivacy: () => void;
  onOpenSupport: () => void;
}

const INCLUDED_FEATURES = [
  { name: 'Quick Check', role: 'Runs inside your Chrome: speed timings, memory (RAM), SEO basics, Google listing, accessibility, HTTPS & headers, images, and broken links' },
  { name: 'Google Test', role: 'Real Google Lighthouse Speed, Accessibility, Best Practice, and SEO scores for phone or computer' },
  { name: 'Similar Sites', role: 'Discover related websites and take a quick look at their title, copy, and share tags' },
  { name: 'Rivals', role: 'Compare up to 4 competing websites side by side across speed, size, SEO, words, and structured data' },
  { name: 'AI Review & AI Check', role: 'Grade page content quality and check text for AI originality only when you press their button' },
  { name: 'Reports & History', role: 'Download full PDF or HTML reports and keep your last 60 checks privately on your computer' },
];

export function InstallGuideView({ onOpenPrivacy, onOpenSupport }: InstallGuideViewProps) {
  const steps = [
    {
      num: '01',
      title: 'Add PageLens from Chrome Web Store',
      body: 'Click "Add Extension" above to open the official Chrome Web Store listing and press "Add to Chrome."',
      icon: <Chrome className="h-4 w-4 text-[#521B29]" />,
    },
    {
      num: '02',
      title: 'Pin PageLens to your toolbar',
      body: 'Open Chrome’s Extensions puzzle icon in the top-right bar and pin PageLens for one-click access on any site.',
      icon: <Pin className="h-4 w-4 text-[#059669]" />,
    },
    {
      num: '03',
      title: 'Check any page in Side Panel',
      body: 'Click the PageLens icon on any webpage to open the docked side panel and run Quick Check, Google Test, or Rivals.',
      icon: <Sparkles className="h-4 w-4 text-[#762B3C]" />,
    },
  ];

  return (
    <div className="space-y-10">
      {/* Hero Banner */}
      <div className="relative grid gap-6 overflow-hidden rounded-2xl surface-burgundy p-6 text-[#FFF9F0] sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
        <span className="pointer-events-none absolute top-3 left-3 h-3 w-3 border-t border-l border-[#FFF9F0]/35" />
        <span className="pointer-events-none absolute right-3 bottom-3 h-3 w-3 border-r border-b border-[#FFF9F0]/35" />

        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <img
            src="/assets/aistudio/promo-small-440x280_c3c8ddd0.png"
            alt="PageLens — Page Insights & Website Analytics"
            className="aspect-[440/280] w-full max-w-[220px] shrink-0 rounded-xl border border-[#FFF9F0]/25 object-cover shadow-[0_12px_32px_-12px_rgba(20,4,8,0.65)]"
          />
          <div className="space-y-2">
            <div className="font-mono text-xs font-medium text-[#EEDEE2]">
              Version 2.2.0 · Available on Chrome Web Store · By Atif Ubed
            </div>
            <h1 className="font-display text-3xl font-semibold text-[#FFF9F0]">
              Add the PageLens Chrome Extension
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#EEDEE2]">
              Page Insights &amp; Website Analytics: speed, SEO, Google listing, accessibility, safety and a real Google speed test in easy English. No sign-in required.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col shrink-0">
          <a
            href={CHROME_WEBSTORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-lg bg-[#FFF9F0] px-5 py-2.5 text-sm font-semibold text-[#521B29] transition-colors hover:bg-[#F3EDE2] whitespace-nowrap cursor-pointer"
          >
            <Puzzle className="h-4 w-4" />
            <span>Add Extension</span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenSupport}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#FFF9F0]/35 px-3.5 py-2 text-xs font-semibold text-[#FFF9F0] transition-colors hover:bg-[#FFF9F0]/12 whitespace-nowrap cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Support</span>
            </button>
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#FFF9F0]/35 px-3.5 py-2 text-xs font-semibold text-[#FFF9F0] transition-colors hover:bg-[#FFF9F0]/12 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Privacy</span>
            </button>
          </div>
        </div>
      </div>

      {/* Add in 3 Steps */}
      <div className="space-y-4">
        <div className="border-b border-[#DDD0C2] pb-3">
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Get started in 3 steps
          </h2>
          <p className="mt-1 text-sm text-[#5A3F47]">
            Works on Chrome, Edge, Brave, and Chromium browsers via Chrome Web Store.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {steps.map((step) => (
            <div
              key={step.num}
              className="relative flex flex-col gap-3 rounded-xl surface-plate-interactive p-5"
            >
              <span className="pointer-events-none absolute top-2 left-2 h-2 w-2 border-t border-l border-[#521B29]/25" />
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#521B29] tabular-nums">
                  {step.num}
                </span>
                {step.icon}
              </div>
              <h3 className="font-display text-base font-semibold text-[#241016]">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-[#5A3F47]">{step.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* What's Inside */}
      <div className="overflow-hidden rounded-2xl surface-plate">
        <div className="flex items-center justify-between border-b border-[#DDD0C2] bg-[#EAE1D3]/80 px-5 py-3 text-xs font-semibold text-[#241016]">
          <span>What’s inside PageLens 2.2.0</span>
          <span className="font-mono font-semibold text-[#059669]">Live on Chrome Web Store</span>
        </div>
        <div className="divide-y divide-[#EAE1D3]">
          {INCLUDED_FEATURES.map((item) => (
            <div
              key={item.name}
              className="grid gap-2 px-5 py-3.5 text-sm transition-colors hover:bg-[#F3EDE2]/65 sm:grid-cols-[200px_1fr] sm:items-center"
            >
              <span className="flex items-center gap-2 font-mono text-xs font-medium text-[#241016]">
                <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                {item.name}
              </span>
              <span className="text-[#5A3F47]">{item.role}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Team & Extension Credits */}
      <div className="rounded-2xl surface-recessed px-6 py-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[#241016]">
            Team &amp; Extension Credits
          </h2>
          <span className="text-xs font-medium text-[#521B29]">
            Special thanks to Atif Ubed Soomro for the Chrome Extension
          </span>
        </div>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl surface-plate px-4 py-3">
            <p className="text-xs font-medium text-[#785B63]">
              Lead Developers
            </p>
            <p className="mt-1 font-medium text-[#241016]">
              Syed Sufiyan Ali &amp; Atif Ubed Soomro
            </p>
          </div>
          <div className="rounded-xl surface-plate px-4 py-3">
            <p className="text-xs font-medium text-[#785B63]">
              Co-Developers
            </p>
            <p className="mt-1 font-medium text-[#241016]">
              Arham Qureshi &amp; Bilal Abbasi
            </p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-[#5A3F47]">
          Special thanks to <span className="font-semibold text-[#241016]">Atif Ubed Soomro</span> for his dedicated work engineering and shipping the PageLens Chrome Extension experience.
        </p>
      </div>
    </div>
  );
}
