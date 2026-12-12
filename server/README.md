# Welambot server

The API behind welambot.com: accounts and roles, pages and their plans, orders and sales, packages and
offers, notices to customers, opening and closing the app, the logs, and the admin console's data.
It runs on the VPS as three containers: the API (Node.js), MongoDB and Caddy (HTTPS for `api.welambot.com`).

## Roles

| Role | Who | Can |
| --- | --- | --- |
| `user` | customers (sign in with Facebook, coming next) | their own account, pages, orders and notices |
| `super_admin` | whoever runs Welambot | everything below, from the console at welambot.com/admin |

Every route checks the role on the server. Nobody can change their own role or block themselves, and the
last super admin cannot be made a customer or blocked.

## The admin console's API (super admins only)

| Area | Routes | What |
| --- | --- | --- |
| Overview | `GET /v1/admin/overview` | sales (today, month, all), waiting orders, plans, accounts, errors and security events in 24 h, app and server state |
| Accounts | `GET/POST /v1/admin/users`, `GET/PATCH /v1/admin/users/:id`, `POST …/:id/password`, `DELETE …/:id/sessions` | search, create (customer or super admin), rename, phone, block and unblock (signed out at once), role, a customer's password, sign out everywhere |
| Pages and plans | `GET/POST /v1/admin/pages`, `GET/PATCH /v1/admin/pages/:id`, `POST/DELETE …/:id/plan`, `POST …/:id/transfer` | add a page for a customer, block it, give it to another account, activate a plan (more of the same package adds months to its end; or an end date), remove it, move it to another page (not the free month) |
| Special offers | `POST/DELETE /v1/admin/pages/:id/offer` | send one page a package on sale at a special price (below its price) until a day within a year, with words for the customer; its owner is told in the bell. One open offer per page (another replaces it, and its notice); withdraw it (its notice goes too). It serves one order of that package for that page, also while the page's plan runs: once paid, its months go on the end of that plan. An order turned down gives it back while it lasts. The weekly offer is made by the server itself (below) |
| Orders | `GET/POST /v1/admin/orders`, `POST /v1/admin/orders/:id/status` | record an order (today's price, or less for a discount; paid at once if wanted), mark paid (the plan starts), cancel, refund (its months come off the plan). Each change applies once, however often it is sent |
| Sales | `GET /v1/admin/sales?days=7..90` | paid orders by day (Erbil time), by package, by payment method; refunds left out |
| Packages | `PATCH /v1/admin/packages/:id` | price, months, posts at once, recommended, offer price and end date |
| Notices | `GET/POST /v1/admin/notifications`, `DELETE …/:id` | to every customer or to one; take one back |
| App | `GET/PUT /v1/admin/app` | open or close the app, with a message. Closed: customers' routes and sign-ins answer 503 with the message; super admins carry on; `GET /v1/status` and the prices say so. Also: whether every customer is offered Instagram, and whether the weekly offer goes out (`weeklyOffers`, on unless turned off) |
| Logs | `GET /v1/admin/logs?kind=error\|security\|activity`, `GET /v1/admin/audit` | server errors (with the request id), security events, customers' activity (90 days); every admin change with what it changed (400 days) |
| Backups | `GET/POST /v1/admin/backups`, `POST /v1/admin/backups/restore` | the data backups and full images as the server's helper reports them; a data backup or a full image now (a few images an hour at most); the data back to a backup, or the whole server back to a full image, only with `confirm: "YES"`; one at a time. The API only leaves a request file for the helper (below) |

Customers: `GET /v1/notifications`, `GET /v1/my/pages`, `GET/POST /v1/my/orders` (an order for their own page,
at its special offer's price if the page has one for that package, or 10% off with the weekly offer; paid online
with FastPay, below, or an admin marks it paid), `POST /v1/my/orders/:id/pay`, `…/check` and `…/cancel`.
`GET /v1/my/state` also lists their pages' special offers while they last (the weekly one with `percent`, no
package and no price), and whether orders can be paid online (`payments.fastpay`).

## A post's settings

Each post or reel answers with three settings: its replies (`active`), its like (`autoLike`) and its template.
`PUT /v1/my/pages/:id/posts/:postId` writes only the settings sent, each in one step (`changePostSetting`), and a
page's changes go one at a time in the order they came (the page lock), so a tap on one setting never undoes
another. The server keeps a version of each setting (`versions`; records saved before have none: 0). The app sends
the version it saw: a setting changed since (on another device, by a plan that ended, its template deleted) is not
saved but refused, `409 stale`, naming the settings refused, with the post as it is now. A setting already as asked
is not refused, and a tap on one setting is never refused because another changed. A request without versions (an
app opened before them) is saved as it comes. The app saves a post's taps one after another and takes each setting
from an answer only when its version is not older than the one it has (`src/data/post-sync.ts`).

When Welambot turns a post's replies off, the post says why (`offReason`, until they are turned on again): its plan
ended (the plans' run every 5 minutes, which tells the owner whenever posts stopped), its template was deleted, or
its page has no plan (the plan moved to another page, removed or refunded by an admin). The same run also turns off
posts still on, on a page whose record says outright that it has no plan (start-up no longer does): only once the
page, read again in its turn, says so; when it cannot be read, nothing changes and the problem is logged. None of
these touches the like, and only a deleted template is taken off its posts. When the plans' run or an admin turns
posts off, the owner's open apps read that page's posts again at once (the real-time line's `posts`). Every change
of a setting is logged (`post.changed`: the setting, from, to, what made it and why, by whom, when).

## The weekly offer («ئۆفەری تایبەت بۆتۆ!»)

Every Sunday from 11:00 to 17:00 in Erbil, the runs that look at the plans (every 5 minutes, `src/weekly-offers.ts`)
send 10% off every paid package for 48 hours to each active page with no plan running (its plan ended and was not
renewed, or it never had one; a page in its free month has a plan running) whose owner's account is active and was
not sent it in the last four weeks, whatever came of it. A page with an order waiting for its payment, or with an
admin's offer still open, is left as it is. Each page gets its own offer (`special_offers`, `percent: 10`,
`createdBy: 'system'`) and its own notice (`weekly_offer`), which also goes to the owner's devices. An order of any
paid package for that page takes it once, at 10% off today's price in whole dinars; an order turned down gives it
back while it lasts, as with an admin's offer. An admin stops it, or starts it again, in the console (App): the
offers already sent last their 48 hours.

## Notifications on customers' devices (Web Push)

A page's plan tells its owner three things, in the bell: it is active (an order paid, a plan given or moved to it),
it ends in 5 days (`plan_ending`, sent by the plans' run every 5 minutes, once for each end: a plan renewed or cut
short is told again for its new end; a plan given for 5 days or fewer is not, its notice that it is active already
said when it ends), and it has ended. The same three, and the weekly offer, also go as notifications to the devices
where the owner turned them on (the bell's switch in the app): `GET /v1/push/key` (the public key to subscribe with),
`PUT /v1/my/push` (the browser's subscription, with the app's language for the words) and `DELETE /v1/my/push`.

Standard Web Push with Node's own crypto, no package (`src/push.ts`): each message is signed with the server's key
pair (VAPID, RFC 8292), made the first time it is needed and kept in the database (`settings`, beside the app's
settings, so backups keep it), and encrypted for that one browser (RFC 8291), so the push service carries it
without reading it. Only the push services browsers use are sent to (Google's, Apple's, Mozilla's, Microsoft's).
A subscription belongs to the signed-in device it was made on: once it signs out, or its session ends, nothing more
goes to it and it is forgotten, as is one the push service no longer knows (404 or 410). The words are those of
the app's bell, in Kurdish, Arabic or English (`src/push-words.ts`), dates and times in Erbil time. Nothing to set:
no secret, no setting.

## Paying online (FastPay)

With the `FASTPAY_STORE_ID` and `FASTPAY_STORE_PASSWORD` secrets set, customers pay their orders online with
FastPay (`src/fastpay.ts`, `src/payments.ts`); without them, orders are paid as before (through support, and an
admin marks them paid). `GET /health` says which: `"fastpay":"production"`, `"staging"` or `"off"`.

1. The customer orders a package in the app and taps **Pay with FastPay**; the order's summary offers FastPay's
   app (on a phone, a link that opens the app at the payment; on a computer, FastPay's QR to scan with it) and
   FastPay's website. Each try gets a new FastPay order id, kept on the order before FastPay is asked: `WQ…` in
   the app (FastPay's QR API, `POST /v1/my/orders/:id/pay?via=app`, 1,000 dinars and more; the same QR again
   for 15 minutes), `WB…` on the website (its payment gateway, `POST /v1/my/orders/:id/pay`; FastPay's own pages
   only).
2. FastPay brings the customer back from its website to the order's summary; from the app they come back by
   themselves. The summary asks the server to check (`POST /v1/my/orders/:id/check`), every few seconds while
   the app may be paying and at once when the customer comes back. FastPay also tells the server of a
   successful payment (its IPN, to `https://api.welambot.com/v1/fastpay/ipn`), and the server checks by itself
   the orders tried lately that still wait (every 2 minutes for half an hour, then hourly for a day).
3. Each time the server asks FastPay itself (the id's first letters say which API) and takes nothing else as
   proof: a payment in dinars of at least the order's amount makes the order paid, once. The plan starts (with
   a special offer, its months go on the end of the running plan), the customer is told in the bell, the
   FastPay account that paid is kept with the order (for a refund), and the audit record says FastPay paid it.
   A payment that does not cover the order, or comes for an order paid, refunded or turned down by an admin,
   is left in the log (errors) for an admin.
4. A customer who does not want to pay cancels the waiting order (`POST /v1/my/orders/:id/cancel`, from Plans
   or its summary, asked first). Tried online, FastPay is asked first: one paid there already is not cancelled
   but paid (`order_paid`), and FastPay not answering leaves it waiting (`payment_unavailable`). Its special
   offer goes back to the page. A payment that still comes afterwards (the FastPay app left open, an old QR)
   makes it paid after all: the server keeps checking orders its customer cancelled, as it does waiting ones.
   Cancelled on FastPay's own page (its Cancel button brings the customer back to the summary), the summary
   cancels the order the same way (`?from=fastpay`, said in the log). FastPay sends nothing when a payment in
   its app is not made; when it says the order's newest QR was `DECLINED`, the customer's own check (the
   summary watching) cancels it the same way. The server's own checks leave such an order waiting.

In FastPay's merchant panel, set the IPN address to `https://api.welambot.com/v1/fastpay/ipn` (each notice shows
in the console's activity log). To try it with FastPay's test store, add `FASTPAY_ENVIRONMENT` = `staging` (a
secret or a variable); without it, production. Each deploy asks FastPay about an order that cannot exist and
says on the run whether it took the keys. At most 10 tries to pay one order, and 20 an hour per customer.

Refunds: the console's refund of an order paid online sends the money back to the FastPay account that paid
(switched off, it only marks the order, for money given back another way); either way the order's months come
off the plan. Payments made in the app go back through FastPay's QR API, payments made on its website through its
gateway; FastPay asks for `FASTPAY_REFUND_SECRET_KEY` (its merchant panel, Store Details) with both. FastPay's
refusal (its balance too low, say) is shown to the admin in its words, and the order stays paid. The order's
details show FastPay's transaction id, the order's id there, who paid, and the refund.

## Security

- Passwords: scrypt (N = 2^17, r = 8, p = 1), a salt each, at least 12 characters.
- Sign-in: a random 256-bit token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie; only its SHA-256 is
  stored. A super admin's sign-in lasts at most 12 hours and ends after 2 idle hours.
- Wrong passwords: 5 per account per 15 minutes, 20 sign-ins per address per 15 minutes; a wrong e-mail
  and a wrong password look the same and take as long.
- Changes are accepted only from welambot.com (Origin and Sec-Fetch-Site checks, CORS for the site only,
  JSON bodies only, 16 KB at most). FastPay's notice of a payment comes from FastPay's server (no cookie); it
  changes nothing by itself: the payment is checked with FastPay first.
- Every change by an admin goes into the audit record (kept 400 days). Errors, security events (wrong
  passwords, floods, refused requests) and customers' activity go into the log (90 days), a few lines a
  minute at most per kind and address, so a flood cannot fill the database.
- Search text is matched as text (never as a pattern); bodies with unknown fields, operators instead of
  values, or a `__proto__` key are refused.
- MongoDB has its own network with no way in or out; the API has its own database account.
- Containers: no privilege escalation; the API and the database run as their own users (never root) with no
  Linux capabilities, and the API's file system is read-only. The database image is `mongo:8.0` without
  gosu, started as the mongodb user, its shell writing no log files (`deploy/mongo/Dockerfile`).
- Server: firewall (SSH, HTTP, HTTPS only; at most 6 new SSH connections per 30 seconds from one address),
  daily security updates.
- SSH: keys only once switched (`ssh-keys-only` below), modern algorithms only (no SHA-1, CBC, NIST curves or
  64-bit MACs), 3 tries per connection, 20 seconds to sign in, no forwarding. fail2ban bans an address after
  3 failures or probes in 10 minutes for an hour, twice as long each time after (up to 4 weeks), and anyone
  banned 3 times in a day for a week. Kept up to date by every deploy (`bin/setup.sh`); if a new sign-in fails
  after a change, the deploy puts the previous SSH settings back.
- Images: every Monday the same code is deployed again on fresh base images, so security fixes in Node.js,
  Debian, MongoDB and Caddy (patch versions only) arrive without waiting for a change.
- Secrets live only in GitHub's encrypted secrets and in `/opt/welambot/.env` on the server (made there).

## GitHub secrets

| Secret | What |
| --- | --- |
| `VPS_HOST` | the server's IP address |
| `VPS_SSH_KEY` | the private key GitHub signs in to the server with (OpenSSH, no passphrase; see below) |
| `VPS_PASSWORD` | the server's root password (SSH until keys only; always the Contabo console's) |
| `ADMIN_EMAIL` | the super admin's e-mail |
| `ADMIN_PASSWORD` | the super admin's first password (at least 12 characters) |
| `CONTABO_CLIENT_ID`, `CONTABO_CLIENT_SECRET` | Contabo Customer Control Panel, API |
| `CONTABO_API_USER`, `CONTABO_API_PASSWORD` | the Contabo account's e-mail, and the API password set from that page (all four also go to the server, root only, for the console's full images) |
| `FASTPAY_STORE_ID`, `FASTPAY_STORE_PASSWORD` | FastPay's merchant panel: the store's id and password, for paying online (sent to the server's `.env`, root only; removed there when the secrets are) |
| `FASTPAY_ENVIRONMENT` | optional: `staging` to try paying online with FastPay's test store; otherwise production |
| `FASTPAY_REFUND_SECRET_KEY` | optional: FastPay's refund key (merchant panel, Store Details), so the console can send refunds back to FastPay (app and website payments) |

## Deploys

Every push to `main` that touches `server/` runs **Server** (`.github/workflows/server.yml`): type check and
tests, and a check that the database image opens the data the server already has (as its own user; backup
and restore too). Then the image is built, copied to the server over SSH, the database is backed up, and the
new release starts. If it is not healthy, the previous release and the `docker-compose.yml` before this deploy
come back, and the run fails.
The first run also prepares the server (Docker, firewall, fail2ban, updates). At every boot (also after a
restore from a full image) `welambot.service` starts whatever is not running (`bin/up.sh`).

## One-click operations

GitHub, Actions, **Server operations**, Run workflow:

| Action | What it does |
| --- | --- |
| `status` | release, services, latest backups, disk and memory |
| `backup` | back up the database now |
| `restore` | database back to a backup (`latest` or a name from status); type `YES` |
| `rollback` | the previous release; type `YES` (run again to come back) |
| `restart` | restart all three services |
| `reset-admin-password` | the super admin's password from `ADMIN_PASSWORD`; type `YES` |
| `ssh-keys-only` | SSH with `VPS_SSH_KEY` only, passwords refused; checked before and after, and undone at once if the key stops working |
| `ssh-passwords-on` | allow SSH passwords again (needs the key to work); type `YES` |

## SSH with keys only

1. Make an Ed25519 key (on a computer: `ssh-keygen -t ed25519 -N '' -C welambot-github -f welambot_key`).
2. Repository Settings, Secrets and variables, Actions, New repository secret: name `VPS_SSH_KEY`, the whole
   private key (from `-----BEGIN OPENSSH PRIVATE KEY-----` to the `END` line) as the value.
3. **Server operations**, `ssh-keys-only`. The key is added for root, a new sign-in with the key alone is
   tried, passwords are turned off, and the key is tried again (if it fails, passwords come back at once).

If the key is ever lost: put a new one in `VPS_SSH_KEY` and open the server from the Contabo panel's
console (root password), then `bash /opt/welambot/bin/ssh-keys-only.sh unlock` and run `ssh-keys-only` again.

## Backups

- The database: every day at 03:30 (Erbil time), 14 kept; also before every deploy and every restore.
  Files: `/var/backups/welambot` on the server.
- The whole server, as images (**Server image**, `.github/workflows/server-image.yml`): every night at
  04:45 a Contabo snapshot through Contabo's API; the two newest are kept (Contabo deletes any after
  30 days). The disks are flushed first, and a nightly image is taken only of a healthy server (so a broken
  one never pushes a good image out). Buttons: `snapshot`, `list`, `status` (the server's state at
  Contabo), `start` (only if stopped), `restore-latest` (type `YES`: the whole server goes back to the
  newest image). Also restorable in the Contabo panel (Snapshots, Rollback).
- **Server recovery drill** (`server-drill.yml`): a backup restored into a scratch database and then into
  the live one, the previous release and back, and a full image taken and restored, each checked.
- Off the server: Contabo's Auto Backup add-on (Customer Control Panel, Servers & Hosting, VPS Auto Backup):
  a daily image stored on other machines, 10 days, restore with two clicks.
- **From the admin console** (welambot.com/admin, Backups and restore): a data backup or a full image with
  one click, and either put back with one click and the word YES. The API cannot touch the server: it leaves
  a request file in `/var/lib/welambot-ops/requests` (the only server folder it can write), and systemd starts
  `bin/ops.py` (root) for it at once (`welambot-ops.path`). The helper checks each request again, uses
  `bin/backup.sh` and `bin/restore.sh`, and Contabo's API for images, with the keys in
  `/opt/welambot/contabo.env` (root only, sent by the deploy from the `CONTABO_` secrets; the API never sees
  them), and writes what there is and what happened to `/var/lib/welambot-ops/state/state.json`, which the API
  reads (also every 15 minutes and after every start). Images taken from the console are named `admin-…` and
  take turns with the nightly `auto-…` ones (the two newest are kept); images made by hand in Contabo's panel
  are never removed. Log: `journalctl -u welambot-ops`. Tests: `python3 test/ops_test.py` (Contabo and the
  scripts stood in for) and the console's QA, which runs the helper behind the real API.

## The images' findings

Trivy lists findings per file. The API image has none with a fix. In the database image, the ones left are
in the MongoDB shell's own packages (js-yaml): the shell runs only for the health check, backups and checks,
with our own input. Caddy's (Go's HTML parser) is not on its path here: Caddy only passes requests to the API
and never parses HTML. All of them go when MongoDB or Caddy publish fixed images, which every deploy and the
Monday refresh pull.

## Tests on the live server

- **Security audit** (`security.yml`, weekly and on demand): npm audit, secrets in the history (gitleaks),
  the images (Trivy), open ports (nmap), HTTPS (testssl.sh), the site's headers, the API checks, brute
  force limits, SSH sign-in methods and algorithms, and the firewall, fail2ban, SSH settings, listening ports
  and containers inside.
- **Server load test** (`server-load.yml`, on demand): 50 to 400 users at once next to the API, and one
  address flooding through HTTPS; requests per second, p95/p99 and CPU and memory, as annotations.

## Local development

```sh
cd server
npm install
npm test          # the API against an in-memory store
npm run typecheck
```
