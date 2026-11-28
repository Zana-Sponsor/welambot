# Welambot

Auto-replies for Facebook and Instagram comments: random reply texts so Meta does not flag them as spam, an optional private message with up to five images, and automatic likes on comments. This repository holds the public site and the customer app.

**Stack:** React 19 · TypeScript (strict) · Tailwind CSS v4 · Vite 7. Lucide icons drawn inline. One font, Rabar, for Kurdish (Sorani), Arabic and English.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build
```

The app runs on demo data kept in the browser (`src/data/store.ts`), so every button works before the API exists. Each action there is a plain function (`togglePost`, `saveTemplate`, `buyPackage`, `transferPlan` …) with the result the API will return; replace their bodies with API calls and the screens stay as they are.

## Screens

| Route | Screen |
| --- | --- |
| `/` | Landing: what it does (with recordings of the app), how it works, features, packages, about, contact |
| `/privacy`, `/terms` | Privacy policy and terms of use (drafts: have a lawyer review them) |
| `/login` | Sign in with Facebook (`?next=` returns to the screen that was asked for) |
| `/select-page` | First sign-in: choose the page to manage |
| `/home` | Welcome back, the page's plan and status, the newest posts and reels. No statistics |
| `/posts`, `/reels` | Only the selected page's posts / reels: search, active and off filters |
| `/templates`, `/templates/new`, `/templates/:id` | Create, edit and delete reply templates |
| `/plans`, `/plans/history` | Buy a package for the selected page, purchase history |
| `/profile` | Account, reconnect, language, appearance, plan transfer, turn off every post, sign out |

**Post card:** status with ✓ and date, an on/off switch (one tap), the post image, and two buttons: *Like comments* (one tap, ✓ when on) and *Replies* (choose or create a template). Turning on a post that has no template opens the template choice first.

**App bar:** only the menu button and the notifications bell (desktop: only the bell, the sidebar is always open). **Sidebar:** logo, the page (photo, name, one-click switch like Meta Business Suite, open on Facebook), the six sections, and the Facebook account.

**Rules built in:** each page has its own plan; the limit is how many posts reply at the same time; the free month cannot be transferred; a paid plan moves only to a page of the same account that has no running paid plan, and the source page's posts stop; up to 10 random replies per template (5 or more suggested); up to 5 images, image files only, 5 MB each; "turn off every post" is one click with Undo.

## Design

- White surfaces, one brand colour: Meta blue `#0866FF` (the logo blue). Icons use a lighter "water" blue `#3A8DFF`. Dark theme with matching tokens. All colours are CSS variables in `src/styles/index.css`.
- Soft corners from one scale (`--radius-*` in `index.css`): fields and buttons 12px, cards 16px, sheets and dialogs 24px; chips, badges, check marks and switches are pills. Cards rest on a light shadow; the recommended package lifts a little more. Set the radius tokens to 0 for sharp edges.
- Icons only where they help: the sidebar sections, the menu and bell, close and back, add, and the three reply extras (tag, private message, images). ✓ marks show what is on.
- The reply editor shows a live preview of what the customer gets: their comment, the page's reply (tagging them when on), and the private message.
- Type scale (Rabar has one weight): 12/18, 14/22, 16/24, 18/28, 20/30, 24/34, 30/40, 40/52.
- Touch targets at least 44px on phones. Right-to-left mirrors automatically; Western digits in all three languages.

## Files to add by hand

| File | What |
| --- | --- |
| `public/fonts/rabar-arabic-v2.woff2`, `public/fonts/rabar-latin-v2.woff2` | Rabar_015 subsets (included). If missing, the app falls back to the system font. |
| `public/brand/facebook-logo.svg` | Official Facebook mark (blue), for the landing page |
| `public/brand/facebook-logo-white.svg` | Official Facebook mark (white), for the "Continue with Facebook" button |
| `public/brand/instagram-logo.svg` | Official Instagram mark |

Download the brand files from Meta's brand resources and follow Meta's guidelines. Until they are added, the slots stay empty and the text next to them carries the meaning.

**Sample values to replace before launch:** prices, limits and contact details in `src/data/catalog.ts`.

## Landing page recordings

`public/media/{hero,step-1,step-2,step-3}-{ckb,ar,en}.mp4` (+ `.webp` posters) are real screen recordings of this app at 2× pixels, played like GIFs (`<video autoplay muted loop playsinline>`) at a fraction of a GIF's size. They play only while on screen and stay still when the visitor prefers reduced motion. After changing the app's look, record them again: `npm run build:qa && npm run record:demo` (needs ffmpeg; `scripts/record-demo.mjs` drives the app with Playwright and joins the frames).

## QA

```bash
npm run build:qa   # build with test hooks (VITE_QA_HOOKS=true)
npm run qa         # writes qa-report/report.md, report.json and screenshots/
```

`tests/qa.mjs` (helpers in `tests/qa-lib.mjs`) drives Chromium through:

- **Every screen** at 320, 360, 390, 414, 768, 1024, 1280, 1440 and 1920px, in all three languages, and dark at 390 and 1440: no sideways scrolling, touch targets, accessible names, clipped text, WCAG AA contrast, type scale, the font actually rendered, corners only from the radius scale, colours only from the palette, icons only where allowed and in water blue, landmarks, direction, the app bar and sidebar contents, ✓ marks on active cards, whole rows of cards.
- **Every flow:** landing links, videos and language; sign-in, page choice, `?next=` and guards; switching and liking posts; replies and templates made inside the panel; search, filters and "show more"; page switching (phone and desktop); template validation, image limits, edit and delete; buying, checkout and history; language and theme (kept after reload, no flash); plan transfer and the free-plan rule; turn off all with Undo; notifications; menu and sidebar.
- **Every panel** (menu, pages, notifications, replies, checkout, transfer, confirm) opened and closed by button, Escape, tapping outside and the back button, on phone and desktop: page behind locked, focus inside, focus returned. Sheets can be dragged down.
- **Robustness:** back and forward with scroll restoration, double taps, fast tapping, damaged saved data, no storage, a failing screen (`?qa=crash`), stale history entries, going offline.
- **Speed** on a slow phone (4× slower CPU, slow 4G): LCP, CLS, Total Blocking Time, requests and bytes; tap-to-response times; frame times while animating and scrolling; memory, DOM and listener growth over 30 rounds of use.

Timing checks fail on a developer machine and only warn on shared CI runners.

## Security headers

`vercel.json` sets a strict Content-Security-Policy (no `unsafe-inline`), `nosniff`, `DENY` framing, a referrer policy and a permissions policy. The small start-up script in `index.html` (it applies the saved language and theme before first paint) is allowed by its SHA-256 hash. If you edit that script, update the hash in `vercel.json`; the QA run checks that they match.

## Layout

```
src/
  app/          router (history-based, panels are history entries) and settings (language, theme)
  components/   ui (buttons, switch, ✓ badge, fields, tabs, toasts), panels, icons, logo, artwork, video, brand slots
  data/         catalog (packages, contact), demo content, store (state and actions)
  i18n/         ckb, ar, en, and the legal texts
  screens/      landing, sign-in, home, post card, posts/reels, templates, plans, profile
  shell/        app shell and guards, sidebar, page and notification panels, public header
  styles/       Tailwind entry and design tokens
tests/          the QA run
```
