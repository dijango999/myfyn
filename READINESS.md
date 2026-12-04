# MyFin readiness review (v0.5.0, December 2026)

An honest look at what is ready, what was only tested against stand-ins, and what to do before relying on MyFin
as the only record of the family's money.

## Verdict

**Ready for daily use by you, with two conditions:**

1. **Keep the recovery key safe** (since v0.7.0 there is no master password or PIN: MyFin opens straight away on
   devices it knows, and a new device is set up once with the recovery key). If every device forgets MyFin and the
   recovery key is lost, the data cannot be opened by anyone.
2. **Try each outside connection once on your real accounts** (list below). Gmail, My Gold and the family
   companion have only been tested against fake versions of Google and OneDrive.

Your data's safety does not depend on either: everything is encrypted on the device, saved with version checks,
and backed up daily. The two conditions are about who can open the app, and whether the connections work for real.

## What was tested, and how

All tests use synthetic data, a fake OneDrive/Gmail served inside the test browser, and real Chrome.

| Area | Test file | Checks |
|---|---|---|
| Vault, encryption, backups, restore, two-device merge | `tests/run.py` | 31 |
| Accounts, transactions, budgets, reports | `tests/phase2.py`, `tests/ledger.test.mjs` | 31 + 33 |
| Bills, claims, Zakat, property, vehicles, education | `tests/phase3.py` | 26 |
| Statement import, Gmail inbox | `tests/phase4.py`, `tests/parse.test.mjs` | 20 + 26 |
| PIN, quick open, refresh token, My Gold link | `pin.py`, `quick.py`, `rt.py`, `goldlink.py` | 17 + 7 + 5 + 16 |
| **Phase 5**: connected services, calendar reminders, security & cost check | `tests/phase5.py`, `tests/ics.test.mjs` | 28 + 21 |
| **Phase 6**: large vault performance | `tests/perf.py` | 7 |
| **Phase 6**: damage, missing files, failed saves, keyring tamper, backup cap | `tests/recovery.py` | 19 |
| **Phase 7**: family companion, two phones, two OneDrives | `tests/family.py`, `tests/famitem.test.mjs` | 33 + 20 |
| **Total** | | **340, all passing** |

### Performance (Mac, M-series, fake OneDrive with no network delay)

With 5 years and about 21,000 transactions (7.6 MB encrypted, the largest year file 5.4 MB):
unlock and show Home took about 0.5 s; every main screen opened in under 0.25 s; one save rewrote one file in about
40 ms; a full backup took about 0.4 s and passed its integrity check. Year files over 3.5 MB use OneDrive's chunked
upload, which is now tested too.

On a phone, opening is limited by **downloading** the vault: roughly 1.5 MB per 5,000 transactions. A typical
family year (2,000 to 4,000 transactions) is well under 1 MB, so this is not a concern for many years.

### Recovery

| Situation | What MyFin does | Tested |
|---|---|---|
| A data file in OneDrive is damaged | Still unlocks; Home names what could not be opened; changes to it are refused so the damage is never saved over; restoring a backup fixes it | yes |
| A data file is deleted from OneDrive | Treated as damaged (not as empty); restore recreates it | yes |
| A save fails half-way (server error) | Status shows the error; the change stays pending and goes out with the next save | yes |
| OneDrive busy (503/429) | Retried automatically with back-off | yes |
| Password lock in `keyring.json` altered | Refused as a wrong password (no crash); the recovery key still opens the vault and sets a new password | yes |
| Backups pile up | Only the newest 30 are kept | yes |
| Backup altered | Refused, nothing restored | yes (run.py) |
| Two devices change at once | Merged record by record | yes (run.py) |
| Offline | Change refused with a clear message, nothing half-saved | yes (run.py) |
| Lost both password and recovery key | Data cannot be decrypted by anyone. By design. | n/a |

## Not yet tried for real (do these once)

| Connection | How to try it | Expected |
|---|---|---|
| Gmail inbox | More › Financial inbox › your Google client ID › Check Gmail | DEWA/du/Netflix emails appear as suggestions |
| My Gold | Apply `integrations/my-gold-zakat-summary.patch` to My Gold, open My Gold once, then Zakat › Get amount from My Gold | The gold Zakat amount appears |
| Family companion | Steps in SETUP.md › Family companion. Ask for one ₹1 test entry | It appears on her account in MyFin after Check |
| Calendar reminders | More › Calendar reminders › Add to Calendar, on the iPhone | iOS offers to add the events; a reminder fires the day before |
| Large upload | Happens on its own after about 12,000 transactions in one year | Saves normally |

## Known limits and risks (accepted, or to decide later)

* **Quick open is on** (see Verdict). Highest priority.
* **Family companion needs `Files.Read.All` on your account**, asked for only when you tap Connect folder. On personal
  Microsoft accounts this is the narrowest permission that can read a folder someone else shared with you, but it is
  broader than MyFin needs: it could read *anything* shared with you. MyFin uses it only for read requests to that
  one folder (the tests check this), and keeps the token in memory. Disconnecting in Connected services stops it on
  the device; to withdraw it from your Microsoft account, use account.live.com/consent/Manage.
* **The companion's own list is kept unencrypted in her phone's browser storage** (her own entries, on her own phone).
  The copies in her OneDrive are sealed; only your MyFin can read them. She cannot see your data at all.
* **Safari may clear website storage after weeks without use** unless the app is on the Home Screen. On her phone,
  that would lose unsent entries and her on-phone list (your copy is unaffected). Ask her to Add to Home Screen.
* **Entries she sends can't be confirmed back to her** (no server). She sees "All sent" once they are in her OneDrive;
  you see them after Check.
* **Reminders when the app is closed** come from the phone's Calendar, not from MyFin. Re-export after big changes.
* **The Microsoft refresh token is stored on each device** (unchanged since phase 1). It can reach only MyFin's app
  folder, where everything is encrypted.
* **No bank connections** in the UAE or India: neither has a personal-use route. Use Import statement.

## Before calling it done

- [ ] Turn off Quick open, set a PIN, turn on Face ID on the iPhone
- [ ] Check the recovery key (Security › Check recovery key)
- [ ] Try the four connections above once
- [ ] Copy a backup into the OneDrive Personal Vault
- [ ] Look at More › Security & cost check: it should say "All good"
