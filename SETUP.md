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
