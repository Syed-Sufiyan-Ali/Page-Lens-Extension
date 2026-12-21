# PageLens: Chrome Web Store listing (copy and paste)

How to use: open the Chrome Web Store Developer Dashboard, then for each field below, copy the text inside the box and paste it.
Upload files from the other folders: 01-Icons, 02-Screenshots, 03-Promo-Tiles.

---

## STEP 1. Upload the extension
Upload: `PageLens-2.2.0.zip`

---

## STEP 2. Store listing tab

### Name (53 of 75 letters)
```
PageLens: Website Speed, SEO & AI Originality Checker
```

### Summary (128 of 132 letters)
```
Page Insights & Website Analytics: speed, SEO, Google listing, accessibility, safety and a real Google speed test. Easy English.
```

### Description
```
PageLens is a simple page insights and website analytics tool. Open any website, click the PageLens icon, and see in plain English how fast it loads, how much memory it uses, whether Google can list it, and what to fix first. No sign-in. No jargon.

WHAT YOU CAN DO

QUICK CHECK (runs in your own Chrome, nothing is sent anywhere)
- Load time: main content, first paint, page jumps, frozen time
- Memory (RAM) used by the page and total page size
- Google listing check: robots.txt, sitemap, noindex, canonical link
- SEO basics: title, description, headings, share preview, structured data
- Accessibility check for things like missing image text and low contrast
- Safety check: HTTPS and security headers
- Image check: heavy, oversized or missing-text images
- Outside scripts (trackers and ads) that slow the page
- Phone check: viewport, tap targets and side-scroll
- Reading level of your text
- Broken link check
- "Fix these first" list, ranked by what helps most
- Compare with your last check of the same page

GOOGLE TEST
- Real Google Lighthouse scores (the same engine as PageSpeed Insights) for phone or computer
- Speed, Accessibility, Best Practice and SEO scores
- Real-user data from Google when it is available
- Simple "Google says: fix these first" tips

SIMILAR SITES
- Find other websites like the page you are on, then take a quick look at each one

RIVALS
- Find websites that compete for the same topic
- Compare up to 4 rivals with your page: speed, size, SEO and more
- Plain-English notes on what to fix first

AI REVIEW and AI CHECK
- Grade the page content and check text for originality

DOWNLOAD REPORT
- One full report as a PDF or a web page, to share with your team or client

HISTORY
- Your last 60 results stay on your computer, so you can see if things got better.

PRIVACY
- Quick Check runs inside your browser. Nothing leaves your computer.
- Google Test sends only the page address to Google (through the PageLens server).
- Similar Sites and Rivals send only the page address, title and short description to find matches. Rival pages are read by the server, not by you.
- AI Review and AI Check send content only when you press their button.
- No ads. No selling data. No account.

Works on any public website. Google Test, Similar Sites and Rivals need a public address (not localhost).

Made by Atif Ubed.
```

### Category
```
Developer Tools
```

### Language
```
English
```

### Pictures to upload
| Field | File |
|---|---|
| Store icon (128x128) | 01-Icons/store-icon-128x128.png |
| Screenshots (1280x800), in this order | 02-Screenshots/screenshot-1 to screenshot-5 |
| Small promo tile (440x280) | 03-Promo-Tiles/promo-small-440x280.png |
| Marquee promo tile (1400x560) | 03-Promo-Tiles/marquee-1400x560.png |

---

## STEP 3. Privacy tab

### Single purpose
```
Check the page the user is viewing and report its speed, indexing, SEO, accessibility, safety and quality results.
```

### activeTab and scripting
```
Run the measurements and tests inside the current tab, only when the user presses a button.
```

### storage
```
Keep the last 60 results and the last report on the user's computer.
```

### sidePanel
```
Show PageLens next to the page. The toolbar icon opens the side panel.
```

### Host permission: pagelens-api.vercel.app
```
Send the page address to the PageLens server for the Google speed test, Similar Sites and Rivals.
```

### Host permission: www.googleapis.com
```
Ask Google PageSpeed Insights directly for the speed test if the PageLens server is slow or down.
```

### Host permission: pagelens-sigma.vercel.app
```
Used for AI Review and AI Check, only when the user presses their button.
```

### Optional host permissions (http and https)
```
Asked for only when needed, so Chrome can read the page the user is checking. Not requested at install.
```

### Remote code
Choose: **No, I am not using remote code.**
```
No remote code. axe-core 4.14.1 (MPL-2.0, Deque Systems) is bundled inside the package.
```

### Data use (tick in the form)
- Website content: **Yes**
- Web history (address of the checked page): **Yes**
- Everything else (personal info, health, financial, login details, location, user activity, personal messages): **No**
- Tick all 3 promises: not sold to third parties, not used for unrelated purposes, not used for loans or credit.

### Privacy policy URL
You must add a web page address here. It should say:
```
PageLens checks the page you choose. Quick Check runs in your browser and sends nothing. Google Test sends the page address to Google. Similar Sites and Rivals send the page address, title and short description to find matching sites, and the server reads rival pages. AI Review and AI Check send page content or text only when you press their button. Your last 60 results are saved on your computer only. We do not sell data, show ads or ask you to sign in.
```

---

## Before you submit
- The screenshots use sample data (marked "Sample data shown"). Retake them from your own Chrome on a real site before you submit if you want real numbers.
- The extension must be loaded and tested in your own Chrome first.
