# Welambot — tasks for Claude

Welambot (welambot.com) is our auto-reply app for Facebook comments and Messenger (TikTok comments are coming). It is deployed on Vercel (project "welambot").

Read this whole prompt first. Then inspect the codebase and give me a short plan for each task below: what you found, the root cause where there is a bug, the files you will change, and how you will test it. Wait for my approval before changing code.

## How you must work

- Follow the existing structure, libraries and patterns of this codebase. Do not add a new library, service or paid product without asking me first.
- Change only what each task needs. Never modify unrelated files or existing features.
- Do not redesign the template editor. It keeps its current design with tick boxes.
- All Kurdish text in the interface is natural Central Kurdish (Sorani), never a literal translation, set in the Rabar font. Arabic text says exactly what the Kurdish says.
- Small steps. After each step: typecheck, lint and tests must pass.
- When something is unclear or the information is missing, ask me. Do not guess.
- At the end of each task, tell me what was done, what was tested, and what is still unverified.

---

## Task 1 — Fix: settings that turn themselves off (critical)

The problem: sometimes a customer turns on "like comments" for a post, and later it is off again without anyone turning it off. The same happens with the "reply" setting.

Find the real cause before fixing anything. Do not guess.

1. Reproduce it. Write a failing test that shows the setting going back to off.
2. Check at least these possible causes, and tell me which one it is:
   - Lost update: turning on "like" sends the whole settings object with the old value of "reply" (or the other way round), so one request overwrites the other. This happens most when the customer taps two settings quickly.
   - Requests arriving out of order: an older request or an older response arrives after a newer one and overwrites it.
   - The screen refetches (on focus, polling or after saving) and gets an old value from a cache (browser cache, data-fetching library cache, Next.js cache, Redis) that was not cleared after the change.
   - A background job, webhook, cron job, sync with Meta, or "enable all" writes default or template values over the customer's choice.
   - The code turns automation off by itself on an error (for example an expired Meta token or a missing permission) without telling the customer.
   - Duplicate rows for the same post, so the screen reads one row and the bot uses another.
3. Fix the root cause:
   - Each toggle updates only its own field on the server (a partial update of one field), never the whole settings object.
   - The server is the source of truth. The update is atomic, and stale writes are rejected (for example with an `updated_at` or version check).
   - The screen updates immediately when tapped (optimistic update), and if the server fails it goes back to the previous value and shows a short, clear message. A response for an older request never overwrites a newer state.
   - Every cache that holds this setting is updated or cleared in the same step as the change.
   - If the system must turn something off because of an error (for example the Meta token expired), it shows the customer the reason and what to do. Never turn a setting off silently.
4. Log every change of these settings with who or what changed it (the customer, a job, a webhook, "enable all") and the time, so a future case can be traced.
5. Add regression tests: tapping "like" and "reply" quickly one after the other keeps both on; an old response cannot overwrite a newer value; a background job never overwrites the customer's choice.

## Task 2 — Enable all posts or reels with one click

- In the posts list and in the reels list, add a button: "Enable all".
- It turns on the automation for every post (or every reel) of the connected page in one action, using the template the customer has chosen for "enable all" in the settings.
- Before applying, show a short confirmation with the number of posts or reels that will be enabled and the name of the template.
- If the customer has not chosen an "enable all" template yet, ask them to choose one first.
- Many posts: process them in the background in batches, with a progress indicator. Respect Meta's API rate limits and pagination. The screen must not freeze, and closing the page must not stop the process.
- Safe to repeat: running it twice must not create duplicates or change anything twice.
- If some posts fail, enable the rest and show which ones failed and why.
- Before building, ask me one thing: should posts or reels that are already enabled with their own template keep their template, or be switched to the "enable all" template?

## Task 3 — Smooth, fast and responsive feel (whole app)

Every tap must feel immediate, smooth and responsive, with one consistent style everywhere:

- Every button, card and toggle reacts within 100 ms when pressed: a soft press effect (slight shrink, about 0.97, and a color change), then it returns smoothly. Remove the browser's default grey tap highlight and use our own pressed state.
- Buttons that start an action show a small spinner inside the button and cannot be pressed twice.
- Short vibration on important actions (save, enable, copy) where the browser supports it (most Android browsers; iPhone Safari does not).
- One motion style for opening, going back and switching:
  - Opening a page: slides in from the side, 200 to 250 ms, ease-out. Going back: the same movement in reverse. Mirrored in RTL.
  - Switching tabs: a quick fade, about 150 ms.
  - Bottom sheets: slide up with a soft spring, close by swiping down or tapping outside.
  - Use one animation library (the one already in the project, or `motion` if there is none, after asking me) with shared settings in one file. Do not mix animation styles.
- Animate only transform and opacity. Keep 60 fps on mid-range Android phones. Never block taps while an animation runs.
- Pages open instantly: prefetch the likely next pages, show skeleton placeholders instead of empty screens, and keep the previous data visible while new data loads.
- Respect the user's "reduce motion" setting: simple fades instead of slides.

## Task 4 — Speed: files, data and loading

First check what we use today and tell me, then propose changes before making them.

Files:
- Welambot runs on Vercel. Vercel already serves the build files (JavaScript, CSS, fonts, images in the code) from its own global CDN. Do not put the Cloudflare proxy in front of welambot.com; Vercel does not recommend a reverse proxy in front of it. Cloudflare can stay as DNS only.
- Files that customers or admins upload (images and media used in templates and posts) go to Cloudflare R2 and are served from a separate subdomain (for example `files.welambot.com`) through Cloudflare's cache, with long cache times and a new file name when the file changes.

Data:
- Data that is read often and is the same for many requests (settings, templates, page and post lists) is cached in Redis. On Vercel, use a Redis that works well with serverless functions (for example Upstash or a Redis from the Vercel Marketplace); ask me before creating any paid resource.
- Every cache entry is updated or deleted at once when the data changes. Never wait only for the cache time to expire.
- Never cache anything that must always be exact (payments, subscription status).
- If Redis is down, the app keeps working from the database.

Loading:
- Images and static files load in parallel, never one after another. Preload the main font (Rabar) and the first visible image; lazy load images below the first screen; give every image a fixed width and height so the page does not jump.
- Independent data requests run in parallel (`Promise.all`). Run steps one after another only when a step needs the result of the step before it (for example: first find out who the customer is, then load their posts, templates and notifications together).
- No database queries inside a loop. Select only the fields a screen needs, and paginate long lists.
- Keep the JavaScript sent to the phone small, and load heavy parts only when needed.
- Measure before and after: report the load time of the main pages and the Core Web Vitals (LCP under 2.5 s, INP under 200 ms, CLS under 0.1 on a mid-range Android phone over 4G).
