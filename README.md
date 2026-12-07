# Kiranpath Bank (prototype)

A made-up demo bank: sign-in, bills, cards, deposits, loans and a loan application. All data is invented and nothing is real. It is a **customer of Sathi**, a separate voice-helper service, and works fully without it.

## Run

```
npm install
npm run build
npm start          # http://localhost:3001
```

`npm run dev` runs the Vite dev server (without Sathi). `npm test` runs the tests; `docker compose up --build` runs the bank on http://localhost:3001.

The first run makes a demo database in `data/` (gitignored). Use made-up details to sign up.

## Connect to Sathi

Sathi shows a round "Sathi" button on the bank's pages, opens pages, reads figures and points at buttons. It never presses anything. Steps:

1. In Sathi's admin site, add this bank with its **exact address** (default `http://localhost:3001`, no path). Upload `web/public/journey.json` as the bank's pack (the admin does this; the pack's `site` section lists the pages, figures and buttons Sathi may use).
2. Make a one-time code in the admin site (valid 10 minutes). Copy `.env.example` to `.env` and fill in `SATHI_URL`, `SATHI_SITE_ID`, `SATHI_PAIRING_CODE` (and `PUBLIC_ORIGIN` if the address is not `http://localhost:3001`).
3. Start the bank. The server spends the code, saves the key in `data/sathi-key.json` and, asks Sathi for a page token. Only a signed-in customer can get it (`GET /api/sathi-token`); the page then adds `<script src="{SATHI_URL}/sathi.js" data-token="...">` itself. The sign-in and sign-up screens never load Sathi. A restart needs no new code; a lost key file needs a new one.
4. If Sathi is down or not configured, no script is added and the bank works as usual (one line is logged).

The key and the code stay on the server. Never commit `.env` or `data/`. Details: [Architecture.md](Architecture.md). Under Docker, `SATHI_URL` must be reachable from both the container and the visitor's browser.

If a bank page's `id` is renamed, update the `site` section of `web/public/journey.json` and upload the pack again in Sathi's admin site.
