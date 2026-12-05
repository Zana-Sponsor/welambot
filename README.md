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
| `/home`, `/home/reels` | Welcome back, the page's plan, the newest posts or reels. No statistics. The plan is one quiet card (it opens Plans): a ring of the time left (the plans' crown in it), the package's name, the day it ends or ended (year/month/day, in Erbil; no time), and Active or Inactive. No notice text there: the plan's news (active, 5 days left, ended) comes in the bell, and as notifications on the devices where they were turned on |
| `/posts`, `/reels` and `/posts/filter/active` … | Only the selected page's posts / reels: search and the filters all, active, off and scheduled. Each filter has its own address (`/posts/filter/active`, `/reels/filter/scheduled`), so back, forward and shared links keep it |
| `/templates`, `/templates/new`, `/templates/:id` | Create, edit and delete reply templates. Each template is a card: its name, what it does as small chips, how many posts use it, and two actions side by side, Edit (light and quiet) and Delete (a soft pink blush). A new template and an edit open in a full-screen sheet over the list (on a wider screen, a tall sheet standing on the bottom edge, 600px wide, or wide enough for the preview beside the form on a computer) that fades in as it rises; each has its own address, so Back closes it. The form is short, soft and evenly spaced (every part 16px from the next): the template's name first (left empty, it is named after its first reply), the reply under the comment, then an option card to tick for each thing a template can do besides (tag the commenter, several wordings of the reply, a private message, a picture); a ticked card opens what it needs inside it, and Save and Back are the sheet's foot (each its full width on a phone). One more card opens the live preview, which stands beside the form on a wide screen. Arabic replies, answers by question and the order form are not set up here: a template that has them keeps them when it is saved. The message builder (a voice, product cards, the parts in any order) opens only for a template whose message already has what the two plain cards cannot hold |
| `/plans`, `/plans/history` | Buy a package for the selected page, purchase history |
| `/profile` | The Meta account in one card (its state, the Facebook account, every connected page and Instagram account with its own state, reconnect, connect more, sign out), language, appearance, devices and activity, plan transfer, turn off every post, cache, and how access is removed and data deleted |
| `/admin` | The admin console (super admins only, not indexed), Kurdish, Arabic and English: overview, accounts, pages and plans, orders, sales, packages and prices (with a live preview of the cards), notices, opening and closing the app, logs, and the admin's own password. Each section is `/admin/<section>`; every change is checked again by the server |

**Post card:** laid out as the platform shows a post, so the owner recognises it at a glance. Facebook: the page's picture and name, the post's state (✓ Active, or Off) and date where Facebook has the time, an on/off switch (one tap; it feels like a real one), the words, then the picture across the card (a post of words alone has none). Instagram: the account, the picture (square; a reel taller), then the words. Under it, where the platform has like, comment and share: *Like comments* and *Replies* (choose or create a template), each with an outline icon that fills and turns blue when on, and the way to the post itself on the platform. Turning on a post that has no template opens the template choice first. A scheduled post shows a clock and when it goes live; switched on, it starts replying the moment it is published (its place in the plan is kept).

**App bar:** only the menu button and the notifications bell (desktop: only the bell, the sidebar is always open). At the top of the bell's panel, a switch turns on notifications on this device for the plan's news (when it becomes active, 5 days before it ends, when it ends): the browser asks first; signing out turns them off there. Live, the browser's subscription goes to the server, which sends them (Web Push; `public/sw.js` shows them, and a tap opens that page's screen). On an iPhone, browsers offer notifications only to Welambot added to the Home Screen (`public/manifest.webmanifest`), and the switch says so. **Sidebar** (248px; a drawer on phones): logo, the page (photo, name, one-click switch like Meta Business Suite, open on Facebook), the eight sections (the current one a tinted, rounded row in the brand blue), Support (opens Telegram straight away), and the Facebook account at its foot.

**Rules built in:** each page has its own plan; the limit is how many posts reply at the same time; the free month cannot be transferred; a paid plan moves only to a page of the same account that has no running paid plan, and the source page's posts stop; up to 10 random replies per template (5 or more suggested); up to 5 images, image files only, 5 MB each; "turn off every post" is one click with Undo.

## Design

- White surfaces on a pale, neutral canvas, one brand colour: Meta blue `#0866FF` (the logo blue). Icons use a lighter "water" blue `#3A8DFF`. Dark theme with matching tokens. All colours are CSS variables in `src/styles/index.css`.
- Slightly rounded corners from one scale (`--radius-*` in `index.css`): cards 10px; sheets, dialogs and menus 12px; buttons, fields, tabs and rows 8px; tags and small marks 6px. Nothing is square and nothing is a pill except what is round by nature: profile pictures, ✓ marks, counts and switches; chat bubbles in the preview keep a bubble's corner. A card rests on a hairline and a soft shadow that blends into the page (posts, reels, templates and every section; a template card lifts a little more under a pointer); the recommended package lifts a little more; sheets, dialogs and menus float. Option cards in a form sit on a soft line of shadow only.
- The on/off switch (`src/components/ui/switch.tsx`) is drawn to feel like a real one: its track is cut a little into the surface, its white knob stands above it on a soft shadow, widens under the finger towards where it will go, then runs across, a hair past its place, and settles while the track's colour turns.
- Screens open and close softly (`src/components/ScreenFrame.tsx`): the one opening fades in while it slides 12px into place, and a still copy of the one leaving slides out the other way under it. Forward they move the way the reading goes, back the other way (the router marks each move on `<html>`). The copy holds only what was in sight (the rest of a long screen as empty boxes of its size, 400 elements at most), so it costs what the window holds; behind the phone's menu, a sheet or a dialog, where the page is darkened and mostly covered, none is made and the tap answers as fast as before. No library; with reduced motion nothing slides and the new screen is simply there.
- Sizes follow the device, from one place (`--wb-control*` in `index.css`, read as `h-control`, `h-control-lg`, `h-row`, `text-field`): under a finger, controls are 40px, a screen's main action and a menu's rows 44px, and fields hold 16px text (iOS zooms into smaller); under a mouse (from 1024px), controls and rows are 36px, main actions 40px, fields 14px. No screen sets a control's height in pixels.
- Tabs are a plain row on a hairline, the chosen one underlined in the brand blue; a choice of a few (language, theme) is one outlined row split by hairlines, the chosen part tinted.
- Icons only where they help: the sidebar sections, the menu and bell, close and back, add, like and reply on the post card, one small mark per empty place, and one icon per landing feature. ✓ marks show what is on. Directional icons (back, send, sign in) mirror in right-to-left.
- A card's own actions are soft buttons with no frame: Edit on the subtle fill, Delete in a pink blush with red words (`soft` and `soft-danger` in `src/components/ui/button.tsx`).
- A long form opens as a full-screen sheet (`FormSheet` in `src/components/Overlay.tsx`): on a phone it takes the whole screen; wider, it stands on the bottom edge under a strip of the darkened page. It fades in as it rises 16px (280ms) and sinks as it fades out (200ms); the darkened page does not close it, so a long form is not lost to a stray tap (its close button, Back and Escape do). Toasts are drawn outside the app's root, so an Undo still answers over a sheet or a panel.
- The template editor's options are one soft card shape (52px, 16px apart, 8px corners, a hairline on the subtle fill, a soft shadow under it) with a tick box, the whole card its label. Its live preview (a row that opens on a phone, beside the form on a wide screen) shows what the customer gets, drawn as the platform shows it (a tab each for Facebook and Instagram): the page's post with its counts of likes and comments, a person's comment, the page's reply (tagging them when on), and the private message. Like and Reply work in it: Like raises the post's count, and Reply under the comment shows the template's next reply text, as each comment gets one of them at random.
- Empty places have one plain shape: a small outlined icon for what belongs there, one concise heading, at most one short line under it (each on one line of a phone, in all three languages), and at most one quiet button. No drawings and no stack of texts; the plans' locks take the same shape.
- Words are kept short, Kurdish above all: a hint is one short line, never a paragraph, so long Kurdish text cannot unbalance a card.
- One loading sign everywhere something waits: a thin ring with a quarter of it in the brand blue, turning (`src/components/Loader.tsx`; one flat colour). It shows while the app starts on a slow line (drawn by `index.html`, around the Welambot mark), while a legal page downloads, while a payment goes through, and over a demo video that waits for data. It appears only after a moment, so quick loads never flash it, and with reduced motion it stays still and only breathes. Use `ScreenLoader` for a screen that fetches and `LoaderMark` in a button that waits.
- Type scale (Rabar has one weight, so hierarchy comes from size and colour): 12/18, 14/22, 16/24, 18/28, 20/30, 24/34, 30/40, 40/52. Inside the app a screen's title is 20/30, a card's or a section's 16/24, rows and buttons 14/22, notes 12/18; the landing page uses the larger steps.
- Kurdish display titles stretch one joining letter with a kashida (ـ, as in نرخـی, پاکێجـەکان); Rabar draws it. Only titles, ribbons and badges, never body text, so search and reading stay plain.
- Touch targets at least 40px on phones (32px under a mouse); the small words under a comment in the preview keep a full control's touch area. Right-to-left mirrors automatically; Western digits in all three languages.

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

- **Every screen** at 320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440 and 1920px, in all three languages, and dark at 390 and 1440: no sideways scrolling, touch targets, accessible names, clipped text, WCAG AA contrast, type scale, the font actually rendered, corners only from the radius scale, colours only from the palette, icons only where allowed and in water blue, landmarks, direction, the app bar and sidebar contents, ✓ marks on active cards, whole rows of cards.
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
