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

**Prices and offers come from Welambot's server** (`server/`, at `https://api.welambot.com`): price, months, posts at once (or unlimited), whether customers can buy it, the recommended package, and an offer (sale price until an end date, set with one tap: 10–25% off, or a longer package for the price of one month less). The packages: the free plan, then unlimited posts for 1 month (15,000 IQD), 2 months (25,000) or 3 months (35,000, recommended); the cards of the longer ones say what they come to a month ("مانگانە 11,700 د.ع"). The old one-month Pro (150 posts) is no longer sold; it stays for the plans and orders made with it. An admin can also send one page a **special offer** (Pages → a page → "Send a special offer"): a package at its own price until a day, with a message; the owner is told in the bell, sees it in Plans (also while a plan runs, whose end it then extends), and orders it at that price, once. The site reads them with `GET /v1/packages` (`src/data/api.ts`); only a super admin can change them, in the admin console at `/admin/packages` (e-mail and password; the server keeps the sign-in in an HttpOnly cookie and checks the role on every change). The first super admin comes from the GitHub secrets `ADMIN_EMAIL` and `ADMIN_PASSWORD` at the next deploy (see `server/README.md`). The device keeps the last prices it saw; on a first visit the price lists show the loading sign until the server answers, and if it cannot be reached the built-in prices in `src/data/catalog.ts` show.

**Paying online with FastPay** (live, once the server has FastPay's keys: see `server/README.md`): the order summary's main button is "Pay with FastPay". The order is placed, and its summary offers FastPay's app (on a phone, a button that opens the app at the payment; on a computer, FastPay's QR to scan with it) and FastPay's website. Back from the app the summary finds the payment by itself (it keeps asking while it waits); back from the website FastPay brings the customer there. The server checks every payment with FastPay itself, and the plan starts at once (the summary says so, and the bell). An order still waiting is paid from Plans or from its summary; it can also be sent to be paid another way, through support, as before, or cancelled by a customer who does not want to pay it (asked first; the server asks FastPay first, so a payment already made is never cancelled, and one that still comes afterwards makes it paid after all). Cancelled on FastPay's own page (its Cancel button), or its QR declined in the FastPay app while the summary watches, the order is cancelled too, and the customer is back on Plans to order again. An admin's refund of an order paid online goes back to the FastPay account that paid. Without the keys, orders are sent and paid through support.

**Partners**: under the opening of the landing page, Welambot's partners (Meta, Facebook, Instagram, FastPay) glide by on even pills, each with its own mark (the owner's files in `public/brand`) and its name; still, each once, with reduced motion.

## Screens

| Route | Screen |
| --- | --- |
| `/` | Landing: what it does (with recordings of the app), how it works, features, packages (balanced cards: the package's sign, name and price centred; a longer package says what it comes to a month; an offer shows its price, the old price crossed out, how much off and until when; "Recommended" is a ribbon across the corner; then the same feature lines on every card, each with a blue dot). "Get started" goes straight to sign-in and then to buying that package, contact, and About at the foot of the page, like an app's About screen: the logo, the policies, social media and the address |
| `/privacy`, `/terms` | Privacy policy (with data deletion at `/privacy#delete-data`) and terms of use (with refunds at `/terms#refunds`). Drafts: have a lawyer review them. Their long texts are a separate download, loaded when one of them opens |
| `/login` | Sign in with Facebook (`?next=` returns to the screen that was asked for) |
| `/select-page` | First sign-in: choose the page to manage |
| `/home`, `/home/reels` | Welcome back, the page's plan (time left, posts in use), the newest posts or reels. No statistics |
| `/posts`, `/reels` and `/posts/filter/active` … | Only the selected page's posts / reels: search and the filters all, active, off and scheduled. Each filter has its own address (`/posts/filter/active`, `/reels/filter/scheduled`), so back, forward and shared links keep it |
| `/templates`, `/templates/new`, `/templates/:id` | Create, edit and delete reply templates |
| `/plans`, `/plans/history` | Buy a package for the selected page, purchase history |
| `/profile` | Account, reconnect, language, appearance, plan transfer, turn off every post, sign out |
| `/admin` | The admin console (super admins only, not indexed), Kurdish, Arabic and English: overview, accounts, pages and plans, orders, sales, packages and prices (with a live preview of the cards), notices, opening and closing the app, logs, and the admin's own password. Each section is `/admin/<section>`; every change is checked again by the server |

**Post card:** status with ✓ and date, an on/off switch (one tap), the post image, and two buttons: *Like comments* and *Replies* (choose or create a template), each with an outline icon that fills when on. Turning on a post that has no template opens the template choice first. A scheduled post shows a clock and when it goes live; switched on, it starts replying the moment it is published (its place in the plan is kept).

**App bar:** only the menu button and the notifications bell (desktop: only the bell, the sidebar is always open). **Sidebar:** logo, the page (photo, name, one-click switch like Meta Business Suite, open on Facebook), the six sections, Support (opens Telegram straight away), and the Facebook account.

**Rules built in:** each page has its own plan; the limit is how many posts reply at the same time; the free month cannot be transferred; a paid plan moves only to a page of the same account that has no running paid plan, and the source page's posts stop; up to 10 random replies per template (5 or more suggested); up to 5 images, image files only, 5 MB each; "turn off every post" is one click with Undo.

## Design

- White surfaces, one brand colour: Meta blue `#0866FF` (the logo blue). Icons use a lighter "water" blue `#3A8DFF`. Dark theme with matching tokens. All colours are CSS variables in `src/styles/index.css`.
- Sharp corners from one scale (`--radius-*` in `index.css`): cards, buttons, fields, sheets and dialogs are square (0px); chips, badges, check marks, avatars and switches are pills, and chat bubbles in the preview are round. Cards rest on a light shadow; the recommended package lifts a little more. Raise the radius tokens for soft corners.
- Icons only where they help: the sidebar sections, the menu and bell, close and back, add, the three reply extras (tag, private message, images), like and reply on the post card, and one icon per landing feature. ✓ marks show what is on. Directional icons (back, send, sign in) mirror in right-to-left.
- The reply editor shows a live preview of what the customer gets: their comment, the page's reply (tagging them when on), and the private message.
- One loading sign everywhere something waits: the Welambot bubble with three dots typing (`src/components/Loader.tsx`). It shows while the app starts on a slow line (drawn by `index.html`), while a legal page downloads, while a payment goes through, and over a demo video that waits for data. It appears only after a moment, so quick loads never flash it, and with reduced motion the dots only fade. When the API arrives, use `ScreenLoader` for a screen that fetches and `LoaderMark` in a button that waits.
- Type scale (Rabar has one weight): 12/18, 14/22, 16/24, 18/28, 20/30, 24/34, 30/40, 40/52.
- Kurdish display titles stretch one joining letter with a kashida (ـ, as in نرخـی, پاکێجـەکان); Rabar draws it. Only titles, ribbons and badges, never body text, so search and reading stay plain.
- Touch targets at least 44px on phones. Right-to-left mirrors automatically; Western digits in all three languages.

## Files to add by hand

| File | What |
| --- | --- |
| `public/fonts/rabar-arabic-v2.woff2`, `public/fonts/rabar-latin-v2.woff2` | Rabar_015 subsets (included). If missing, the app falls back to the system font. Kurdish and Arabic pages use `rabar-arabic-ckb-v2.woff2` and `rabar-arabic-ar-v2.woff2`, made from the first by `scripts/rabar-raise.py`. |
| `public/brand/facebook-logo.svg` | Official Facebook mark (blue), for the landing page |
| `public/brand/facebook-logo-white.svg` | Official Facebook mark (white), for the "Continue with Facebook" button |
| `public/brand/instagram-logo.svg` | Official Instagram mark |
| `public/brand/telegram-logo.svg` | Official Telegram mark, for the social links in About |

Download the brand files from Meta's and Telegram's brand resources and follow their guidelines. Until they are added, the slots stay empty and the text next to them carries the meaning.

**Sample values to replace before launch:** prices, limits, the phone number and the social media links in `src/data/catalog.ts`, and the address (`landing.address`) in `src/i18n/ckb.ts`, `ar.ts` and `en.ts`.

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

`vercel.json` sets a strict Content-Security-Policy (no `unsafe-inline`; the only outside address the app may talk to is Welambot's server, api.welambot.com), `nosniff`, `DENY` framing, a referrer policy and a permissions policy, and keeps `/admin` out of search engines. The small start-up script in `index.html` (it applies the saved language and theme before first paint) is allowed by its SHA-256 hash. If you edit that script, update the hash in `vercel.json`; the QA run checks that they match.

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
