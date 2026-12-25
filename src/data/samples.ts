import type { SampleSitePreset } from '../types/audit';

export const PAGELENS_ICON_SRC = '/src/assets/images/pagelens_icon_1797673648595.jpg';

export const SAMPLE_SITES: SampleSitePreset[] = [
  {
    id: 'roast-and-grain',
    name: 'Roast & Grain',
    url: 'https://roastandgrain.coffee',
    tagline: 'Craft specialty coffee roaster with crisp semantic markup and human copy',
    badgeLabel: 'Editorial Craft',
    heroImage: '/src/assets/images/sample_roaster_hero_1797673649407.jpg',
    previewTheme: 'roaster',
    copyText:
      'We roast small batches every Tuesday behind the old timber warehouse in Portland. Most mornings start with two cupping spoons, a damp notebook, and arguments over whether the washed Ethiopian lot tastes closer to bergamot or green plum. We ship bags within forty-eight hours of pulling them off the cooling tray—no nitrogen-flushed warehouse stock, no fake scarcity countdowns. Stop by the counter on SE Morrison if you want to pull your own shot with our roasters before noon.',
    html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Roast &amp; Grain — Small-Batch Coffee in Portland</title>
  <meta name="description" content="Small-batch single-origin coffee roasted Tuesdays in Portland and shipped within 48 hours.">
  <link rel="canonical" href="https://roastandgrain.coffee/">
  <meta property="og:title" content="Roast &amp; Grain">
  <meta property="og:description" content="Small-batch single-origin coffee roasted Tuesdays in Portland.">
  <link rel="stylesheet" href="/assets/main.css">
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to content</a>
  <header>
    <nav aria-label="Primary">
      <a href="/">Roast &amp; Grain</a>
      <a href="/beans">Current Harvest</a>
      <a href="/bar">Brew Bar</a>
      <a href="/wholesale">Wholesale</a>
      <a href="/cart">Bag (2)</a>
    </nav>
  </header>
  <main id="main-content">
    <section>
      <h1>Roasted Tuesday. Brewed by Friday.</h1>
      <p>We roast small batches every Tuesday behind the old timber warehouse in Portland. Most mornings start with two cupping spoons, a damp notebook, and arguments over whether the washed Ethiopian lot tastes closer to bergamot or green plum.</p>
      <img src="/hero.jpg" alt="Barista preparing a ceramic pour-over on a dark walnut coffee bar" loading="eager">
      <a href="/beans">Shop This Week's Roast</a>
    </section>
    <section>
      <h2>How we ship fresh</h2>
      <p>We ship bags within forty-eight hours of pulling them off the cooling tray—no nitrogen-flushed warehouse stock, no fake scarcity countdowns. Stop by the counter on SE Morrison if you want to pull your own shot with our roasters before noon.</p>
      <form>
        <label for="email">Roast dispatch email</label>
        <input id="email" type="email" name="email" placeholder="you@example.com">
        <button type="submit">Send Tuesday Notes</button>
      </form>
    </section>
  </main>
  <footer>
    <p>412 SE Morrison St, Portland · Open daily 7 AM to 3 PM</p>
  </footer>
</body>
</html>`,
  },
  {
    id: 'kestrel-dev',
    name: 'Kestrel Docs',
    url: 'https://kestreldev.tools',
    tagline: 'Minimal dark developer tool landing page with a few accessibility and perf gaps',
    badgeLabel: 'Indie DevTool',
    heroImage: '/src/assets/images/sample_studio_desk_1797673649697.jpg',
    previewTheme: 'studio',
    copyText:
      'Kestrel watches local API latency and catches slow database queries before they hit staging. Install the CLI in one line and stream flamegraphs straight to your terminal without shipping traces to a third-party dashboard. Teams switching from hosted APMs usually cut their local debugging loop in half. We still need to finish Windows ARM support, and the docs search gets flaky on giant monorepos, so drop an issue if you hit a weird edge case.',
    html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kestrel — Local API Latency Profiler</title>
  <link rel="stylesheet" href="/css/app.css">
  <link rel="stylesheet" href="/css/syntax.css">
  <script src="/js/analytics.js"></script>
  <script src="/js/tracker.js"></script>
  <script src="/js/bundle.js"></script>
</head>
<body>
  <header>
    <div>Kestrel</div>
    <nav>
      <a href="/docs">Docs</a>
      <a href="/pricing">Pricing</a>
      <a href="/changelog">Changelog</a>
    </nav>
  </header>
  <main>
    <h1>Spot slow queries before staging breaks.</h1>
    <h4>Built for backend engineers tired of bloated cloud dashboards.</h4>
    <p>Kestrel watches local API latency and catches slow database queries before they hit staging. Install the CLI in one line and stream flamegraphs straight to your terminal without shipping traces to a third-party dashboard.</p>
    <img src="/desk.jpg">
    <img src="/chart.png">
    <button onclick="copyCmd()">Copy Install Command</button>
    <p>Teams switching from hosted APMs usually cut their local debugging loop in half. We still need to finish Windows ARM support, and the docs search gets flaky on giant monorepos, so drop an issue if you hit a weird edge case.</p>
    <form>
      <input type="text" placeholder="Enter work email for beta invites">
      <button type="submit">Join Beta</button>
    </form>
  </main>
</body>
</html>`,
  },
  {
    id: 'synergyflow-ai',
    name: 'SynergyFlow AI',
    url: 'https://synergyflow-demo.example',
    tagline: 'Over-templated AI SaaS page loaded with stock buzzwords and DOM issues',
    badgeLabel: 'Stock-Copy Stress Test',
    previewTheme: 'generic-ai',
    copyText:
      "In today's fast-paced digital landscape, businesses must seamlessly unlock the power of next-generation intelligence to stay ahead of the curve. SynergyFlow AI is a revolutionary game-changer designed to elevate your workflow and empower your team with holistic, cutting-edge synergy. Delve into a comprehensive suite of robust solutions that effortlessly navigate the complexities of modern collaboration. Furthermore, our meticulously crafted platform stands as a testament to transformative innovation, fostering a vibrant ecosystem where productivity knows no bounds. Moreover, it is important to note that teams leverage our paradigm shift to unleash unprecedented growth. In conclusion, embark on your journey today and harness the power of the future.",
    html: `<!doctype html>
<html>
<head>
  <title>Home</title>
  <script src="/a.js"></script>
  <script src="/b.js"></script>
  <script src="/c.js"></script>
  <script src="/d.js"></script>
  <script src="/e.js"></script>
  <script src="/f.js"></script>
  <style>.hero{color:#888;background:#999}</style>
  <style>.box{padding:4px}</style>
</head>
<body>
  <div class="nav">
    <a href="#"></a>
    <a href="#">Solutions</a>
    <a href="#">Platform</a>
    <a href="#">Resources</a>
    <a href="#">Contact</a>
  </div>
  <div class="hero">
    <h1>Unlock Your Digital Landscape</h1>
    <h1>Elevate Your Workflow Seamlessly</h1>
    <h5>A Revolutionary Game-Changer for Every Team</h5>
    <p>In today's fast-paced digital landscape, businesses must seamlessly unlock the power of next-generation intelligence to stay ahead of the curve. SynergyFlow AI is a revolutionary game-changer designed to elevate your workflow and empower your team with holistic, cutting-edge synergy.</p>
    <p>Delve into a comprehensive suite of robust solutions that effortlessly navigate the complexities of modern collaboration. Furthermore, our meticulously crafted platform stands as a testament to transformative innovation, fostering a vibrant ecosystem where productivity knows no bounds.</p>
    <p>Moreover, it is important to note that teams leverage our paradigm shift to unleash unprecedented growth. In conclusion, embark on your journey today and harness the power of the future.</p>
    <img src="/banner1.png">
    <img src="/banner2.png">
    <img src="/banner3.png">
    <button></button>
    <input type="email" placeholder="email">
    <input type="text" placeholder="company">
  </div>
</body>
</html>`,
  },
];
