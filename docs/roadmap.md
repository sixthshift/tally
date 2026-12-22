# Roadmap

**An agent wrote this in December 2026.** Nothing here is the owner's decision until it reaches [Intent](intent.md) or the [Spec](spec.md).

## While you were away

**Tally is safer to rely on, but no better proven.** Twenty-three rounds of agents' work since your October version:

- **A household can now** restore a deleted card or wallet, see who moved a card and how far out a balance was, and list cards with no expiry recorded.
- **Whoever runs it can now** make a checked backup with one command, get back in as a locked-out admin, and go back a version.
- **The worst faults fixed:** someone else signing in deleted unsent spends, an offline sign-out didn't last, and the documented Caddy setup couldn't start.
- **What grew:** the code by a quarter; the tests and documentation doubled.
- **Still unproven:** everything that needs a real phone, till, scanner or domain.

**Your first hour back, in order:**

1. **Show a till a screenshot of a barcode.** [How](#a-first-try-with-no-server).
2. **Answer the ten questions.**
3. **Push.** The work is committed, but only here, so this folder is the only lasting copy. To work here or in the devcontainer, [update Bun](development.md#prerequisites) first. Pushing `main` to GitHub also builds an image, private until you make it public.
4. **If you already run Tally, [back it up](deploy.md#backups).**
5. **Then [update it](deploy.md#updating).**

## Needs the owner's decision

"As recommended, except 4" is a complete answer.

| # | Question | Recommended | What each answer changes |
|---|---|---|---|
| 1 | Will you try one real card, on a real phone, at a real till? | Yes, before anything else here | **Yes:** it settles the "Wait" items in the [backlog](#backlog). **No:** they stay guesses. |
| 2 | Do you accept the thirteen rows marked "Made by an agent" in [Intent](intent.md#decisions-and-the-alternatives-turned-down)? | Yes to all | **Yes:** the "awaiting review" heading goes. **No to one:** that piece is undone. Seven touch security most: the admin's sign-in link made on the server, the dead cookie after sign-out, restoring a deleted card or wallet, names on an invite, rejoining with a used one, and cancelling invites when someone is removed. A second agent has reviewed all of them |
| 3 | May the phone keep PINs, if only its passkey can unlock them? | Decide after 1 | **Yes:** a PIN works with no signal, and a stolen phone holds one more secret. **No:** a card whose till asks for a PIN needs signal |
| 4 | Should making a wallet invite ask for your passkey? | Yes | **Yes:** a thief holding an owner's unlocked phone can't invite themselves; each invite takes one step more. **No:** they can |
| 5 | Should a phone whose session was ended on purpose delete its cards when it next connects? | Yes | **Yes:** a lost phone that comes online is cleared, keeping unsent spends, as are your own other phones when you use **Sign out my other devices**. **No:** it goes on [showing its cards](troubleshooting.md#a-phone-is-lost-or-stolen) |
| 6 | Does anyone hold a card that isn't in Australian dollars? | Probably not, so remove the support | **No:** currency handling goes; only its database column stays. **Yes:** nothing changes |
| 7 | Should someone be able to erase a deleted card for good? | Yes, a wallet owner | **Yes:** its number, PIN and photos leave the server, though not old backups, and it can't be restored. **No:** they stay, encrypted, while the server lasts |
| 8 | Encrypt notes on cards and spends? People put PINs in them | Yes | **Yes:** a leaked backup doesn't show them. **No:** [spec §7.4](spec.md#74-encryption-at-rest) changes to say they aren't encrypted |
| 9 | Limit joining a wallet by network address, as [spec §7.1](spec.md#71-login) says, instead of by person? | Yes | **Yes:** a small code change. **No:** the spec changes to match the code |
| 10 | Change Intent's argument? | Yes | **Yes:** it names expiry beside loss, says Tally suits people with several part-used cards, says owning the data is the reason to choose it, and argues for two things it only assumes: any member can move or delete a card, and there is one admin. **No:** it stays |

**At the till, note** whether the barcode scans from the card's page or only full screen, how long logging took, whether the till asked for a PIN, and whether the receipt shows what is left. If it does, typing that in would beat logging the spend: it also corrects anything forgotten.

### A first try with no server

The scan and the PIN could sink the idea. On a computer, in this folder:

```bash
bun install
folder=$(mktemp -d) && echo "$folder"
DATA_DIR=$folder TALLY_PUBLIC_URL=http://localhost:9977 TALLY_DEV_LOGIN=1 bun --bun vite dev
```

1. Open http://localhost:9977, which other machines can't reach. Click **Skip passkey (dev)**.
2. Add one real card, without its PIN. Choose the barcode type whose bars match the card's.
3. Make the window taller than wide, but not its narrowest: on a low-resolution screen, that blurred the barcode past reading.
4. Click the barcode, take a screenshot, and send it to your phone.
5. Show it at a till, with the real card as a fallback.
6. Stop Tally with Ctrl+C. Delete every copy of the screenshot, which shows the number, and the folder printed before Tally started: the development key is public.

With an agent's made-up number, software read the screenshot. That doesn't prove a till will.

## Next

**Build no feature until someone has tried Tally with a real card** ([why](#where-to-stop)). Until then, fix only reachable faults, like these, and do what the owner's answers say.

### Say truly whether a spend was saved

Size S. Both reproduced.

1. **A saved spend is reported lost.** The server stores it, but the reply is lost. Before the phone retries, its author loses sight of the card: they leave, are removed, or it moves. The phone then says it "couldn't be saved" and to tell whoever has the card. If they log it, it counts twice.
   - **Repair:** in `entries.ts`, accept an author's own stored entry before asking who can see its card. [§6](spec.md#6-offline-and-sync) promises this; [§7.2](spec.md#72-authorisation) needs the exception.
2. **A spend waits while the phone says "Synced".** It was logged offline in one of two open tabs, then that tab closed. The other never sends it, so the balance stays too high until Tally is reopened.
   - **Repair:** in `claimUser` (`localStore.ts`), also take up this person's stored entries the tab lacks.

**Tests:** one each, in `entries.test.ts` and `ownership.test.ts`. The simulation stays out: short runs missed both.

## The critique

**The idea still holds, for a narrow group.** It suits a household with several part-used cards and a server already running. A family app, [CardWarden](https://www.ozbargain.com.au/node/968601), claims most of the same features with no server, so Tally's edge is that the data is yours. A shared photo album finds the card too. There, Tally adds only the balance, which needs everyone to log.

**What weakens [the two promises](intent.md#the-proposition):**

1. **Nothing has been tried in a shop.** The ten seconds, the scan and the PIN are assumptions. In search extracts, the [Coles Group card's terms](https://www.giftcards.com.au/GiftCardTermsofUse) have the till asking for a PIN, and [shoppers say the same of Woolworths cards](https://ozbargain.com.au/node/264827), so "a PIN mostly matters online" looks wrong.
2. **A doubtful balance looks as sure as a good one.** Only a check shows a forgotten spend.
3. **A lapsed card is worth nothing, whatever its balance says.** In a [survey of 1,010 Australians](https://www.finder.com.au/news/unused-gift-cards-2025), 18% said a card expired unused and 5% said they lost one.
4. **A card never added gets nothing.** Adding one means typing its number, with a connection.
5. **"It's on your phone" depends on other people.** One owner's tap can take every card from someone, and nothing says who or why.
6. **The balance depends on the second person, and joining is their weakest moment.** If they give up, their spends go unlogged. If they get two accounts, nothing can merge them.
7. **"The data is yours" means losing it is yours too.** One person makes the backups, and nobody sees whether the file was kept. If the server dies without one, PINs and photos are gone.

### Where to stop

**A simulated year isn't a trial.** An agent checked 138 made-up years, of four people on eight phones, against a separate model of the spec. It found [two faults](#next), and three old ones put back. With the two repaired, balances, history and sharing matched, and no loss went untold. Real browsers, pages and photos weren't covered.

Beyond those repairs, only a trial makes either promise more believable. Speed isn't the doubt. With 200 cards and 5,000 entries, in Chromium slowed 15 times, a spend took 2.3 seconds.

## Backlog

In order. S is part of a session, M about one. "Wait" means a guess until a real till is tried.

| # | Item | Size | When | Problem, and what to do |
|---|---|---|---|---|
| 1 | An expiry reminder that works while Tally is closed | M | Wait | Expiring soon helps only someone who opens the app. A calendar file per card may work, but only a real iPhone can show it |
| 2 | Add a card by camera | M | Wait | Typing 19 digits is the slowest step. Wasted if drawn barcodes don't scan at a till |
| 3 | Stop one bad entry holding up the rest | S | Wait | If the server can't store one entry, the phone resends the whole batch for ever. If ever seen, send them singly |
| 4 | Correct a phone's clock | S | Wait | Allowing for the error does harm if the clock has since been put right. Build it if a wrong balance is traced to a clock. Across 49 simulated years with wrong clocks, 2 of 616 cards showed a wrong balance. |
| 5 | Simplify failed storage | M | Wait | If reopening works, remove the handling for storage failing just as the person changes (`stranded` and `condemned` in `localStore.ts`). An entry could then be lost if both coincide |

### Structure

Only when already working in the file:

- `src/routes/settings/components/Wallets.tsx` (382 lines) holds five components: move out **Invites**.
- `docker/Dockerfile` and `.devcontainer/CLAUDE_CODE_USAGE.md` say Bun 1.3 can't run the server. 1.3.9 can't; 1.3.14 can.
- Ten test files repeat one fake server connection.
- `src/client/store/localStore.ts` (450 lines) does one job.

## Done

- **A safe first push** ([Bun's version](development.md#prerequisites)).
  - The GitHub workflow has never run. Its steps passed in a Linux container on Arm; GitHub uses Intel.
  - Bun is held at 1.4.5. 1.5.0 has more security fixes, but breaking changes, and is untried.
  - A passkey from an app that skips the face, fingerprint or screen-lock check now gets only "Authentication failed". A [device link](troubleshooting.md#someone-has-lost-every-device) replaces it.
  - Git ignores backups by name, so one not named `tally-data-…` could be committed.
- **A first run that works** ([quick start](../README.md#quick-start), [an older Caddy file](deploy.md#an-older-caddy-file)). Followed on one machine, with a made-up card and Caddy's own certificate, never with a real domain and Let's Encrypt.
- **Large text, Enter in the amount, and pages a screen reader can tell apart** ([§3.3](spec.md#33-at-the-register-the-flow-that-matters), [§10](spec.md#10-pages)).
  - Tried only at 150% and 200% text in Chromium, not with a real screen reader or a phone's own large-text setting.
  - With large text, fewer cards fit on Home. The add button can cover part of a name until you scroll, never a balance.
  - With ordinary text, Home still shortens a long name; the card's page doesn't.
  - Returning to a list focuses the top, not the card just left.
- **Updating and going back with an image you built** ([how](deploy.md#an-image-you-built-yourself)). Tried on one machine, with one made-up card.
- **Going back a version reaches the phones** ([how](deploy.md#going-back-a-version), [§7.5](spec.md#75-http)). Tried in Chromium, not on an iPhone.
- **The admin sees when the last backup finished** ([§3.8](spec.md#38-settings), [§7.6](spec.md#76-commands-on-the-server)). Nothing reminds an admin who doesn't open Settings.
- **Links let in only who they should, once each** ([§3.7](spec.md#37-sharing)).
  - An owner with an invite on screen when someone is removed isn't told it died.
  - Leaving, or being made a plain member, only pauses that person's invites: those work again if they are an owner again within the 48 hours.
- **Joining, and being refused, say what is true** ([§3.5](spec.md#35-home-screen), [§3.7](spec.md#37-sharing), [§6](spec.md#6-offline-and-sync)).
  - If **Create passkey** fails before the server hears, the phone keeps a passkey that opens nothing. Retrying makes a second, and sign-in may offer both.
  - If the server stops between saving the account and its passkey, the account has none and the link is used. A device link repairs it.
  - After joining, a hung sync keeps the button busy for 15 seconds.
- **Help for someone with no wallet** ([§3.2](spec.md#32-adding-a-card), [§3.5](spec.md#35-home-screen), [§3.8](spec.md#38-settings)). Nobody is told whether their wallet was deleted or they were removed.
- **An owner can bring back a deleted wallet** ([§3.8](spec.md#38-settings), [§7.2](spec.md#72-authorisation)). The server doesn't record who deleted or restored it.
- **An invite that says whose it is** ([§3.7](spec.md#37-sharing), [§8](spec.md#8-server-api)). People typed its names, so they can mislead.
- **Undo a delete, explain a move** ([§3.4](spec.md#34-other-things-you-do-to-a-card), [§3.6](spec.md#36-activity), [§7.2](spec.md#72-authorisation)).
  - The server's clock judges who was there. If it is set back, a newcomer could seem to predate a delete.
  - Its database change and [steps back](deploy.md#going-back-a-version) have met only made-up data.
- **Two commands on the server** ([§7.6](spec.md#76-commands-on-the-server)).
  - Nobody has restored onto another machine.
  - A backup killed outright leaves its copy in the container's `/tmp` until that is replaced, with names, balances, notes and sign-in records unencrypted.
- **Say what a check found** ([§3.4](spec.md#34-other-things-you-do-to-a-card), [§5](spec.md#5-balance)). "Already counted" can be untrue when a phone's clock is wrong.
- **An edit made after a lost reply** ([§3.4](spec.md#34-other-things-you-do-to-a-card)) can still overwrite someone else's change, if the sync before it fails or they save just then.
- **A logged spend stays logged, with its author** ([§6](spec.md#6-offline-and-sync)). In a tab that hasn't noticed a change of person, a card is added as whoever is signed in. If someone never signs in again where their unsent entries wait, only the first notice says so.
- **Signing out means signed out** ([§7.1](spec.md#71-login)). Two rare gaps need two tabs and a badly timed delay. Both keep unsent spends:
  - A late session check that renews the cookie can undo a new sign-in. The lost session lasts until it expires, or they use **Sign out my other devices**. Simplest repair: a cookie that outlives the session.
  - The guard against a sign-in finishing after a sign-out can sign out the wrong person (`authFetch.ts`). Repair: end only that tab's session.

## Keeping the handbook short

- **Each fact has one home**; other pages link to it.
- **Cut a sentence only if** it is wrong, said elsewhere, or about something finished, never to make room.
- **This page stays under 2,700 words.** Delete a brief once built.

## Turned down

Besides [Intent's](intent.md):

- **Working out a missing expiry from the law.** Most must last three years, but [some are exempt](https://www.nsw.gov.au/legal-and-justice/consumer-rights-and-protection/payments-loans-and-debts/gift-cards-and-vouchers), and that is a minimum, not the card's date.
- **Asking permission before a member spends, moves or deletes.** They trust each other, and can undo.
- **Letting the server's clock decide order, or pull future times back to now.** A spend logged offline, arriving after a check that counted it, would count twice.
- **Asking "Did you spend?" whenever a barcode was shown.** People open barcodes just to look, and ignore an often-wrong prompt.
- **Warning colours or reminders for a balance nobody has checked.** Most cards would carry one, so nobody would notice.
- **A "last checked" line on the card's page.** The history shows it.
- **Cutting browser tests to save time.** No user would notice. Look again past 5 minutes.
- **Budgets, charts and spending insights.** The job is finding a card and believing its balance.
- **A hosted version.** It's a different project.
