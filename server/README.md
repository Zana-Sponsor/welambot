# Welambot server

The API behind welambot.com: accounts and roles, packages and offers, and the super admin panel's data.
It runs on the VPS as three containers: the API (Node.js), MongoDB and Caddy (HTTPS for `api.welambot.com`).

## Roles

| Role | Who | Can |
| --- | --- | --- |
| `user` | customers (sign in with Facebook, coming next) | their own account |
| `super_admin` | whoever runs Welambot | prices and offers, accounts and roles, the audit record |

Every route checks the role on the server. Nobody can change their own role, and the last super admin
cannot be demoted or suspended.

## Security

- Passwords: scrypt (N = 2^17, r = 8, p = 1), a salt each, at least 12 characters.
- Sign-in: a random 256-bit token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie; only its SHA-256 is
  stored. A super admin's sign-in lasts at most 12 hours and ends after 2 idle hours.
- Wrong passwords: 5 per account per 15 minutes, 20 sign-ins per address per 15 minutes; a wrong e-mail
  and a wrong password look the same and take as long.
- Changes are accepted only from welambot.com (Origin and Sec-Fetch-Site checks, CORS for the site only,
  JSON bodies only, 16 KB at most).
- Every change by an admin goes into the audit record (kept 400 days).
- MongoDB has its own network with no way in or out; the API has its own database account.
- Containers: read-only file system for the API, no Linux capabilities, no privilege escalation.
- Server: firewall (SSH, HTTP, HTTPS only), fail2ban for SSH, daily security updates.
- Secrets live only in GitHub's encrypted secrets and in `/opt/welambot/.env` on the server (made there).

## GitHub secrets

| Secret | What |
| --- | --- |
| `VPS_HOST` | the server's IP address |
| `VPS_PASSWORD` | the server's root password |
| `ADMIN_EMAIL` | the super admin's e-mail |
| `ADMIN_PASSWORD` | the super admin's first password (at least 12 characters) |
| `CONTABO_CLIENT_ID`, `CONTABO_CLIENT_SECRET` | Contabo Customer Control Panel, API |
| `CONTABO_API_USER`, `CONTABO_API_PASSWORD` | the Contabo account's e-mail, and the API password set from that page |

## Deploys

Every push to `main` that touches `server/` runs **Server** (`.github/workflows/server.yml`): type check and
tests, then the image is built, copied to the server over SSH, the database is backed up, and the new
release starts. If it is not healthy, the previous release comes back and the run fails.
The first run also prepares the server (Docker, firewall, fail2ban, updates).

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

## Backups

- The database: every day at 03:30 (Erbil time), 14 kept; also before every deploy and every restore.
  Files: `/var/backups/welambot` on the server.
- The whole server, as images (**Server image**, `.github/workflows/server-image.yml`): every night at
  04:45 a Contabo snapshot through Contabo's API; the two newest are kept (Contabo deletes any after
  30 days). Buttons: `snapshot`, `list`, `restore-latest` (type `YES`: the whole server goes back to the
  newest image). Also restorable in the Contabo panel (Snapshots, Rollback).
- Off the server: Contabo's Auto Backup add-on (Customer Control Panel, Servers & Hosting, VPS Auto Backup):
  a daily image stored on other machines, 10 days, restore with two clicks.

## Local development

```sh
cd server
npm install
npm test          # the API against an in-memory store
npm run typecheck
```
