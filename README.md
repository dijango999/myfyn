# MyFyn

Private personal and family finances for the UAE and India. Everything is encrypted on your device
and stored in **your own OneDrive** (`OneDrive › Apps › MyFyn`). This repository holds only the app's code:
no data, no keys, no secrets.

**Status:** v0.5.0: phases 1 to 7 built. See [READINESS.md](READINESS.md) for what is tested and what to check before relying on it.

## Security in one paragraph
A master password is turned into a key with Argon2id (libsodium, 64 MB). That key — and separately a
recovery key and Face ID / Touch ID (WebAuthn PRF) — locks a random 256-bit data key. Every file is
encrypted with AES-256-GCM before upload, under a random file name. Microsoft sign-in uses PKCE and asks only
for `Files.ReadWrite.AppFolder`, so MyFyn cannot see the rest of your OneDrive. Encryption keys live in memory
only and are cleared when the app locks. Microsoft's refresh token is kept on the device so the app opens without a
login bounce; it reaches only encrypted files and is removed on sign-out.
Libraries are served from this site (no third-party scripts) under a strict Content Security Policy.

See [SETUP.md](SETUP.md) for setup and recovery, and `tests/run.py` for the automated tests (synthetic data only).


## Phase 2 (v0.2.x)
Ledger engine (double-entry style postings, transfers/card payments/EMI handled correctly), dashboard, accounts, cards, loans with prepayment calculator, lending, budgets, goals, reports and CSV export (formula-safe). Themed with the MyFin graphite/orange identity.

Tests: `node tests/ledger.test.mjs`, `python3 tests/run.py`, `python3 tests/phase2.py` (synthetic data only).

## Unlocking and layout
Master password once per device; then a 4-digit PIN. The vault key is kept on the device locked by the PIN (Argon2id) and a non-extractable device key; 5 wrong PINs delete it. Wide screens (Mac) get a sidebar layout and centred dialogs.

Tests: `python3 tests/pin.py`, `python3 tests/rt.py` as well.

## Phase 3 (v0.3.x)
Bills, taxes and subscriptions (due dates, mark paid, attach an existing payment, recurring-payment suggestions), company claims with reimbursements, Zakat (worked calculation, saved records, payments, manual gold amount), property, vehicles (fuel economy, running costs, renewals), education (children, fees, part payments), and a plain connected-services register. Payments are ordinary transactions linked with `link`, so nothing is counted twice. Test: `python3 tests/phase3.py`.

## Phase 4 (v0.4.x)
Bank and card statement import (CSV or pasted text) with a duplicate check and reconciliation; a read-only Gmail inbox for bills and receipts. Tests: `tests/phase4.py`, `node tests/parse.test.mjs`.

## Phase 5 (v0.5.0): connected services, calendar reminders, security & cost check
Connected services shows what is connected right now, what each can see and cost, and disconnects it. Calendar reminders exports due dates (bills, renewals, fees, card payments, EMIs, Zakat year) as an .ics file with alarms, so the phone's Calendar reminds you while MyFin is closed. Security & cost check reviews quick open/PIN, recovery key, Face ID, backups, damaged data, extra permissions and recent sensitive changes, and lists running costs (AED 0). Tests: `tests/phase5.py`, `node tests/ics.test.mjs`.

## Phase 6 (v0.5.0): performance and recovery
`tests/perf.py` (about 21,000 transactions, chunked uploads) and `tests/recovery.py` (damaged or missing files, failed saves, retries, altered keyring, backup cap). Results and open items: [READINESS.md](READINESS.md).

## Phase 7 (v0.5.0): family companion
A family member records expenses on their own phone (companion mode, same app address). Entries are sealed to your vault's inbox key, saved in their own OneDrive, shared with you read-only, and booked on their account in MyFin. Set-up: [SETUP.md](SETUP.md). Tests: `tests/family.py`, `node tests/famitem.test.mjs`.

## Running the tests
`pip install playwright` and Google Chrome (Linux `/usr/bin/google-chrome` or macOS `/Applications/Google Chrome.app`). Then `python3 tests/<name>.py` for run, phase2, phase3, phase4, pin, quick, rt, goldlink, phase5, family, perf, recovery; and `node tests/<name>.test.mjs` for ledger, parse, ics, famitem.
