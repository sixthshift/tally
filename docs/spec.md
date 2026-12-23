# Tally — spec

This is the contract. When it and the code disagree, fix one of them on purpose.

## 1. What success looks like

The app gets used only if logging a spend is faster than forgetting to. So the one number that matters:

> From unlocking the phone to a saved spend: **under 10 seconds**, with no signal.

## 2. People and words

- **Card** — one gift card: a merchant, a number, maybe a PIN, a balance, maybe an expiry.
- **Entry** — one line in a card's history. The balance is worked out from the entries (§5).
- **Wallet** — a shared group of cards, such as "Household". Everyone in a wallet sees all its cards. Every card is in exactly one wallet.
- **Member** — a person in a wallet. Role `owner` (can invite, remove members, change roles, rename, delete or restore the wallet) or `member`.
- **Admin** — the first person to set the instance up. The only extra power: issuing a device link for *any* user, to get them back in.

## 3. User flows

### 3.1 First run

1. While the server has no users, each start prints a one-time setup link to its log. It works once, for 7 days, and a newer link replaces it.
2. Opening it asks for a name, then registers a passkey on this device.
3. That person becomes the admin, and the owner of a new wallet named "Home".

### 3.2 Adding a card

One screen, headed by the card itself, which takes shape as you type. Only the **shop**, **balance** and an answer about **expiry** are required. It needs a connection, and a wallet to put the card in (§3.5).

- **Shop** — with suggestions from shops already used. The rest of this page calls it the merchant.
- **Balance** — becomes the card's first balance check (§5).
- **Card number** — saved and copied without spaces. A number that is all digits is shown in groups of four, and breaks across lines only between them. One with letters or dashes is shown as typed.
- **PIN** — optional, hidden while typing.
- **Expiry** — **Has a date**, **No expiry** or **Not sure**, with none selected at first. **Not sure** saves the card as not recorded.
- **Barcode** — `Code 128` (default), `QR`, `EAN-13`, or `None`. Asked only once there is a number, and drawn as you type, to hold against the physical card.
- **Wallet** — defaults to the last one used. Hidden when you belong to only one.
  - If it goes while the form is open, what was typed stays. Tally asks you to choose another, or says the card can't be saved if you have none.
- More (collapsed): **label** (such as "Birthday from Mum"), **balance-check link** (the retailer's own page), **notes**, and **photos** of the front and back.

**A card with no number**, such as a paper voucher, is saved like any other. Its page shows the front photo where the barcode would be. Photos are never kept on the phone, so carry the paper.

### 3.3 At the register (the flow that matters)

1. Open the app. Home shows every card, with search at the top. Search isn't focused, because the keyboard would cover the cards.
2. Tap the card. Its page is headed by the card, in its own colour, with the **balance**. One white panel holds what the till needs: the **barcode**, the number, and the PIN's row if the card has a PIN.
3. Tap the barcode for **full-screen mode**, white in both themes. It also shows the merchant, the balance, the number, the PIN's row and the page's primary button. Only **Close**, Escape and the phone's Back button close it, so a tap that misses a button can't end it mid-payment.
4. Tap **Log spend**, on the card's page or the full-screen barcode. A sheet rises with a dollar keypad, a **Whole balance** shortcut and an optional note. It says what the amount would leave on the card.
   - It fits a 390×844 phone without scrolling, and a double tap on **Save** logs one spend.
   - On a keyboard, Enter saves too, as long as no button has focus. A key of the pad just clicked with a mouse doesn't count, though it keeps focus: Enter there saves, and never types the key again. Clicking **Whole balance** moves focus to the amount, so Enter then saves what the amount says. Pressed from the keyboard, it keeps focus. Enter never saves an amount that **Save** wouldn't, nor saves twice.
   - Cancelling returns to the barcode if it was opened there, in case the card needs another scan. Saving closes both.
5. A toast says "−$12.40 · $37.60 left", with an **Undo** button for 8 seconds. It appears once the spend is saved on the phone, not merely shown. A newer entry's toast replaces it.
6. If the phone's storage refuses the spend, the sheet still closes and the spend still counts. It is held in memory until it is sent, and lost if Tally closes first. The toast says so, and asks the person to keep Tally open. It never asks for another try: that would log the spend twice. Top-ups, checks and undos behave the same way.

- **Back closes one layer at a time:** the sheet, then the full-screen barcode, and only then the card.
- **Toasts wait while the barcode, a sheet or a `ConfirmModal` is open**, so they never cover it. Their time on screen starts again afterwards, so an **Undo** still gets its 8 seconds.
- **A spend larger than the balance** is allowed. The sheet says so before Save.

This works fully offline (§6), except **Reveal PIN** (§7.3).

### 3.4 Other things you do to a card

- **Top up** adds an amount, and **Check balance** records what the retailer says is on the card (§5).
- **What a check found** is said when a check has a gap (§5), after saving and on its line in the history: "$12.60 less than expected · already counted".
  - The words always say it is counted, because a forgotten spend logged after the check would be taken off twice. They never guess a cause or name who forgot.
  - The line in History changes, or goes, when an earlier entry arrives late or is undone.
- **The balance-check link** opens the retailer's page and copies the card's number. Coming back to Tally within 10 minutes opens **Check balance**.
- **History** lists every entry, newest first. An undone entry is struck through, with who undid it. A card's first check is called its **Starting balance**, even once undone.
- **Undo in History** is a void (§5). It works offline, and any member can undo any entry. Undoing a balance check asks first, since the balance can move a long way.
- **Edit** changes every field from §3.2 except the balance. The PIN is never sent to the phone, so Edit can only replace or remove it.
  - Only fields changed since the page opened are sent, so saving a label can't undo an expiry someone else has just recorded.
  - After a save that got no answer, the server may still have the change. The next save syncs first, and sends a field you have put back, unless someone else has set it since. If that sync fails, the field is sent anyway. A PIN changed that way can't be put back, because the phone never knew the old one.
- **A used-up card**'s primary button is **Check balance** instead of Log spend, which stays beside it.
- **Expiry** — a card is still usable on its expiry day. With no date, its page says "No expiry" only if a person chose that. Otherwise it says "Expiry not recorded".
- **Move** to another wallet you belong to. The people left behind are told (§3.6).
- **Archive** / **Unarchive**. A card that reaches $0, or passes its expiry, is shown in the archive by its status. The server never sets `archived_at` by itself: that field means a person archived the card.
- **Delete** — a soft delete, after a confirmation. The message has an **Undo** button for 8 seconds, which restores the card.
- **Restore** undoes a delete, with no time limit, for the people in §7.2. The card comes back to the same wallet with everything it had, still archived if it was. Its history shows the delete and the restore.
  - **Deleted cards**, at the end of the Archive page, lists the ones you can restore. It needs a connection. Empty, it says "Nothing to restore", because there may be some you can't.
- **A spend that arrives after its card, or its wallet, was deleted** is still stored, so a restored card shows the true balance. The phone says so. §7.2 says whose entries are taken.

### 3.5 Home screen

From the top:

1. **Add card**, beside the page's title, and the **sync line** under it — when this phone last synced, or why it can't. It turns to the error colour only when something is waiting to send and can't, or couldn't be stored on this phone. In the second case it also says "keep Tally open".
2. **Search.**
3. **Expiring soon** — cards expiring within 30 days, soonest first. Hidden when there are none.
4. **Cards** — the rest, sorted by merchant, each with its label and balance. The wallet's name shows only when you're in more than one. No card is listed twice.
5. **Expiry not recorded** — one quiet line with a count, closed on each visit. It opens to list the usable cards with neither a date nor a "No expiry" answer.
6. **Archive** — a link, there even with no cards, because it leads to the deleted ones.

**In no wallet**, because yours was deleted, or you left or were removed, Home keeps only the sync line. Below it, "You're not in a wallet" says what you can do, and **Go to wallets** opens Settings. Add card shows the same instead of its form. It goes by the phone's copy, so never before the first sync. From a sync failing until one works, both say "No wallet on this device yet" instead, because you may have joined one since.

**Totals** across cards are shown only on the archive and activity pages, never as a headline. There is one line per currency. Every card made in the app is AUD: only the server function accepts another.

**Search** — every word typed must match the merchant or the label, ignoring case and accents. A run of three or more digits may match the card number instead. A search also covers archived cards, and finds the line about a card that was deleted or moved away (§3.6).

### 3.6 Activity

`/activity` shows the latest 100 entries across every wallet you're in, day by day, each led by its shop. Older ones are on each card's page. Above them is **Spent in the last 30 days**, per currency.

Among them is a line for each card that has left your sight: "Ann deleted Myer (Birthday)", or "Ann moved Myer (Birthday) to a wallet you're not in".

- It goes to people who are in the card's old wallet now and were in it at the time.
- It never names the new wallet. For a move, the name is the one the card had then, so a later change in the new wallet doesn't show.
- It goes once you can see the card again, or after 90 days. A card has one line, its latest.
- It works offline, from the last sync. A move made before Tally recorded the old wallet has no line.

### 3.7 Sharing

- **Invite** — a wallet owner makes a single-use link that expires after 48 hours, to send however they like. Its page says who made it and which wallet it is for. Joining without an account makes one, with a passkey on that device.
  - Someone signed out who already has an account can sign in on the invite's own page, then join as themselves.
  - If the names don't come within 5 seconds, the page still offers joining, without them.
  - If the reply to joining is lost, joining again works for the person who used the invite, while they're still in the wallet. It changes nothing.
- **A dead link** of any kind says so in the same words, whatever killed it. To anyone signed out it also offers **Sign in**, for someone whose passkey was made but whose reply was lost.
- **Add a device** — in Settings, makes a single-use link for *your own* account, valid for 15 minutes. Opening it on the new device registers a passkey there.
- **Lost every device** — the admin makes a device link for that user, in Settings › People and backups. Their own row has none: that is **Add a device**. An admin who has lost every device gets one from the server itself (§7.6).
- **A device that already has a passkey** for the account can't make another. If someone turns out to be signed in, the page says so. If not, it offers signing in.
- **Remove a member** / **Leave a wallet**. Removing someone also expires every unused invite to that wallet, whoever made it, in the same transaction. The confirmation says so. Leaving doesn't. The last owner can't leave, so isn't offered it: they must delete the wallet or promote someone first.
- **Invites not used yet** are listed for the wallet's owners, who can revoke them. An invite speaks for the owner who made it. Once they leave, are removed, or are made a plain member, it stops working.

### 3.8 Settings

One short page: your name, your wallets, this device's theme, and **Sign out**. The rest is a step in, on pages of its own:

- **A wallet** (`/settings/wallets/$id`) — who is in it, inviting someone, its name, and leaving or deleting it.
- **Devices** (`/settings/devices`) — your passkeys, adding a device, and signing the others out.
- **People and backups** (`/settings/server`) — for the admin only.

- **The version and commit** this device is running are at the foot of the page. They can be behind the server's until it reloads.
- **Sign out** deletes this phone's copy at once, whatever the network does. If the server hasn't confirmed it, the signed-out pages say it will finish when the phone can reach Tally (§7.1). If the phone's storage won't delete the copy, a notice says to clear the site's data.
- **Signing out with changes not yet sent** asks first, saying how many will be lost, other tabs' included. Every Sign out button does this.
- **Your only passkey can't be removed**: that would lock you out. Removing any other also signs out all your other devices.
- **Sign out my other devices** ends every session of yours but this one. A device that still has its passkey can sign in again.
- **The confirmations say what these can't do.** A device keeps the copy it already has, and so does someone removed from a wallet.
- **Deleting a wallet** takes its cards from everyone in it, after a confirmation. The message has an **Undo** button for 8 seconds. Deleting or leaving one goes back to Settings.
- **Deleted wallets**, under your wallets in Settings, lists the ones you can restore (§7.2). With none, offline or signed out, it isn't there.
  - A restored wallet has the same members, roles and cards. Cards deleted before it stay deleted, and its old invites stay dead.
- **Backups**, after People, shows the day the `backup` command last finished (§7.6), and how many photos were missing from that backup. It says that Tally can't tell whether the file was kept, and never that a backup is late. With none recorded, it says which backups don't show.
- **A new link** is shown once, because the server keeps only its hash.

## 4. Data model

SQLite, integer **cents** for money, UUID ids, ISO-8601 UTC text timestamps, `YYYY-MM-DD` text dates. The columns are in `src/db/migrations/`. What they can't say:

- **`user`** and the auth tables belong to Better Auth (§7.1). Tally adds `is_admin`.
- **`invite`** covers all three kinds of link: wallet, device and setup. Only the SHA-256 of a token is stored.
- **`card`** — `no_expiry` is 1 only when a person said so, and never beside a date. No date and 0 means not recorded. Wallets and cards are deleted softly, by `deleted_at`.
- **`card_photo`** — the bytes are an encrypted file at `DATA_DIR/photos/<id>`.
- **`entry`** is append-only: never updated, never deleted. The client makes the `id`. `occurred_at` is the client's clock (§5), except on a new card's first `check`, which the server dates. `received_at` is the server's clock.
- **`audit`** records PIN reveals and refusals, moves, deletions and restores. Only a move fills `from_wallet_id` and `card_name`: the wallet the card left, and its name then. Moves from before migration 004 have neither.

## 5. Balance

Entry kinds:

- `check` — "the card had exactly `amount_cents` at `occurred_at`". The card's starting balance is its first `check`.
- `spend` — `amount_cents` is **positive**, and is subtracted.
- `topup` — `amount_cents` is positive, and is added.
- `void` — cancels the entry named by `ref_entry_id`. `amount_cents` is 0. Undo is a void.

**Balance** = the amount of the latest non-voided `check` by `occurred_at`, plus the sum of non-voided `topup`s, minus the sum of non-voided `spend`s, counting only entries whose `occurred_at` is after that check. Ties on `occurred_at` are broken by `id`. One pure function, `balanceOf(entries)`, in `src/domain/ledger/`, is shared by server and client.

**The gap** is a check's amount minus the balance worked out just before it. Only a non-voided check with an earlier non-voided check has one.

Edge cases, decided:

- **A card with no check left**, because someone undid them all, has a balance of 0 until someone records one.
- **A negative balance** (two phones spent offline) is never clamped. It is shown in danger colour, with words asking for a balance check, so it isn't told by colour alone.
- **A void of a void** is rejected.
- **A void from another member** is allowed, since the people sharing a wallet trust each other. It's recorded under the voider's name.
- **The client clock decides order.** `received_at` is kept only for diagnosing.
- **A new entry comes after everything the phone already shows for that card.** Its `occurred_at` is the phone's clock, or 1 ms after the card's latest known entry if that is later. The phone can only allow for entries it has.
- **A wrong phone clock isn't corrected.** A spend on one phone and a check on another can then land in the wrong order, and the spend [counts twice or not at all](how-it-behaves.md#which-clock-counts). Entries with a future time also push later entries on that card into the future.

## 6. Offline and sync

The server is the source of truth.

- **Local store** — IndexedDB. It holds the latest snapshot, plus an **outbox** of entries the server hasn't accepted yet. Card numbers are in it, because the barcode must work with no signal. **PINs are never stored locally.** Tally asks the browser to keep this copy when space runs short, but it may refuse.
- **Reads** — every page reads the local store through hooks in `src/client/`, never through route loaders.
- **Writes** — logging a spend, top-up or check, and undoing one, work offline. Everything else needs a connection. Offline, those buttons stay on screen, dimmed, with a short reason. One refused as "Not found" starts a sync, since the phone is showing something that has gone.
- **An entry belongs to the person who logged it.** Only its author is shown it while it waits, and it is only ever sent as theirs. Only their own sign-out, or the server's answer, deletes it.
  - **The session is someone else's** — the server refuses the batch (§7.2), the entries stay queued, and the phone changes over to that person.
  - **Someone else signs in without a sign-out** — their cards replace the last person's. The last person's unsent entries wait on the phone, unseen, until that person signs in there again. A notice says whose they are and how many.
  - **Another tab has signed this person out** — logging is refused, and says so. Nothing is logged.
- **An accepted entry stays in view.** One transaction moves it from the outbox into the stored snapshot, before the phone asks for a new one. So it keeps counting if that refresh fails.
- **When the phone's storage fails** — sync carries on from memory, and an entry it couldn't store is sent like any other (§3.3 step 6). If storage won't open at all, the copy lasts until the app closes.
- **Two tabs** share the stored copy. A pull is stored only if that copy hasn't changed since the pull began. Each sync also sends what the same person queued in other tabs, because a closed tab can't.
- **A sync never outlives a sign-out.** None starts in a session the phone has signed out of (§7.1), and one that began before a sign-out, in any tab, stores nothing.
- **Sync** — `POST` the outbox, then pull a **full snapshot** of everything the user can see. Deltas can wait until a snapshot passes ~500 KB.
- **When to sync** — when the app opens or comes back into view, when the phone comes online, right after any write, and every 60 seconds while visible.
- **After a failure** — it retries after 5 seconds, doubling up to 5 minutes. Any trigger but the 60-second one tries at once.
- **Give up after 15 seconds.** A call that hasn't answered by then counts as "Can't reach Tally". Weak signal often means a connection that opens and never answers, so sync also waits at most 5 seconds for the session check. Then it goes ahead as the person whose copy the phone holds.
- **Idempotent upload** — the server accepts an entry id it has already stored as success, even if its author can no longer see the card (§7.2). Each rejected entry comes back with a reason. The phone then drops it, and a toast names the card. An entry for a deleted card or wallet may be accepted (§7.2). For a card you can't see, the reason is always the same (§7.2), so the toast can't say why.
- **Signed out or expired** — the local copy still shows, and the sync line says "Sign in to sync". So does a phone signed out from another device, and its unsent entries wait for their author. Offline it can't know that, so it still logs.
- **Signing out on the phone itself** wipes the copy: the cards, and that person's unsent entries. Every open tab drops its copy too, at the latest when it next syncs or is looked at.
- **Service worker** — keeps the app itself, never API responses or data. Every page load is answered with the stored app at once, so Home appears even when the server never answers. Accepting a new version reloads every tab, but one holding an entry the phone couldn't store waits until it is sent. Built only in production.

## 7. Security

[Intent](intent.md#threat-model) has the threat model.

### 7.1 Login

- **Better Auth** with the `@better-auth/passkey` plugin, at `/api/auth/*`. Passkeys are the only way in: no passwords, no email links, no social logins.
- **The device must check who is holding it**, by face, fingerprint or screen lock. The server refuses a passkey used without that, both when it is made and when it signs in.
- **Invite-only.** Accounts are created only through a valid setup, wallet-invite or device link (§3.1, §3.7). Every other sign-up path Better Auth offers is switched off.
- **Session cookie** — `HttpOnly`, `Secure` in production, `SameSite=Lax`. Expires after 30 days without use.
- **A session this phone has signed out of is never used here again.** The phone keeps a short list of them in localStorage, by the session's row id. The id isn't a secret: it can end that session, and nothing else.
  - **While the phone's own session is on the list**, Tally acts as signed out in every tab: no session, no sync, no cards. A late answer about it changes nothing. A copy still on the phone at launch is deleted.
  - **Ending it on the server is owed** until the server confirms. The phone keeps trying: at launch, when it comes online or Tally comes back into view, and with the same waits as a sync (§6).
  - **Signing in doesn't wait.** The sign-out names its session (`POST /api/auth/end-session`), so however late it arrives, it can't end a newer one.
  - **If localStorage refuses the list**, the page holds it in memory: closing Tally forgets it, and other tabs aren't told. A phone reopened like that with no signal doesn't know its session, so signing out deletes the cards but can't end it.
- **A passkey ceremony never looks at the session.** The link, or the passkey itself, says who it is for. The browser may still hold the cookie of someone whose sign-out hasn't got through.
- **No answer clears the session cookie.** All tabs share one cookie, and the last answer to arrive wins, so a late answer about a dead session must not clear a newer one. The dead cookie stays in the browser, opens nothing, and the next sign-in replaces it. The [roadmap](roadmap.md#done) has the rare case this leaves.
- **Signing out while the server is checking a passkey**, in another tab, signs that new session out too. A passkey used after the sign-out signs in as usual.
- **Ending your other sessions** ends all of the caller's sessions but the current one. Removing a passkey does the same, in one transaction with the removal. Both also expire, in the same transaction, every unused device link the person made or that is for their account. Neither touches wallet invites or anyone else's sessions.
- **Session lists stay closed.** Better Auth's session-list routes answer 404, because they hand raw tokens to the page.
- **Rate limiting** — on every `/api/auth/*` route and every invite-redeeming route, counted per client address.
  - The address is the socket's peer. Only when that peer is a proxy named by `TALLY_TRUSTED_PROXY` (addresses or CIDR ranges) is it the last address in `X-Forwarded-For`. Nobody else's `X-Forwarded-For` is read.
  - A request with no usable header counts as its socket's address, never as a shared "unknown". An IPv6 address counts as its /64 network.
  - Looking at an invite (§8) has its own limit, 10 a minute, so it can't use up the tries for joining.
- **A session alone can't make a new way in.** Making a device link, removing a passkey and ending your other sessions each need a fresh passkey assertion, as Reveal PIN does (§7.3). Otherwise a stolen cookie could add the thief's passkey, remove the owner's, and keep the account.
  - Each challenge is bound to its one purpose and target, and a user holds at most one pending challenge of each kind.
  - Renaming a passkey or yourself needs only the session: a name opens nothing.
  - The one way in without a check is `device-link`, run on the server (§7.6).

### 7.2 Authorisation

- Every server function and API route starts with `requireUser()`, which returns the session's user or throws a 401. The only exceptions are the health check, `/api/auth/*` (which redeems links) and `POST /api/invite` (§8).
- Every read and write of a card, entry or photo goes through one function: `requireMember(userId, walletId, role?)` in `src/server/authz.ts`. Repository methods take the user's wallet ids rather than trusting a card id alone.
- **A deleted card can only be restored or logged to**, by someone who is in its wallet now.
  - **Restoring it, or seeing it listed**, also takes having joined by the time it was deleted. Owners get no exception. Someone removed and invited again counts from the second time.
  - **If nobody left in the wallet was there**, nobody can list or restore the card. It stays on the server, still deleted, with its number, PIN and photos encrypted.
  - **Logging** covers every kind of entry.
  - **If its wallet is deleted too**, the wallet must be restored first.
  - Every other request for the card, and every request from anyone else, gets the 404 of a card that doesn't exist, or `not_found` for an entry. The list never carries a number, PIN, photo or note.
- **A deleted wallet can only be restored, or its cards logged to.**
  - **Restoring it, or seeing it listed**, is for whoever owned it when it was deleted. Nobody can join, leave or change role meanwhile.
  - **Logging** is for anyone who was in it then.
  - Everything else about it is closed, as if it didn't exist.
- **An entry already stored is accepted again from its author**, on the same card, even if they have lost sight of that card. The answer says only what they sent. Anyone else, or a new entry, gets `not_found`.
- **A batch of entries is refused if someone else logged it.** The author always comes from the session. The phone also says who logged the batch (`loggedBy`). A batch naming anyone but the session's user is refused whole with a 409, before anything is read or stored. `loggedBy` can only cause a refusal. It is optional, because an old version of the app can go on running after a deploy.
- **Required tests** — for every server function that takes an id, a user from another wallet gets a refusal, and the refusal reveals nothing about whether the id exists (same 404 for "not yours" as for "no such card").

### 7.3 Revealing a PIN

- **Reveal PIN** asks for a fresh passkey assertion. The server issues a challenge for that card and verifies the assertion against the user's own passkeys. Only then does it return the PIN and write an `audit` row. The card's history shows every reveal: who, when.
- **Rate limit** — 10 reveals per user per 10 minutes. Past that: 429, and the card's history shows the refusal.
- **The client shows the PIN for 30 seconds, then forgets it.** It goes sooner on **Hide**, when the app is hidden, when the full-screen barcode closes, or when the card's page does. A PIN that arrives while the app is hidden is never shown. It is never written to IndexedDB, logs or the URL.
- **One check serves both places.** The card's page and the full-screen barcode share one PIN, so a reveal in either is one history line and one count towards the limit.
- **It needs a connection**, and says so before anyone taps.
- **Card number and barcode don't need a step-up.** [Intent](intent.md#decisions-and-the-alternatives-turned-down) has the reasons.

### 7.4 Encryption at rest

- AES-256-GCM through WebCrypto, with a random 12-byte IV per value, stored as `v1:<iv b64>:<ciphertext b64>`. One module: `src/server/crypto/`.
- **The key** is `TALLY_SECRET_KEY` (32 bytes, base64) in the environment, never in the database. In production the server refuses to start without it, and the error says how to make one. Dev and tests use a fixed dev key, and log a warning when they do. The dev key is public, in the source, so production refuses it.
- Encrypted: card number, PIN, photo bytes. Not encrypted: merchant, label, amounts, dates. Searching needs those, and they're worth little without the number.

### 7.5 HTTP

- **Security headers** on every response: a Content-Security-Policy of `default-src 'self'` with no third-party origins (the inline theme script gets a hash or nonce); `frame-ancestors 'none'`; `Referrer-Policy: no-referrer`; `X-Content-Type-Options: nosniff`; `Permissions-Policy` denying the camera except to self (photos). Nitro serves static files without reaching Start's middleware, so its route rules give them the same headers, minus the nonce.
- **The service worker is never kept by the browser.** `/sw.js` alone is sent with `Cache-Control: no-store`. Otherwise a browser asks only for a newer file than its own, an older version's isn't one, and [going back a version](deploy.md#going-back-a-version) wouldn't reach the phones.
- **HSTS** is sent when `TALLY_PUBLIC_URL` starts with `https://`. `TALLY_PUBLIC_URL` is also the passkey origin and relying-party id.
- **CSRF** — server functions and API routes that change things accept only same-origin requests (check `Origin` against `TALLY_PUBLIC_URL`).
- **No secrets in logs** — card numbers, PINs, tokens and keys never reach a log line, an error message or a diagnostic. A test sends a card through a failing path and checks the captured logs.
- **Errors say little.** A server function's own refusals keep their words, such as "Not found". A failed input check says its first problem only. Anything else answers "Something went wrong. Try again." and is logged by name and stack, never its message.
- **Uploads** — a photo upload's body is counted as it streams in, and refused with 413 past the limit whatever its `Content-Length` says.

### 7.6 Commands on the server

Two commands run in the server's container: `bun .output/cli.mjs device-link` and `backup`. No web address reaches either. Neither creates or migrates a database, and both refuse one that a different version of Tally made. No output or error holds a card number, a PIN, the key or a token's hash.

- **`device-link`** prints a device link (§3.7) for the admin and nobody else, and says whose account it opens and until when.
  - It asks for no passkey, for [these reasons](intent.md#decisions-and-the-alternatives-turned-down). Otherwise the link is like any other.
  - It makes nothing without `TALLY_PUBLIC_URL`, or while nobody has an account.
- **`backup`** writes a tar of `data/tally.db` and `data/photos/` to standard output. Messages go to standard error.
  - The database is a copy of one moment, recent writes included. A batch of entries is in it whole or not at all.
  - The photos are the ones that copy names, still encrypted. If one is missing, the backup is finished without it, says so, and exits with an error.
  - Before it writes anything, it checks the copy is sound, and that the key opens every number, PIN and photo in it. If not, it writes nothing and exits with an error.
  - The key is never in it. The files it unpacks to are readable only by their owner. It refuses to write to a terminal.
  - Once the whole archive has been written, it records the time, and how many photos were missing, in `last-backup.json` beside the database. A backup that fails or is stopped leaves the last record alone.
  - If it can't write the record, the backup is still good. It says so, and its exit code doesn't change.
  - The record isn't in the archive, so restored data has none.
- **Writes wait their turn.** A write waits up to 5 seconds for another process's, instead of failing at once.

## 8. Server API

Server functions are in `src/server/fns/`, and their types are the contract for names, inputs and outputs. These rules aren't in the types:

- **`getSnapshot`** never carries a PIN. Its `departures` are the lines in §3.6.
- **`postEntries`** takes at most 200 entries. `onDeleted` names the accepted entries whose card or wallet is deleted.
- **`acceptInvite`** answers a dead invite with the 404 of a missing id, except to the person who used it (§3.7).
- **`restoreCard`** and **`restoreWallet`** succeed for one that is already back, and change nothing more.
- **`CardView`** carries the decrypted number, for members only, because the barcode is drawn from it. It says whether there is a PIN (`hasPin`), never what it is. It has no balance: the client works that out.
- **`listInvites`** is for the wallet's owners, and never returns a token. **`listPeople`** is for the admin; anyone else gets the same 404 as a missing id.
- **`getLastBackup`** refuses the same people in the same way. It answers null when no backup is recorded, and fails when the record can't be read. The snapshot doesn't carry it, so no phone keeps it.
- **`createCard`** and **`updateCard`** refuse a date together with `noExpiry: true`. In a patch, setting either clears the other. An app from before `noExpiry` still works: a card it saves without a date is stored as not recorded.

API routes carry what server functions can't: `POST /api/cards/:id/photos` (multipart), `GET /api/photos/:id` (decrypted, `Cache-Control: private, no-store`), `DELETE /api/photos/:id`, `GET /api/health`, `POST /api/invite`.

**`POST /api/invite`** tells the invite page whose link it holds, before anyone joins. The token comes in the `x-tally-redeem` header.

- A live wallet invite gets `inviterName` and `walletName`, and nothing else. Every other token gets one identical 404, whatever is wrong with it.
- Looking doesn't use the link up. The answer isn't cached or logged.
- The names are never in the page's HTML or title, because chat apps fetch a link to preview it.

## 9. Client data API (`src/client/`)

`data.ts` and `auth.ts` document the hooks and calls the pages use. One is easy to misuse. `logEntry` returning `saved: false` means the phone couldn't store the entry, but it still counts (§3.3 step 6), so never log it again.

## 10. Pages

`src/routes/routes.ts` lists the pages. The full-screen barcode and the spend sheet are overlays on a card's page, not routes.

Only `/setup`, `/invite/$token`, `/link/$token` and `/signin` can be opened signed out. A signed-out visitor with no local copy is sent to `/signin` from any other page. One with a local copy sees it read-only, except while a sign-out is owed (§7.1).

**UI rules.** Check what `@sixthshift/design-system` exports before building anything. 44px minimum tap targets. `warning` means expiring within 30 days, and `danger` means expired or negative.

**What it looks like.** A wallet of cards, in the brand's plum and its cool greys.

- **A card looks like a card** wherever it appears, in a tone its shop always has (`src/components/card/tone.ts`, `src/styles/cards.css`). It keeps that tone in dark mode. One that is used up, expired or archived has lost its colour.
- **The barcode, number and PIN sit on white** in both themes, for the scanner.
- **One solid plum button to a page**: the thing you most likely came to do. What you do second is tinted.
- **On a phone, the tabs are only on Cards, Activity and Settings.** A page a step in has **Back**, and gives their room to its own work.

**Every size of screen gets a layout made for it**, from the same components.

| | Phone | Wide window, from 64rem |
|---|---|---|
| Getting around | Tabs under the thumb, on the three main pages | A sidebar, on every page |
| Home and Archive | Cards stacked, as in a wallet | Cards laid out in two or three columns (two from 48rem) |
| A card's page | One column, with its main button pinned under the thumb | Paying on the left, history and the rest on the right |
| Add and Edit card | The card above its form | The card beside its form, staying in view |
| Activity, Settings | One column | Two |
| Sheets and questions | Rise from the bottom | In the middle |
| Signed-out pages | The cards above the step | Side by side |

The register is still a phone's job, so nothing about paying may get slower there for the sake of a larger screen.

**Reading and moving around.**

- Each page's title is its heading, then "Tally": "Coles · Tally". Titles stay in the browser's history, so they never hold a card's number, a PIN, or a name from an invite (§8).
- After a move between pages, focus goes to the heading, without scrolling. A panel or a question gives focus back to what opened it.
- Small text has at least 4.5:1 contrast in both themes.
- With text at up to 200% on a 390px-wide phone, no words on Home, a card's page, Add card, Edit card or Settings, or in the sheets and questions they open, are cut off, run off the side or overlap. What doesn't fit wraps, and choices in a row become a column.
  - A balance, and the amount being typed, stay whole on one line. They shrink only if they would run past it.
  - On Home the balance goes under the name, and no card covers another's words.
  - The exceptions: a field scrolls what is typed in it, and the top bar keeps two lines of a shop's name. A longer name is given whole below.

## 11. Out of scope for v1

Push notifications and expiry alerts. End-to-end encryption. Automatic balance lookup or scraping. Buying or selling cards. Reading card numbers from photos. Multiple currencies in one total. Native app wrappers.

## 12. Definition of done

- [The gate](development.md#the-gate) passes.
- Tests cover every rule in §5, the refusals (§7.2), encryption and tamper detection, idempotent `postEntries`, the reveal limit, the secret-free logs, and links expiring and working once.
- Browser tests at a phone's size cover setting up, adding a card, spending online and offline, joining by invite, and revealing a PIN. Others cover the wide layout (§10).

## 13. Where the code differs today

Read in December 2026. Both are security rules, so [the owner decides](roadmap.md#needs-the-owners-decision) which side to fix.

| Section | This file says | The code does |
|---|---|---|
| §7.1 | Every invite-redeeming route is limited per client address | Joining a wallet while signed in is limited per person: 10 a minute |
| §7.4 | Not encrypted: merchant, label, amounts, dates, because searching needs them | Also not encrypted: card and entry notes, the balance-check link, the number's last four characters, and people's and wallets' names. Search runs on the phone, so the server needs none of them in the clear |
