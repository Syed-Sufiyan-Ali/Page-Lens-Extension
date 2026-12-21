import { Check, Download, FolderOpen, Globe, Puzzle, ShieldCheck, ToggleRight, UploadCloud } from 'lucide-react';
import React from 'react';
import { MagneticButton } from './LensMotion';

interface InstallGuideViewProps {
  onDownloadZip: (storeOnly?: boolean) => void;
  isDownloading: boolean;
}

const PACKAGE_FILES = [
  { name: 'manifest.json', role: 'Manifest V3 definition with Popup, Side Panel, and active-tab permissions' },
  { name: 'popup.html & panel.html', role: 'Crimson Burgundy & Cream Ivory UI for 400px Popup and docked Side Panel' },
  { name: 'panel.js & panel.css', role: 'Active-tab grading, AI plagiarism check, and Chrome local history' },
  { name: 'background.js', role: 'Service worker managing Side Panel docking and default API origin' },
  { name: 'content.js', role: 'Reads visible DOM structure and copy from whichever tab is currently open' },
  { name: 'icons/icon16–128.png', role: 'Bundled Burgundy & Ivory RGBA PNG icons required by Chrome Web Store' },
];

export function InstallGuideView({ onDownloadZip, isDownloading }: InstallGuideViewProps) {
  const localSteps = [
    {
      num: '01',
      title: 'Download & unzip the package',
      body: 'Grab pagelens-extension.zip and extract it into a folder you plan to keep.',
      icon: <FolderOpen className="h-4 w-4 text-[#5C1025]" />,
    },
    {
      num: '02',
      title: 'Turn on Developer mode',
      body: 'Open chrome://extensions in Chrome and flip the Developer mode switch in the top right.',
      icon: <ToggleRight className="h-4 w-4 text-[#059669]" />,
    },
    {
      num: '03',
      title: 'Load unpacked & pin PageLens',
      body: 'Select the extracted folder, pin PageLens in your toolbar, and grade any live tab.',
      icon: <Puzzle className="h-4 w-4 text-[#3B0A16]" />,
    },
  ];

  const storeSteps = [
    {
      num: '01',
      title: 'Deploy a public backend URL',
      body: 'Because the extension sends page snapshots to your PageLens API server, publish/deploy this app first so your friend’s users reach a live HTTPS address (not a private preview link).',
      icon: <Globe className="h-4 w-4 text-[#5C1025]" />,
    },
    {
      num: '02',
      title: 'Send your friend the ZIPs',
      body: 'Send pagelens-webstore.zip (clean runtime-only bundle) for upload, plus pagelens-extension.zip which contains STORE_LISTING.md with ready-to-paste copy and permission notes.',
      icon: <UploadCloud className="h-4 w-4 text-[#5C1025]" />,
    },
    {
      num: '03',
      title: 'Upload in Chrome Web Store Dashboard',
      body: 'From their licensed developer account, open chrome.google.com/webstore/devconsole, click New Item, upload pagelens-webstore.zip, and add a 1280×800 screenshot plus a privacy policy link.',
      icon: <ShieldCheck className="h-4 w-4 text-[#059669]" />,
    },
  ];

  return (
    <div className="space-y-10">
      {/* Hero Download Banner — Crimson Burgundy Signature Card */}
      <div className="grid gap-6 overflow-hidden rounded-2xl border border-[#3B0A16] bg-[#3B0A16] p-6 text-[#FAF7F4] sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <img
            src="/assets/aistudio/promo-small-440x280_c3c8ddd0.png"
            alt="PageLens — Page Insights & Website Analytics"
            className="aspect-[440/280] w-full max-w-[220px] shrink-0 rounded-xl border border-[#FAF7F4]/20 object-cover shadow-[0_12px_32px_-12px_rgba(20,4,8,0.65)]"
          />
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#E8CDD4]">
              Manifest V3 · Popup + Side Panel · Chrome & Edge
            </div>
            <h1 className="font-display text-3xl font-semibold text-[#FAF7F4]">
              Install or publish PageLens
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#EEDEE2]">
              Download the standard package for local testing and sharing with STORE_LISTING.md, or grab the clean runtime-only ZIP built for direct upload to the Chrome Web Store.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col shrink-0">
          <MagneticButton
            type="button"
            onClick={() => onDownloadZip(true)}
            disabled={isDownloading}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#FAF7F4] px-5 py-2.5 text-sm font-semibold text-[#3B0A16] transition-colors hover:bg-[#F1E6D6] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{isDownloading ? 'Packaging...' : 'Store Upload ZIP'}</span>
          </MagneticButton>
          <button
            type="button"
            onClick={() => onDownloadZip(false)}
            disabled={isDownloading}
            className="flex items-center justify-center gap-2 rounded-lg border border-[#FAF7F4]/35 px-5 py-2 text-xs font-semibold text-[#FAF7F4] transition-colors hover:bg-[#FAF7F4]/12 disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Full Kit (with Docs)</span>
          </button>
        </div>
      </div>

      {/* Share & Publish to Google Chrome Web Store */}
      <div className="space-y-4">
        <div className="border-b border-[#E5D8CE] pb-3">
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Sharing with a friend to publish on Google
          </h2>
          <p className="mt-1 text-sm text-[#5E4B50]">
            What to prepare before handing the extension off to a licensed Chrome Web Store developer account.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {storeSteps.map((step) => (
            <div
              key={step.num}
              className="flex flex-col gap-3 rounded-xl border border-[#E5D8CE] bg-[#FFFFFF] p-5"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#5C1025] tabular-nums">
                  {step.num}
                </span>
                {step.icon}
              </div>
              <h3 className="font-display text-base font-semibold text-[#241016]">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-[#5E4B50]">{step.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Try Locally in 3 Steps */}
      <div className="space-y-4">
        <div className="border-b border-[#E5D8CE] pb-3">
          <h2 className="font-display text-2xl font-semibold text-[#241016]">
            Or test it unpacked right now
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {localSteps.map((step) => (
            <div
              key={step.num}
              className="flex flex-col gap-3 rounded-xl border border-[#E5D8CE] bg-[#F3ECE5]/55 p-5"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[#82776F] tabular-nums">
                  {step.num}
                </span>
                {step.icon}
              </div>
              <h3 className="font-display text-base font-semibold text-[#241016]">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-[#5E4B50]">{step.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Package Contents Table */}
      <div className="overflow-hidden rounded-2xl border border-[#E5D8CE] bg-[#FFFFFF]">
        <div className="flex items-center justify-between border-b border-[#E5D8CE] bg-[#F3ECE5] px-5 py-3 text-xs font-medium text-[#5E4B50]">
          <span>Inside the Manifest V3 package</span>
          <span className="font-mono font-semibold text-[#059669]">Chrome Web Store ready</span>
        </div>
        <div className="divide-y divide-[#EFE6DD]">
          {PACKAGE_FILES.map((file) => (
            <div
              key={file.name}
              className="grid gap-2 px-5 py-3.5 text-sm sm:grid-cols-[220px_1fr] sm:items-center"
            >
              <span className="flex items-center gap-2 font-mono text-xs font-medium text-[#241016]">
                <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                {file.name}
              </span>
              <span className="text-[#5E4B50]">{file.role}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-[#82776F]">
        Tip: Your friend can also update the live backend URL anytime inside the extension’s <strong className="text-[#241016]">Server</strong> button, or edit <span className="font-mono">background.js</span> / <span className="font-mono">panel.js</span> before uploading to Chrome Web Store.
      </p>
    </div>
  );
}
