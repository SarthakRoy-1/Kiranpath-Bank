# Kiranpath Bank (prototype)

A made-up demo bank: sign-in, bills, cards, deposits, loans and a loan application. All data is invented and nothing is real. It is a **customer of Sathi**, a separate voice-helper service, and works fully without it.

## Run

```
npm install
npm run build
npm start          # http://localhost:3001
```

`npm run dev` runs the Vite dev server (without Sathi). `npm test` runs the tests; `docker compose up --build` runs the bank on http://localhost:3001.

The first run makes a demo database in `data/` (gitignored). Use made-up details to sign up. Set `TURSO_DATABASE_URL` (and `TURSO_AUTH_TOKEN`) to use a Turso database instead; the Docker image uses the local file only.

## Connect to Sathi

Sathi shows a round "Sathi" button on the bank's pages, opens pages, reads figures and points at buttons. It never presses anything. Steps:

1. In Sathi's admin site, add this bank with its **exact address** (default `http://localhost:3001`, no path). Upload `web/public/journey.json` as the bank's pack (the admin does this; the pack's `site` section lists the pages, figures and buttons Sathi may use).
2. Make a one-time code in the admin site (valid 10 minutes). Copy `.env.example` to `.env` and fill in `SATHI_URL`, `SATHI_SITE_ID`, `SATHI_PAIRING_CODE` (and `PUBLIC_ORIGIN` if the address is not `http://localhost:3001`).
3. Start the bank. The server spends the code, saves the key in the database (table `sathi_key`) and asks Sathi for a page token. Only a signed-in customer can get it (`GET /api/sathi-token`); the page then adds `<script src="{SATHI_URL}/sathi.js" data-token="...">` itself. The sign-in and sign-up screens never load Sathi. A restart needs no new code; a lost database needs a new one (an older `data/sathi-key.json` is no longer read).
4. If Sathi is down or not configured, no script is added and the bank works as usual (one line is logged).

## Deploy on Vercel

The site is static files plus one Node function (`api/index.ts`) that answers `/api/*` and the home page. The home page is sent by the function, not the CDN, so its content policy can include `SATHI_URL` (script, connect, `media-src 'self' blob:`). Vercel has no files that last, so accounts, sessions, the bank data and the Sathi key live in a Turso database.

The owner does these steps (nothing here pushes or deploys):
1. Create a Turso database and a token for it (`turso db create kiranpath`, `turso db show kiranpath --url`, `turso db tokens create kiranpath`).
2. In the Vercel project (Settings, Environment Variables) set:
   - `TURSO_DATABASE_URL` (`libsql://...`) and `TURSO_AUTH_TOKEN`: required. Without the URL the function refuses to start and logs `TURSO_DATABASE_URL_not_set`.
   - `TRUST_PROXY=1`: so the rate limits count each visitor's address (taken from the first value of `X-Forwarded-For`).
   - To connect Sathi: `SATHI_URL`, `SATHI_SITE_ID`, `SATHI_PAIRING_CODE` and `PUBLIC_ORIGIN` (the site's exact https address). The first signed-in visitor starts the pairing; the key is saved in Turso, so later instances reuse it. Mark the token and code as sensitive.
3. Deploy. The tables are created on first use.

The sign-in lockout and the request rate limits count in the memory of each server instance, so on Vercel each instance counts alone (a cold start forgets them). Sessions, accounts and bank data are shared through the database.

The key and the code stay on the server. Never commit `.env` or `data/`. Details: [Architecture.md](Architecture.md). Under Docker, `SATHI_URL` must be reachable from both the container and the visitor's browser.

If a bank page's `id` is renamed, update the `site` section of `web/public/journey.json` and upload the pack again in Sathi's admin site.
