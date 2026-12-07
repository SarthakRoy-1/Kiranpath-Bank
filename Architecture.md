# Kiranpath Bank: Architecture

Kiranpath Bank is a made-up bank for a demo. It is a **customer of Sathi**, a separate voice-helper service: the bank has no voice or AI code of its own. It connects to Sathi the way a real bank would (a pairing code, a key on the server, a script loaded after sign-in). The bank works fully without Sathi.

## 1. Pieces

```
Browser                                   Kiranpath server (Node 22)                Sathi (separate service)
┌──────────────────────────┐   pages     ┌─────────────────────────────┐  pair     ┌──────────────────┐
│ bank pages (web/src)     │◄───────────►│ server/app.ts  static files │──────────►│ /api/sathi/pair  │
│ + sathi.js (if connected)│  /api/bank  │ server/bankApi.ts, auth.ts  │  token    │ /api/sathi/token │
└────────────┬─────────────┘             │ server/sathiConnector.ts    │──────────►│                  │
             │ GET /api/sathi/pack       └─────────────────────────────┘           │ /sathi.js        │
             └────────────────────────────────────────────────────────────────────►│ /api/sathi/pack  │
                         (bearer: the page token, sent from this site's origin)     └──────────────────┘
```

- **Front end** (`web/src`, vanilla TypeScript, Vite): sign-in, the bank pages (`bank*.ts`, one hash address per page, for example `#bills`, `#cards/credit`) and the loan application (`main.ts`, driven by `screens` in `journey.json`).
- **Server** (`server/`, Node built-ins): static files (`app.ts`), demo sign-up and sign-in (`auth.ts`, scrypt hashes, `HttpOnly` cookie), the demo account (`bankApi.ts`, `bankDb.ts`, rules in `web/src/account.ts`), the Sathi connector, and the database adapter (`db.ts`: Turso over HTTP through `@libsql/client/web` when `TURSO_DATABASE_URL` is set, otherwise `node:sqlite` in a local file; the same SQL and an async API for both, with `batch` for all-or-nothing writes). `boot.ts` wires them; `index.ts` runs them as a Node server and `api/index.ts` as a Vercel function.
- **Pack** (`web/public/journey.json`): the bank's own strings and sample data, and everything Sathi needs to know about the bank: `ui`, `screens`, `commands`, `bankVoice.secret`, `terms`, `bank` and the `site` section. The bank uses it for its own screens; the Sathi admin uploads the same file for this bank.

## 2. Connecting to Sathi

Settings (`.env`, names only in `.env.example`): `SATHI_URL`, `SATHI_SITE_ID`, `SATHI_PAIRING_CODE`, `PUBLIC_ORIGIN` (this site's exact origin, default `http://localhost:3001`; it must be the origin registered for the bank in Sathi's admin site). Without `SATHI_URL` nothing happens.

`server/sathiConnector.ts`:
1. **Pairing.** On start, if there is no saved key and a code is set, `POST {SATHI_URL}/api/sathi/pair {code, origin}`. The answer `{siteId, key}` is saved in the database, in the one-row table `sathi_key` (`sathiKey.ts`; no route or page reads it). A later restart, or another instance, needs no code: while unpaired, each page request first looks for a saved key. If pairing fails (wrong or expired code, Sathi down) one line is logged, without the code, and the bank runs without Sathi; the next page request after 30 seconds tries again.
2. **Page token.** For a page request the server signs `stamp + "." + body` (body `{}`) with HMAC-SHA256 and the key, and `POST`s it to `/api/sathi/token`. The token (15 minutes) is cached until one minute before it ends. All calls time out after 8 seconds.
3. **Script, after sign-in only.** `index.html` has no Sathi tag. `GET /api/sathi-token` (`server/bankApi.ts`) answers `{url, token}` only to a signed-in user (401 otherwise, `{}` when Sathi is not connected or gives no token). After sign-in, `web/src/sathiLoader.ts` inserts `<script src="{SATHI_URL}/sathi.js" data-token="{token}">` once. `server/app.ts` adds `script-src 'self' {SATHI_URL}` and `connect-src 'self' {SATHI_URL}` to the content policy of `index.html` when Sathi is configured. Logout and idle lock reload the page, which removes Sathi. `Permissions-Policy: microphone=(self)` is always sent.

The key and the code never reach the page, a log or git. `sathi.js` fetches the pack from Sathi with the token, and shows its own button. It never clicks, types or presses anything on a bank page.

## 3. The `site` section and stable ids

The bank tells Sathi what is on its pages in `journey.json` under `site`:
- `pages`: id, `path` (a hash such as `#bills`, `#cards/credit`; `#home` is the home page), title and phrases in `hi` and `en`.
- `readables`: figures Sathi may read aloud, each by `#id` and page (balance, every bill's amount and due date, credit card due and limit, reward points, deposits total, loans outstanding, score and rate).
- `buttons`: things Sathi may light up and point at, never press (pay a bill, block or lock a card, redeem points, send money, open a deposit, ask for a cheque book, start the application).
- `protect`: boxes where Sathi stops listening (`#otp`; password boxes are protected automatically).

Every listed `#id` exists in the page it names: ids are set in `bankBills.ts`, `bankCards.ts`, `bankMoney.ts`, `bankLoans.ts`, `bankServices.ts` and `site.ts` (`terms(list, ids)`). Bill ids are `bill-{id}-amount`, `bill-{id}-due` and `pay-{id}`. Renaming an id means changing the pack and uploading it again. `tests/site.test.ts` keeps the routes and structure in step; Sathi's own `validatePack` checks the pack on upload.

## 4. Demo data and safety

- All data is made up. Passwords are stored as salted scrypt hashes; the sign-in screens say to use made-up details. The session is a random token in a cookie, kept hashed, ending after 30 idle minutes, 8 hours or sign-out; five wrong passwords lock the account for 15 minutes; the page signs out after 15 idle minutes.
- Each customer's demo account (balance, statement, paid bills, deposits, card switches, limits, blocked cards, card dues, points, requests, up to five demo loans) lives in the database (`GET`/`POST /api/bank`, signed in only; a change is saved only if the stored copy is still the one it was based on, else it is tried again, so two requests never overwrite each other). The rules are in `web/src/account.ts`, used by both sides. No money moves anywhere.
- The loan application's OTP, documents and e-sign are made-up samples behind buttons only the user presses; no file is read and no typed OTP is accepted.
- Text from users and data goes on the page with `textContent`, never `innerHTML`.

## 5. Folders

```
Kiranpath Bank/
  web/index.html, web/src/*.ts, web/public/journey.json   front end and pack
  server/   index.ts boot.ts app.ts auth.ts bankApi.ts bankDb.ts db.ts sathiConnector.ts sathiKey.ts
  api/      index.ts (the Vercel function)
  tests/    Vitest
  data/     the local SQLite database (gitignored); on Vercel the database is Turso
  Dockerfile, docker-compose.yml, .env.example, vercel.json
```

## 6. On Vercel

`vercel.json`: `buildCommand` builds and then renames `dist/index.html` to `dist/app.html`, so the CDN does not serve the home page itself. `/` and `/api/*` are rewritten to the function `api/index.ts`, which runs the same handler as the Node server (`createHandler` in `app.ts`, home page file `app.html`) and so sends the home page with `sathiHeaders(SATHI_URL)`. Every other file is static, with the headers of `HEADERS` (a test keeps them equal). State shared across instances (accounts, sessions, bank data, Sathi key) is in Turso. Kept per instance: the two request rate limiters, the sign-in lockout counters and the cached page token. Client address for the limits: first `X-Forwarded-For` value when `TRUST_PROXY=1`, else the socket address. Settings are listed in `.env.example` and README.
