# Kiranpath Bank: Rules for AI agents

## 1. Purpose

Kiranpath Bank is a **demo bank website** (all data made up) that is a customer of **Sathi**, a separate voice-helper service. It must run with `npm start` or `docker compose up` and no keys, and it must work fully without Sathi. Read [README.md](README.md) and [Architecture.md](Architecture.md) first; [Design.md](Design.md) for colours and spacing.

## 2. What to use

| Use | For |
|---|---|
| TypeScript (strict) | All code |
| Vite | Front-end build |
| Node 22 built-ins (`http`, `fs`, `fetch`, `node:sqlite`) | Server |
| Vitest | Tests |
| `@libsql/client` (exact version, `/web` entry, HTTP only; owner's decision of 2026-12-07) | Turso database on Vercel; the local file uses `node:sqlite` |
| Google Material Symbols (Apache 2.0), path data inlined in `icons.ts` (owner's decision, 2026-12-07; Phosphor and the 3D pictures are no longer used) | Icons and pictures |

Pin exact versions and commit the lockfile. The server code is async and reaches the database only through `server/db.ts`. Ask before adding any other dependency. Small files, one job each, plain functions. All user-facing text comes from `web/public/journey.json` in `hi` and `en`. Colours, spacing and fonts come from Design.md tokens.

## 3. Sathi is a separate service

- Do not build voice, speech, AI or a "Sathi" feature into the bank, and do not copy Sathi's code here. The bank's job is to be a good customer: a connector (`server/sathiConnector.ts`), a script tag, the `site` section of the pack and stable ids.
- Keep every `#id` that the `site` section lists. If you rename or remove an element, change the pack in the same commit and tell the owner to upload the pack again in Sathi's admin site.
- Anything that pays, transfers, confirms, deletes, signs or takes an OTP, PIN or password is the customer's to press. Never list one as something Sathi may do; `buttons` are only lit up, never pressed. Keep `#otp` in `site.protect`.
- The Sathi key, the pairing code and page tokens never go into a page, a log, a test fixture or git. `.env` and `data/` are gitignored. The key is kept in the database table `sathi_key` and read only by the connector; the Turso token stays in the environment.

## 4. What to avoid

- React or other UI frameworks; real bank accounts or payments. A demo database (Node's built-in SQLite) and demo sign-up and sign-in with email, phone and password are allowed by the owner's decision of 2026-12-03. Passwords are stored only as salted scrypt hashes, users are told to use made-up details, and Sathi is not loaded on the sign-in screens.
- Any real Aadhaar, PAN, bank or personal data. The document steps and the OTP use made-up samples behind buttons only the user presses; the app asks for no file and accepts no typed OTP.
- Inventing loan terms or giving advice. Loan figures come from the fixed formula and the numbers under `terms` in the pack.
- Claiming a real lender, KYC or e-sign integration. A visible "Prototype" label stays on every page.
- Unverified statistics.

## 5. Security and best practices

- Render text with `textContent`, never `innerHTML`, for anything from users or APIs.
- Server: validate every request body, cap its size, allow only known routes, block path traversal in static files.
- Do not log form values. Do not show stack traces to users. Never swallow an error silently; the Sathi connector logs one line and carries on.
- Commit small working steps. Scan for secrets before every push. Do not push, deploy or make the repo public without asking the owner.

## 6. Commands

```powershell
npm install
npm run dev      # Vite dev server, no Sathi
npm test
npm run build    # type-check and build
npm start        # http://localhost:3001 (build first)
```

Stop and ask the owner when a requirement conflicts, a safety rule would need to change, or the same fix has failed twice.
