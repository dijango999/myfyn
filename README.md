# MyFyn

Private personal and family finances for the UAE and India. Everything is encrypted on your device
and stored in **your own OneDrive** (`OneDrive › Apps › MyFyn`). This repository holds only the app's code:
no data, no keys, no secrets.

**Status:** phase 1 — secure foundation (sign-in, encryption, vault, backups, restore).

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
