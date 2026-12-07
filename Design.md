# Kiranpath Bank: Design system

## 1. Brand identity

- **Name:** Kiranpath Bank, a made-up bank for a demo. It is not a real bank or lender.
- **Look:** a real-looking mobile banking site (app bar, home, bottom bar, cards). A "Prototype" label is at the top of every page and a note in the footer says nothing is real.
- **Voice helper:** none of its own. The bank is a customer of Sathi, a separate service that adds its own button and panel with a script (see README.md). Sathi's look is kept inside its own Shadow DOM and is not designed here.

## 2. Colour and theme

Light theme only for Round 2.

| Token | Hex | Use |
|---|---|---|
| `--color-primary` | `#0F766E` | Primary actions |
| `--color-primary-dark` | `#99F6E4` | Pressed state, headings on tint |
| `--color-primary-tint` | `#0F2B2A` | Tinted panels |
| `--color-bank` | `#2563EB` | DemoLoan hero, logo, step circles |
| `--color-bank-dark` | `#070A14` | Demo notice, footer, headings on white |
| `--color-line` | `#273048` | Card and table borders |
| `--color-highlight` | `#F59E0B` | Field highlight ring only |
| `--color-bg` | `#0C1020` | Page |
| `--color-surface` | `#161C30` | Cards, inputs |
| `--color-text` | `#F3F5FB` | Body text |
| `--color-text-muted` | `#AAB3C8` | Secondary text |
| `--color-border` | `#6B7694` | Input borders |
| `--color-success` | `#4ADE80` | Done |
| `--color-danger` | `#FCA5A5` | Errors, stop |

Never rely on colour alone: pair it with an icon or text. Do not put white text on the highlight colour.

**Dark banking look (2026-11-28):** the whole app is dark. White text on coloured buttons uses `--color-on-accent`; headings use `--color-heading`; links and icons use `--color-link`; the home panel runs from `--color-hero-top` to `--color-hero-bottom`; the Sathi promo card uses `--color-promo`. The app presents as Kiranpath Bank, a made-up bank (logo in `web/public/logo.svg`). Files: `bank.ts` (header, home, bottom bar), `bankMoney.ts` (statement, send, deposits), `bankLoans.ts` (offers, instalment calculator, demo loans and repayments), `bankBills.ts` (25 sample bills by category, auto-pay choice, paid list), `bankCards.ts` (debit and credit card, statements, limits, block, rewards, the bank's own advertisements, marked, below the card's own content), `bankMore.ts` (profile, settings, notifications, search, help), `bankUi.ts` (shared pieces), `account.ts` (sample account in memory). Home shows the logo with notification, search and log-out buttons, the account line, balance, a foldable summary of four figures that are links (card outstanding, deposits, loans outstanding, score), then the loan card with Start, recent activity, bills due (running loan instalments first), send money and one row of the bank's own offers. From 960px home flows in two columns without gaps. Bottom bar pages show their title in the header; other bank pages show a back arrow. Log out asks first, then reloads, which clears everything. Money actions use saved sample payees only and ask for Confirm; there is no box for mobile, account, UPI, card or PIN numbers. The application shows a three-part step bar. Figures and buttons that Sathi may read or light up carry a stable `id` (listed in the `site` section of `journey.json`).

## 3. Spacing

4px base: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 24, `--space-6` 32, `--space-7` 48.

Screen padding 16. Gap between fields 16. Between sections 24.

## 4. Border radius

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 6px | Chips |
| `--radius-md` | 10px | Inputs, buttons |
| `--radius-lg` | 16px | Cards |
| `--radius-full` | 999px | Round buttons |

## 5. Components

| Component | Spec |
|---|---|
| Primary button | 48px high, full width on mobile, primary fill, white text |
| Secondary button | 48px, white, primary border and text |
| Input | 48px, label above, 1px border, error text below |
| Credit score meter | Half-circle SVG arc above the e-KYC form, after the loan details are in, with the instalment summary under it; score, band word and "sample, not from CIBIL" note as text. On first appearance the arc sweeps and the number counts up for about 2 seconds (skipped under reduced motion). Sample scores are 650 to 900, so the arc is primary (Good) or success (Excellent, 750+) |
| KFS table | Label left, amount right, large figures |
| Prototype notice | A "Prototype" label at the top of every page, one line in the footer, a note under each sample button and on the final screen |

Accessibility: touch targets 48px or more, visible focus ring, captions announced with `aria-live="polite"`, every voice step also possible by touch, respect `prefers-reduced-motion`.

## 6. Icons

**2026-11-29 (icons replaced 2026-12-07):** every icon, including those on tiles, empty screens and the finished screen, is a Google Material Symbols (Outlined) path inlined in `icons.ts`; Phosphor and the Fluent 3D pictures are no longer used. A greeting asks for the language when the app opens, followed by a walkthrough whose arrow points at the loan Start button and Reach us.

## 7. Layout

Phone first: one column, at most 430px wide, centred. From 960px every screen fills the window: sign-in and sign-up split into a bank panel and the form; the bank has a side menu with every page and two columns of cards; the loan application stays one centred column, at most 680px wide. The home page opens with heading, intro, a small picture, three points, and Start; loan offers are one swipeable row; how it works, documents, questions and safety are folded sections. No horizontal scroll at 320px. Choices are tap buttons.

## 8. Fonts

- `Noto Sans` for Latin, `Noto Sans Devanagari` for Hindi.
- Self-host the files so the app does not depend on a font server.
- Stack: `"Noto Sans", "Noto Sans Devanagari", system-ui, sans-serif`.
- Weights: 400, 600, 700.

## 9. Typography

| Style | Size / line height | Weight |
|---|---|---|
| Title | 24 / 32 | 700 |
| Heading | 20 / 28 | 600 |
| Body | 16 / 26 | 400 |
| KFS amount | 28 / 36 | 700 |
| Small | 14 / 22 | 400 |

Use `rem` units. Never below 14px. Line height stays generous for Devanagari marks. Format amounts as ₹1,25,000.
