# Sathi: Architecture

Requirements are in [PRD.md](PRD.md). This is the planned design; update it when the code differs.

**Built so far: keyless mode only.** The keyed mode described here (Sarvam, Claude, every `/api` route, `sarvam.ts`, `claude.ts`) is **planned and not built**. The server only serves static files, and no AI model is called.

## 1. System overview

One container. A small Node server serves the built front end and, only when keys exist, proxies calls to Sarvam and Claude so keys never reach the browser.

```
Browser (Chrome)                          Node server              External (keyed mode only)
┌───────────────────────────────┐        ┌────────────────┐
│ DemoLoan screens              │        │ static files   │
│ Sathi widget                  │ /api/* │ GET  /api/mode │──► Sarvam (STT, TTS)
│  speech ─► brain ─► guard ─►  │ ─────► │ POST /api/stt  │
│  actions / highlight / voice  │        │ POST /api/turn │──► Claude (Haiku, Sonnet)
│ journey pack (JSON)           │        │ POST /api/tts  │
└───────────────────────────────┘        └────────────────┘
```

| Concern | Keyless mode | Keyed mode |
|---|---|---|
| Speech to text | Web Speech API `SpeechRecognition` | Sarvam |
| Understanding | Phrase matching from the journey pack | Claude |
| Text to speech | `speechSynthesis` | Sarvam, browser as fallback |

Chrome's speech recognition needs internet and sends audio to Google's service. Say so in the app. Browser language codes: `hi-IN`, `en-IN`. If the device has no Hindi voice, captions still show.

## 2. Data flow and architecture

### One turn

1. User speaks. The mic is muted while Sathi is speaking.
2. Speech becomes text.
3. If Sathi is waiting for a confirmation, `confirm.ts` matches yes or no by keyword. The LLM is never asked. Anything unclear is **no**.
4. Otherwise the brain (rules or Claude) returns an intent.
5. `guard.ts` validates the intent against the journey pack.
6. Sathi speaks and shows captions, then highlights, or asks for confirmation.
7. After a clear yes, `actions.ts` performs the one action and records how to undo it.

### Intent contract (both brains return this)

```json
{
  "say": "I will fill your loan amount as twenty thousand rupees. Shall I?",
  "fieldId": "loan_amount",
  "action": "fill",
  "value": "20000"
}
```

`fieldId`, `action` and `value` are optional. With no `action`, nothing on the page changes.

### Guard rules (enforced in code, not in the prompt)

- `fieldId` must exist on the **current** screen.
- `action` must be in that field's `actions` list.
- A field marked `protected` can only be highlighted.
- `value` must pass the field's validation.
- In guide mode, or before a mode is chosen, every action becomes a highlight.
- Form answers are filled silently as they are given, then read back one at a time, each box lit, for one final check: yes confirms; no offers change or cancel, and cancel restores the boxes. Every button press needs its own confirmation.

### Session state

```
idle → choosing_mode → listening → thinking → speaking → listening
                                         └→ awaiting_confirm → acting → listening
```

Sign up and sign in (`login.ts`, `authRules.ts`, `server/auth.ts`): email or mobile with a password, stored as a salted scrypt hash; the session is a random token in an `HttpOnly`, `SameSite=Strict` cookie, kept hashed, one per account, ending after 30 idle minutes, 8 hours or sign-out; five wrong passwords lock the account for 15 minutes; the page also signs out after 15 idle minutes (`idle.ts`). Sathi is added only after sign-in. There is no email or SMS check yet, so addresses and numbers are not verified. A static copy has no server and offers only a sample button. Each customer's demo bank account (balance, statement, paid bills, deposits, auto-pay choices, card switches, daily limits, blocked cards, credit card dues, reward points, cheque book and complaint requests) is kept in SQLite on the server (`server/bankDb.ts`, `GET`/`POST /api/bank`, signed in only); the rules are in `web/src/account.ts`, used by both sides. All of it is made up. Without a server (static hosting) it stays in memory. The loan form lives in memory in the browser and is not saved. The one exception: when the user presses e-sign themselves, the demo loan's amount, period and rate are recorded in their account (`loan` action; the rate must be one the pack offers, and the server works out every figure). At most five are kept. The Loans page shows them with a repayment schedule on the reducing balance (`schedule` in `journey.ts`; the last instalment takes the rounding), lets the next instalment or the whole principal still owed be paid, and has an instalment calculator. Two items are stored in `localStorage`: the random sample credit score (`score.ts`) and a flag that the walkthrough has been seen (`welcome.ts`).

Sathi on bank pages (`sathi/bankVoice.ts`): a pure function matches the words against `bankVoice` phrases in the journey pack, in a fixed order of topics, and returns the page to open, a sentence built from the account, and the part to light up. It returns no actions, so nothing there can be pressed or changed, and any waiting "yes" is dropped. Words with OTP, PIN, password or CVV are masked and answered with a warning. Unmatched words go to the loan conversation on home only.

Banks as customers (`server/tenants.ts`, started 2026-12-07, owner's plan: Sathi is a B2B service): each bank is registered with a name and its web address. The admin makes a one-time pairing code (only its hash is kept, valid 10 minutes, ten wrong tries a minute stops guessing); the bank's server spends it from its registered address and receives a key that is worked out from a master secret and a counter, so no key is stored. The bank's server signs a request with that key to get a page token (15 minutes, checked against the page's web address). A key lives only on the bank's server, never in its pages. Disconnecting, disabling or pairing again changes the counter and ends the old key and tokens. Not yet built: the admin site, the embeddable script, per-bank packs.

Bank-facing routes (`server/sathiApi.ts`, all JSON, answered before the demo bank's own): `POST /api/sathi/pair` {code, origin} gives {siteId, key}; `POST /api/sathi/token` {siteId, stamp, body, signature} gives a page token, where the signature is HMAC-SHA256 of `stamp.body` with the key, in hex, and the stamp is within five minutes; `GET /api/sathi/pack` with `Authorization: Bearer <token>` returns that bank's journey pack, and CORS allows only the web address the token was made for (the browser's first question is answered for any connected bank's address). A bank's pack is checked by `validatePack` when stored (`setPack`, at most 500 KB) and a refused pack changes nothing. The pack cannot unlock the never-list: `guard.ts` still treats those controls as the user's alone. There is no way yet to register a bank or make a code except in code; the admin site is next.

### Journey pack shape

```json
{
  "app": "DemoLoan",
  "helpline": "demo number",
  "screens": [
    {
      "id": "ekyc",
      "explain": { "hi": "...", "en": "..." },
      "fields": [
        {
          "id": "otp",
          "selector": "#otp",
          "protected": true,
          "actions": [],
          "explain": { "hi": "...", "en": "..." },
          "phrases": { "hi": ["..."], "en": ["where does the otp come from"] }
        }
      ]
    }
  ],
  "offers": [
    { "amount": 20000, "tenureMonths": 12,
      "kfs": { "emi": 0, "totalPayable": 0, "interestRate": 0, "fees": [] } }
  ]
}
```

Allowed actions: `fill`, `select`, `scroll`, `next`.

The real pack is [web/public/journey.json](web/public/journey.json); it also holds `languages`, `ui` strings and each field's `type` and `label`. Field `phrases` are added in Phase 3. Every field's DOM id equals its field id.

Screens, in order: `welcome`, `aadhaar_upload`, `loan`, `ekyc`, `statement`, `mandate`, `kfs`.

Protected fields: `aadhaar`, `aadhaar_file`, `statement_file`, `otp`, `mandate_consent`, `mandate_approve`, `kfs_consent`, `esign`.

Loan form field IDs, in order: `name`, `business`, `monthly_income`, `existing_emi` (0 allowed; its `zero` and `none` phrases mean 0), `loan_amount`, `purpose`, `tenure` (3, 6, 9 or 12 months). Amount and purpose are free entries. `journey.ts` works out the KFS from `terms` in the pack (reducing-balance EMI, fee, GST, APR) and limits the loan so the new EMI is at most 50% of monthly income minus current EMIs, capped at ₹5,00,000.

Languages are keys in the pack (`hi`, `en`). Adding one means adding its text, phrases, number handling and speech check, with no new screen code.

## 3. Folder and file structure

```
Sathi/
  docker-compose.yml
  Dockerfile
  .env.example            # variables the app reads (HOST, PORT); no secrets
  .gitignore
  .dockerignore
  README.md
  package.json
  PRD.md  Architecture.md  Agents.md  Phases.md  Design.md  Memory.md  CONTEXT.md
  web/
    index.html
    src/
      main.ts             # draws every screen from the journey pack
      journey.ts          # pack types, validation, field checks (shared contract)
      score.ts            # sample credit score: random once, kept in the browser
      dom.ts              # element helper
      styles.css          # tokens from Design.md
      sathi/
        widget.ts         # button, panel, captions
        speech.ts         # browser and server speech behind one interface
        brain.ts          # rules (keyless) or /api/turn
        confirm.ts        # yes / no matching
        guard.ts          # intent validation
        actions.ts        # applies an approved change, returns its undo
        session.ts        # mode, pending confirmation, prompts, KFS check
        plain.ts          # hesitant speech to the words that matter
        capture.ts        # spoken words to a suggested value
        numbers.ts        # spoken numbers to digits, Indian amount reading
        text.ts           # text normalising for matching
    public/
      journey.json
  server/
    index.ts              # static files and routes
    sarvam.ts
    claude.ts
  tests/                  # guard, confirm, numbers, journey pack
```

## 4. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for a two-day build |
| Front end | Vanilla TypeScript with Vite | Widget must drop into any site without a framework |
| Server | Node 22, built-in `http` | Four routes do not need a framework |
| Speech | Web Speech API; Sarvam with keys | Keyless must work |
| LLM | `@anthropic-ai/sdk`: `claude-haiku-5-5` for most turns, `claude-sonnet-5-5` for KFS and hard cases | Cost and quality |
| Tests | Vitest | Works with Vite |
| Run | Docker Compose, port 3000 | Submission requirement |

Claude notes: get the intent with structured outputs (`output_config.format`). Do not force `tool_choice`; Sonnet 5.5 rejects it. Check the Sarvam request format in its current docs before writing `sarvam.ts`.

## 5. Scalability and future considerations

None of this is built in Round 2.

- **Distribution:** one `<script>` tag for web, later an Android SDK. Isolate styles with Shadow DOM.
- **Many lenders:** one journey pack per lender, versioned and validated.
- **Languages:** add text to the pack and test speech per language before claiming it.
- **Latency:** stream speech and replies; cache audio for fixed lines such as the OTP warning.
- **Cost:** prompt-cache the journey pack; keep replies to two sentences.
- **Hosting:** stateless server, so it can scale horizontally; offer India-hosted or on-premise.
- **Compliance:** DPDP Act, UIDAI and RBI digital lending rules need review before any real data.
- **Analytics:** anonymous step-level drop-off, with consent.
