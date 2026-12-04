# MyFyn — setup and recovery

## 1. Microsoft app registration (once)
1. https://entra.microsoft.com → **App registrations** → **New registration**.
2. Name **MyFyn** (this becomes the folder `OneDrive › Apps › MyFyn`).
3. Supported account types: **Personal Microsoft accounts only**.
4. Redirect URI: **Single-page application (SPA)** → `https://dijango999.github.io/myfyn/`
5. **API permissions** → Microsoft Graph → Delegated: `Files.ReadWrite.AppFolder`, `User.Read`, `offline_access`, `openid`, `profile`.
   Do **not** add `Files.ReadWrite` or `Files.ReadWrite.All`.
6. Copy the **Application (client) ID** into `js/config.js` (`clientId`).

## 2. First launch
1. Open https://dijango999.github.io/myfyn/ in Safari (iPhone) or Chrome (Mac) → sign in with Microsoft.
2. Choose a master password (12+ characters). It is not your Microsoft password.
3. Write down the **recovery key** (12 groups of 4 characters). Keep it on paper or in a password manager —
   never in OneDrive or your Microsoft account.
4. Security → turn on Face ID / Touch ID for each device.
5. iPhone: Share → **Add to Home Screen**.

## 3. Backups
* An encrypted backup is made on the first unlock of each day; 30 are kept in `Apps/MyFyn/backups`.
* Once a month, copy the newest backup file into your **OneDrive Personal Vault** by hand
  (MyFyn has no access to the Personal Vault — no app does).
* Restore: Security → tap a backup → it is decrypted and integrity-checked first; a backup of the current
  state is taken before anything is replaced.

## 4. If something goes wrong
| Situation | What to do |
|---|---|
| Forgot master password | Unlock screen → **Use recovery key** → choose a new password |
| Lost recovery key (still know password) | Security → **Make a new recovery key** |
| Lost both | The data cannot be decrypted by anyone. Start a new vault. |
| New phone | Sign in, unlock with password, turn on Face ID again |
| "Some data couldn't be opened" | Security → restore the newest backup that passes its check |

## 5. What is stored where
| Place | What |
|---|---|
| OneDrive › Apps › MyFyn | `keyring.json` (locked keys only), `db/*.bin` (encrypted), `backups/*.bin` (encrypted) |
| This browser | the client ID, a "signed in before" flag, and during sign-in only, a one-time PKCE code |
| GitHub | the app code |

## Optional: Gmail bills and receipts (read-only)

MyFin can suggest bills and receipts from your Gmail. It needs a free Google client ID that only you hold.

1. Open https://console.cloud.google.com/ and create a project (any name).
2. APIs & Services → Library → enable **Gmail API**.
3. APIs & Services → OAuth consent screen → External → fill the app name and your email → add the scope `gmail.readonly` → under **Test users** add your own Gmail address. Leave the app in *Testing*; no Google review is needed for personal use.
4. APIs & Services → Credentials → Create credentials → **OAuth client ID** → Web application. Under *Authorized redirect URIs* add `https://dijango999.github.io/myfyn/` (with the trailing slash).
5. Copy the client ID (ends with `.apps.googleusercontent.com`). In MyFin: More → Financial inbox → paste it → Connect Gmail.

MyFin reads only the sender, subject and a short preview, keeps the amount, due date and sender, and never sends mail. The sign-in lasts about an hour; Google shows its consent screen each time you reconnect. While the app is in Testing mode Google may ask you to re-approve about every 7 days.
