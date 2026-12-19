import JSZip from 'jszip';
import { generatePageLensIconPng } from './iconPng.ts';

function sanitizeOrigin(origin: string): string {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // ignore invalid origin
  }
  return 'http://localhost:3000';
}

export async function buildExtensionZipBuffer(
  defaultApiOrigin: string,
  storeOnly = false,
): Promise<Buffer> {
  const apiOrigin = sanitizeOrigin(defaultApiOrigin);
  const zip = new JSZip();

  const manifest = {
    manifest_version: 3,
    name: 'PageLens: Website & AI Originality Grader',
    short_name: 'PageLens',
    version: '1.0.0',
    description:
      'Grade any Chrome tab for UI/UX, practicality, aesthetics, performance, accessibility, and AI writing originality.',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel'],
    host_permissions: ['<all_urls>'],
    action: {
      default_title: 'Open PageLens',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    side_panel: {
      default_path: 'panel.html',
    },
    background: {
      service_worker: 'background.js',
    },
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
  };

  const backgroundJs = `chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['apiOrigin'], (res) => {
    if (!res.apiOrigin) {
      chrome.storage.local.set({ apiOrigin: ${JSON.stringify(apiOrigin)} });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'OPEN_SIDE_PANEL') {
    if (chrome.sidePanel && msg.windowId) {
      chrome.sidePanel.open({ windowId: msg.windowId }).then(() => {
        sendResponse({ ok: true });
      }).catch((err) => {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Unable to open side panel' });
      });
      return true;
    }
  }
});
`;

  const contentScriptSource = `(() => {
  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
  const html = document.documentElement.outerHTML.slice(0, 180000);
  const text = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 12000);
  return {
    url: location.href,
    title: document.title || location.hostname,
    html,
    text,
    viewportWidth: window.innerWidth,
  };
})();`;

  const panelCss = `:root {
  color-scheme: light;
  --bg: #fbf7f0;
  --surface: #ffffff;
  --soft: #f4ece0;
  --border: #e3d6c3;
  --ink: #1B1918;
  --muted: #664b52;
  --burgundy: #6b1228;
  --burgundy-deep: #4a0d1c;
  --emerald: #1a6a4a;
  --amber: #9a5a13;
  --crimson: #a8163a;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.45;
}
body.popup {
  width: 400px;
  min-height: 520px;
  max-height: 600px;
  overflow-y: auto;
}
body.sidepanel {
  min-height: 100vh;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: var(--burgundy-deep);
  color: #fbf7f0;
  position: sticky;
  top: 0;
  z-index: 10;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 15px;
  letter-spacing: -0.01em;
}
.brand img {
  width: 22px;
  height: 22px;
  border-radius: 6px;
}
.header-actions {
  display: flex;
  gap: 6px;
}
.ghost-btn {
  background: rgba(251, 247, 240, 0.1);
  border: 1px solid rgba(251, 247, 240, 0.25);
  color: #fbf7f0;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
}
.ghost-btn:hover {
  background: rgba(251, 247, 240, 0.2);
}
.card .ghost-btn {
  background: var(--soft);
  border-color: var(--border);
  color: var(--ink);
}
.card .ghost-btn:hover {
  border-color: var(--burgundy);
}
.wrap {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.tab-bar {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: var(--soft);
  border: 1px solid var(--border);
  border-radius: 8px;
}
.tab-btn {
  flex: 1;
  background: transparent;
  border: 0;
  color: var(--muted);
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.tab-btn.active {
  background: var(--burgundy);
  color: #fbf7f0;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.primary-btn {
  width: 100%;
  background: var(--burgundy);
  color: #fbf7f0;
  border: 0;
  border-radius: 8px;
  padding: 9px 14px;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}
.primary-btn:hover {
  background: #530d1e;
}
.primary-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}
.input, textarea {
  width: 100%;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--ink);
  padding: 8px 10px;
  font-size: 12px;
  font-family: inherit;
}
textarea { min-height: 92px; resize: vertical; }
.dials {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
}
.dial {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 4px;
  text-align: center;
}
.dial-val {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 15px;
  font-weight: 700;
}
.dial-label {
  font-size: 10px;
  color: var(--muted);
  margin-top: 2px;
}
.emerald { color: var(--emerald); }
.amber { color: var(--amber); }
.crimson { color: var(--crimson); }
.muted { color: var(--muted); font-size: 12px; }
.error {
  color: #7d0f2b;
  background: rgba(168, 22, 58, 0.08);
  border: 1px solid rgba(168, 22, 58, 0.3);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}
.finding {
  border-top: 1px solid var(--border);
  padding-top: 8px;
  margin-top: 8px;
}
.finding:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.hidden { display: none; }
.overall-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.grade-big {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.sentence {
  border-top: 1px solid var(--border);
  padding-top: 8px;
  margin-top: 8px;
}
.sentence:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
`;

  const panelMarkup = (mode: 'popup' | 'sidepanel') => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PageLens</title>
  <link rel="stylesheet" href="panel.css" />
</head>
<body class="${mode}">
  <header class="header">
    <div class="brand">
      <img src="icons/icon48.png" alt="PageLens" />
      <span>PageLens</span>
    </div>
    <div class="header-actions">
      ${mode === 'popup' ? '<button id="dock-btn" class="ghost-btn" type="button">Side Panel</button>' : ''}
      <button id="settings-btn" class="ghost-btn" type="button">Server</button>
    </div>
  </header>
  <main class="wrap">
    <section id="settings-box" class="card hidden">
      <label class="muted" for="api-origin">PageLens API Server URL</label>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <input id="api-origin" class="input" type="url" placeholder="${apiOrigin}" />
        <button id="save-origin-btn" class="ghost-btn" type="button">Save</button>
      </div>
    </section>

    <div class="tab-bar">
      <button class="tab-btn active" data-tab="grade" type="button">Grade Tab</button>
      <button class="tab-btn" data-tab="originality" type="button">AI Check</button>
      <button class="tab-btn" data-tab="history" type="button">History</button>
    </div>

    <div id="error-box" class="error hidden"></div>

    <section id="tab-grade">
      <div class="card">
        <div id="active-tab-meta" class="muted" style="margin-bottom:10px;">Ready to inspect the active tab.</div>
        <button id="scan-tab-btn" class="primary-btn" type="button">Grade Current Tab</button>
      </div>
      <div id="grade-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-originality" class="hidden">
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <textarea id="copy-input" placeholder="Paste text to check AI likelihood, boilerplate, and sentence originality — or scan the active tab first."></textarea>
        <button id="scan-copy-btn" class="primary-btn" type="button">Check Originality</button>
      </div>
      <div id="orig-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-history" class="hidden">
      <div id="history-list" style="display:flex;flex-direction:column;gap:8px;"></div>
    </section>
  </main>
  <script src="panel.js"></script>
</body>
</html>`;

  const panelJs = `const DEFAULT_ORIGIN = ${JSON.stringify(apiOrigin)};

function toneClass(score) {
  if (score >= 78) return 'emerald';
  if (score >= 58) return 'amber';
  return 'crimson';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(msg) {
  const box = document.getElementById('error-box');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function getOrigin() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiOrigin'], (res) => {
      resolve((res.apiOrigin || DEFAULT_ORIGIN).replace(/\\/+$/, ''));
    });
  });
}

function saveToHistory(entry) {
  chrome.storage.local.get(['history'], (res) => {
    const list = Array.isArray(res.history) ? res.history : [];
    list.unshift(entry);
    chrome.storage.local.set({ history: list.slice(0, 25) });
  });
}

function renderAudit(data) {
  const root = document.getElementById('grade-results');
  root.textContent = '';

  const hero = el('div', 'card');
  const row = el('div', 'overall-row');
  row.appendChild(el('span', 'grade-big ' + toneClass(data.overallScore), data.overallGrade));
  row.appendChild(el('span', 'mono ' + toneClass(data.overallScore), data.overallScore + ' / 100'));
  hero.appendChild(row);
  hero.appendChild(el('div', '', data.verdictTitle));
  hero.appendChild(el('div', 'muted', data.executiveSummary));
  root.appendChild(hero);

  const dials = el('div', 'dials');
  ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'].forEach((id) => {
    const p = data.pillars[id];
    const d = el('div', 'dial');
    d.appendChild(el('div', 'dial-val ' + toneClass(p.score), String(p.score)));
    d.appendChild(el('div', 'dial-label', p.shortName));
    dials.appendChild(d);
  });
  root.appendChild(dials);

  if (data.originality) {
    const origCard = el('div', 'card');
    origCard.appendChild(el('div', 'mono ' + toneClass(data.originality.originalityScore),
      'Originality ' + data.originality.originalityScore + '% · ' + data.originality.verdict));
    origCard.appendChild(el('div', 'muted', data.originality.summary));
    root.appendChild(origCard);
  }

  const winsCard = el('div', 'card');
  winsCard.appendChild(el('strong', '', 'Top Fixes'));
  (data.quickWins || []).slice(0, 4).forEach((win) => {
    winsCard.appendChild(el('div', 'finding muted', '• ' + win));
  });
  root.appendChild(winsCard);
}

function renderOriginality(report) {
  const root = document.getElementById('orig-results');
  root.textContent = '';

  const summary = el('div', 'card');
  summary.appendChild(el('div', 'overall-row'));
  summary.firstChild.appendChild(el('span', 'grade-big ' + toneClass(report.originalityScore), report.originalityScore + '%'));
  summary.firstChild.appendChild(el('span', 'mono ' + toneClass(report.originalityScore), report.verdict));
  summary.appendChild(el('div', 'muted', report.summary));
  root.appendChild(summary);

  const sCard = el('div', 'card');
  (report.sentences || []).slice(0, 8).forEach((s) => {
    const item = el('div', 'sentence');
    const flagCls = s.flag === 'original' ? 'emerald' : (s.flag === 'ai-pattern' ? 'crimson' : 'amber');
    item.appendChild(el('div', 'mono ' + flagCls, s.flag.toUpperCase() + ' · ' + s.confidence + '%'));
    item.appendChild(el('div', '', s.text));
    item.appendChild(el('div', 'muted', s.reason));
    if (s.rewrite && s.flag !== 'original') {
      item.appendChild(el('div', 'muted', 'Rewrite: ' + s.rewrite));
    }
    sCard.appendChild(item);
  });
  root.appendChild(sCard);
}

function renderHistory() {
  const root = document.getElementById('history-list');
  root.textContent = '';
  chrome.storage.local.get(['history'], (res) => {
    const list = Array.isArray(res.history) ? res.history : [];
    if (!list.length) {
      root.appendChild(el('div', 'card muted', 'No saved scans yet. Grade a tab to populate local history.'));
      return;
    }
    list.forEach((item) => {
      const card = el('div', 'card');
      const row = el('div', 'overall-row');
      row.appendChild(el('strong', '', item.title));
      row.appendChild(el('span', 'mono ' + toneClass(item.score), item.score + '/100'));
      card.appendChild(row);
      card.appendChild(el('div', 'muted', item.type + ' · ' + new Date(item.createdAt).toLocaleString()));
      root.appendChild(card);
    });
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById('tab-grade').classList.toggle('hidden', target !== 'grade');
    document.getElementById('tab-originality').classList.toggle('hidden', target !== 'originality');
    document.getElementById('tab-history').classList.toggle('hidden', target !== 'history');
    if (target === 'history') renderHistory();
  });
});

document.getElementById('settings-btn').addEventListener('click', async () => {
  const box = document.getElementById('settings-box');
  box.classList.toggle('hidden');
  document.getElementById('api-origin').value = await getOrigin();
});

document.getElementById('save-origin-btn').addEventListener('click', () => {
  const val = document.getElementById('api-origin').value.trim().replace(/\\/+$/, '');
  if (!/^https?:\\/\\//i.test(val)) {
    showError('Server URL must start with http:// or https://');
    return;
  }
  chrome.storage.local.set({ apiOrigin: val }, () => {
    showError('');
    document.getElementById('settings-box').classList.add('hidden');
  });
});

const dockBtn = document.getElementById('dock-btn');
if (dockBtn) {
  dockBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.windowId) {
      chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL', windowId: tab.windowId });
    }
  });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (tab && tab.url) {
    document.getElementById('active-tab-meta').textContent = tab.title + ' — ' + tab.url;
  }
});

document.getElementById('scan-tab-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-tab-btn');
  showError('');
  btn.disabled = true;
  btn.textContent = 'Scanning page...';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('No active browser tab found.');
    const origin = await getOrigin();

    let payload;
    if (tab.url && /^https?:\\/\\//i.test(tab.url)) {
      const injected = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const html = document.documentElement.outerHTML.slice(0, 180000);
          const text = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 12000);
          return { url: location.href, title: document.title || location.hostname, html, text };
        },
      });
      const snapshot = injected && injected[0] && injected[0].result;
      if (snapshot && snapshot.html) {
        payload = { mode: 'html', url: snapshot.url, title: snapshot.title, html: snapshot.html };
      } else {
        payload = { mode: 'url', url: tab.url, title: tab.title };
      }
    } else {
      throw new Error('Open a standard http:// or https:// web page to grade it.');
    }

    const res = await fetch(origin + '/api/grade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not grade this tab.');

    renderAudit(data);
    saveToHistory({
      id: data.id,
      type: 'Full Audit',
      title: data.title,
      score: data.overallScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Scan failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Grade Current Tab';
  }
});

document.getElementById('scan-copy-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-copy-btn');
  const text = document.getElementById('copy-input').value.trim();
  showError('');
  if (text.length < 40) {
    showError('Paste at least 40 characters of copy to analyze originality.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Analyzing copy...';
  try {
    const origin = await getOrigin();
    const res = await fetch(origin + '/api/plagiarism', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sourceLabel: 'Chrome Extension Snippet' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Originality check failed.');
    renderOriginality(data);
    saveToHistory({
      id: data.id,
      type: 'AI Check',
      title: 'Originality Check',
      score: data.originalityScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Originality check failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Check Originality';
  }
});
`;

  const readme = `# PageLens Chrome Extension (Manifest V3)

Grade any active website tab across UI/UX, Practicality, Aesthetics, Performance, and Accessibility—plus an AI plagiarism & originality checker.

## Install in Chrome (3 Steps)

1. Unzip this folder somewhere permanent on your computer.
2. Open \`chrome://extensions\` in Google Chrome and toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this unzipped folder.

Pin **PageLens** from your Chrome toolbar puzzle menu to open it as a Popup or dock it into the Side Panel while browsing.

## API Server Configuration

This package is pre-pointed to:
\`${apiOrigin}\`

You can change the backend URL anytime using the **Server** button inside the extension header.
`;

  const storeListing = `# Chrome Web Store Publishing Pack — PageLens

Use these ready-to-paste fields when uploading \`pagelens-extension.zip\` in the Chrome Web Store Developer Dashboard (https://chrome.google.com/webstore/devconsole).

## 1. Before You Submit
- Ensure the backend grading server URL (\`${apiOrigin}\`) is publicly accessible (use a published/deployed URL rather than a private preview URL).
- Prepare at least 1 screenshot at **1280×800** (or 640×400) showing the popup or side panel grading a real website.
- Prepare a **440×280** small promo tile (optional for basic listing, recommended).
- Host a brief **Privacy Policy URL** explaining that page snapshots are sent only when the user clicks "Grade Current Tab" and are not sold or stored on the server.
- Note: Chrome Web Store rejects ZIP files containing unused dev markdown files if flagged in strict review—remove \`README.md\` and \`STORE_LISTING.md\` before re-zipping if Google requests a clean bundle, or keep only runtime files (\`manifest.json\`, \`*.js\`, \`*.html\`, \`*.css\`, \`icons/\`).

## 2. Store Listing Copy
- **Name**: PageLens: Website & AI Originality Grader
- **Short Summary**: Grade any Chrome tab for UI/UX, practicality, aesthetics, performance, accessibility, and AI writing originality.
- **Category**: Developer Tools (or Productivity)
- **Single Purpose Statement**: PageLens inspects the user's active webpage on demand to provide five-pillar design/accessibility grades and AI writing originality feedback.

## 3. Permission Justifications
- \`activeTab\`: Reads the URL, title, and visible DOM snapshot of the active tab only after the user clicks Grade Current Tab.
- \`scripting\`: Extracts structured page markup and text from the active tab for grading without requiring continuous background access.
- \`storage\`: Saves the user's preferred API server URL and recent local audit history inside Chrome.
- \`sidePanel\`: Lets users dock PageLens beside any open tab for persistent side-by-side audits.
- \`host_permissions (<all_urls>)\`: Required so the user can choose to grade any http/https website on demand via the extension button, plus communicate with the configured grading backend.

## 4. Data Usage Disclosure
- **Website content**: Transmitted solely to the configured PageLens backend when the user initiates a scan; never collected in the background.
- **Remote code**: None. All scripts are bundled locally inside the extension package.
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('background.js', backgroundJs);
  zip.file('content.js', contentScriptSource);
  zip.file('panel.css', panelCss);
  zip.file('popup.html', panelMarkup('popup'));
  zip.file('panel.html', panelMarkup('sidepanel'));
  zip.file('panel.js', panelJs);

  if (!storeOnly) {
    zip.file('README.md', readme);
    zip.file('STORE_LISTING.md', storeListing);
  }

  zip.file('icons/icon16.png', generatePageLensIconPng(16));
  zip.file('icons/icon48.png', generatePageLensIconPng(48));
  zip.file('icons/icon128.png', generatePageLensIconPng(128));

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
