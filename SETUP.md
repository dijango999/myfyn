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

MyFin reads the sender, subject and preview (and the email text when the preview has no amount), keeps only the amount, due date and sender, and never sends mail. The sign-in lasts about an hour; Google shows its consent screen each time you reconnect. While the app is in Testing mode Google may ask you to re-approve about every 7 days.

Instead of pasting the client ID, you can keep it in a file in OneDrive › Apps › MyFyn whose name mentions Google and
client (for example `MyFin Google Client ID.rtf`). MyFin reads it from there whenever you open Financial inbox.
While the Gmail sign-in is valid (about an hour), MyFin checks Gmail when it opens and when you tap refresh.

### Keep Gmail signed in, and record spending from Gmail

1. In Google Cloud › Google Auth Platform › **Clients** › your MyFin client, copy the **client secret** (starts with
   `GOCSPX-`) and paste it on its own line in the same `MyFin Google Client ID` file in OneDrive › Apps › MyFyn.
   It stays in your OneDrive only; it is never in the app's code on GitHub.
2. Google Auth Platform › **Audience** › **Publish app** (In production). In Testing, Google ends the sign-in after
   7 days. Google shows "unverified app" when you sign in; that is expected for your own app.
3. MyFin › Financial inbox › **Connect Gmail** once. From then on Gmail stays connected on all your devices and is
   checked when MyFin opens and when you tap refresh.

Receipts and card/bank alerts become expenses straight away, marked "from Gmail, not confirmed", on your card (or
bank) account in that currency. When you import a bank or card statement, a row with the same amount within 3 days
confirms the Gmail expense instead of adding it twice. Turn this off in Financial inbox if you prefer suggestions.

## Optional: Ask Gemini and Scan a bill

1. Open https://aistudio.google.com/apikey and create an API key (free tier is enough for personal use).
2. Save it in a text file named **MyFin Gemini API Key** in OneDrive › Apps › MyFyn (or paste it once in the chat panel).
3. Tap the ✦ button at the bottom right to ask questions, or **Scan a bill** on Add transaction (camera, photo/PDF, paste).

With "Include my numbers" on, each question is sent to Google Gemini with a summary of balances, spending, bills,
budgets and the latest 80 transactions. Scanned bills are sent to Gemini to be read. With a free key, Google may use
what you send to improve its products; turn the switch off, or use a paid key, if that matters to you.

## Optional: Family companion (for the person who runs the India household)

They record what they spend on their own phone; it arrives in MyFin on their account. They never see your data.

**On your phone (MyFin):**
1. More › **Family companion** › Set up. Enter their name; MyFin creates an INR account for them (or pick an existing one).
2. **Send money** whenever you transfer money to them, so MyFin knows what they received.
3. **Their phone** › Share link. Send the link to them (WhatsApp is fine: it holds only a public "drop box" key).

**On their phone:**
1. Open the link in Safari (iPhone) or Chrome, enter their name, tap **Use this phone as companion**.
2. Sign in with **their own** Microsoft account. MyFin asks only for its own folder in their OneDrive.
3. Share › **Add to Home Screen** (so the phone keeps the app's data).
4. Under *Finish setting up*: **Share code** (send it to you), then **open it in OneDrive** › Share › your Microsoft
   email › *Can view*. Tick "I've sent the code and shared the folder".
5. From then on: **+ Add expense** after each payment: amount, what for, type, for whom (Kids, Parents, …).

**Back on your phone:** Family companion › **Connect folder** › paste the code. Microsoft asks once to let MyFin read
files shared with you (`Files.Read.All`); for personal accounts this needs no change to the app registration.
MyFin then checks for new entries whenever you open the Family screen (at most every 10 minutes), or when you tap
**Check for new entries**.

If you later remove the permission: account.live.com/consent/Manage › MyFyn.

## Optional: Calendar reminders

More › **Calendar reminders** › choose when to be reminded › **Add to Calendar**. Your phone's Calendar then reminds
you of bills, renewals, school fees, card payments, EMIs and the next Zakat year, even when MyFin is closed.
Amounts are left out unless you tick the box. Add to Calendar again after big changes.
