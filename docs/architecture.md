# Architecture

The rules are in the [spec](spec.md), and [Development](development.md) says how to run things.

## The shape

One server process, one SQLite database and one folder of encrypted photos. Each phone runs the whole app and keeps its own copy.

```text
 phone                                              server
 page -> hooks -> local store (IndexedDB)           server functions -> repositories -> SQLite
                    |       ^                          ^        |
                    v       |                          |        v
                  sync engine  -- post entries ------->|   decrypt card numbers
                               <------ full snapshot ----------'
```

Two choices explain most of the code:

- **Pages never wait for the network to show or log something.**
- **The server decides, the phone predicts.** The phone applies a spend at once, using the same rules. If the server disagrees, the phone drops the spend and says so.

## One spend, from tap to everyone

1. **Save on the sheet** (`src/routes/cards/card/components/useEntrySheet.ts`) calls `logEntry`.
2. **The phone checks and dates it** (`src/client/localClient.ts`), with the shared `validateEntry`.
3. **The phone stores it** in the outbox (`src/client/store/localStore.ts`). Only then does the toast appear.
4. **The sync engine sends it** (`src/client/sync/engine.ts`).
5. **The server checks it again** (`src/server/fns/entries.ts`): who is asking, who logged it, whether they can see the card, and `validateEntry` against what is stored.
6. **The phone settles it** (`settlePending`), moving it from the outbox into the stored snapshot. Then it asks for a full snapshot.

If the connection drops after step 5, the phone sends the spend again. It made the entry's id, so the server doesn't store it twice.

## Where a responsibility lives

| Responsibility | Home | Covered by |
|---|---|---|
| What a balance is, and which entries are valid | `src/domain/ledger/` (shared, pure) | `test/domain/ledger.test.ts` |
| Who may see or change something | `src/server/authz.ts`, `src/server/cards/access.ts` | `test/server/cards/refusals.test.ts`, `wallets.test.ts`, `invites.test.ts` |
| Deleted cards and wallets, and who is told where a card went | `src/server/cards/access.ts`; `departuresFor` in `src/db/models/audit/repo.ts` | `test/server/cards/deleted.test.ts`, `test/server/deletedWallets.test.ts`, `test/client/deletedCards.test.ts`, `e2e/restore.spec.ts` |
| Accounts, sessions and links | `src/server/auth/`, behind an allowlist in `src/routes/api/auth.ts` | `test/auth/` |
| What an invite says before anyone joins | `src/routes/api/invite.ts` | `test/server/inviteLook.test.ts` |
| Setting up, joining and signing in on the phone | `src/client/authFlows.ts`, `src/components/auth/` | `test/routes/authPages.dom.test.tsx`, `e2e/journeys.spec.ts` |
| Signing out, late answers and the shared cookie | `src/client/auth.ts`, `signedOut.ts`, `authFetch.ts`; `src/routes/api/auth.ts` | `test/client/signOut.dom.test.tsx`, `test/auth/route.test.ts`, `e2e/signout.spec.ts` |
| A fresh passkey check, and ending your other sessions | `src/server/auth/stepUp.ts`, `passkeyCheck.ts`; `src/db/models/auth/repo.ts` | `test/server/reveal.test.ts`, `account.test.ts` |
| Settings on the phone: wallets, invites, passkeys, device links | `src/client/settings.ts`, `src/routes/settings/` | `test/routes/walletPanel.dom.test.tsx`, `deletedWallets.dom.test.tsx`, `gone.dom.test.tsx` |
| The words for a failure | `src/client/problem.ts` | `test/routes/gone.dom.test.tsx` |
| Paying from the full-screen barcode | `src/routes/cards/card/page.tsx`, `src/components/barcode/FullScreenBarcode.tsx` | `test/routes/payFromBarcode.dom.test.tsx`, `e2e/register.spec.ts` |
| Page titles, and focus after a move between pages | `src/components/shell/usePageHeading.ts` | `test/components/pageHeading.dom.test.tsx`, `e2e/reading.spec.ts` |
| Contrast: grey text, and the words on a card | `src/styles/theme.css`, `src/styles/cards.css` | `test/styles/contrast.test.ts` |
| Phone and wide layouts | `src/components/shell/AppShell.tsx`, `useWide.ts`, and `lg:` classes on each page | `e2e/wide.spec.ts`, `e2e/reading.spec.ts` |
| How a card looks | `src/components/card/CardRow.tsx`, `tone.ts`; `src/styles/cards.css` | `test/components/card.test.tsx` |
| Encryption and the key | `src/server/crypto/`, `src/server/core/config.ts` | `test/server/crypto/`, `test/server/cards/secrets.test.ts` |
| The commands run on the server | `src/cli/` | `test/cli/`, `e2e/server-commands.spec.ts` |
| When the last backup finished | `src/server/lastBackup.ts` | `test/cli/backup.test.ts`, `test/server/backups.test.ts`, `test/routes/backups.dom.test.tsx` |
| What the phone keeps, and whose an entry is | `src/client/store/` | `test/client/sync.test.ts`, `ownership.test.ts`, `e2e/shared-phone.spec.ts` |
| When and how sync runs | `src/client/sync/engine.ts` | `test/client/sync.test.ts`, `e2e/offline.spec.ts`, `e2e/liefi.spec.ts` |
| The version, and what a release says | `scripts/version.ts`, `.github/workflows/docker.yml`; shown from `src/lib/version.ts` | `test/scripts/version.test.ts`, `test/docker/workflow.test.ts` |
| Installing: Tally and Caddy | `docker/docker-compose.yml` | `test/docker/compose.test.ts` |
| Opening the app with no signal | `src/sw/worker.ts` | `test/sw/worker.test.ts`, `e2e/offline.spec.ts` |

## Changes that are easy to get wrong

- **Adding a field to a card.** Follow one that is there: `grep -rlE 'noExpiry|no_expiry' src test docs` finds each place `noExpiry` goes, from its migration to the form and its tests. The easy one to miss is `src/client/store/sanitise.ts`. The phone keeps only the fields copied there, so that a PIN sent by mistake is dropped, and your field would be dropped too. Decide whether it needs encrypting, since notes and labels aren't. Add how to undo its migration to [Going back a version](deploy.md#going-back-a-version).
- **Adding a server function that takes an id.** Start with `requireUser()`, find the card through `requireCard`, and add the function to the refusal tests. `requireCard` should go on skipping deleted cards. Use `cardState` to log to one and `restorableState` to restore one. Neither can leak a number.
- **Changing a ledger rule.** A phone can go on running an old version after a deploy. The server must cope with entries an old phone thinks are valid, because a refused entry is lost.
- **Writing the stored snapshot.** Give the meta record a new `revision` in the same transaction. A pull is stored only if the revision is the one it started from.
- **Touching the outbox.** Pick entries by their author (`createdBy`), never by whose cards the phone is showing. A queued entry exists nowhere else.
- **Opening a panel over the page.** Use `useModalLayer` (`src/components/ui/`). It makes the page behind inert, holds toasts back, and lets Back close the panel.
- **Adding a page.** Draw it in `AppShell` or `AuthPage`, which title it and move focus to its heading. If it needs focus somewhere else, take it in an effect as it opens.
- **Starting a sign-in.** Give any new Better Auth client `authFetch` (`src/client/authFetch.ts`), or the phone won't learn the new session's id.
- **Reading the session.** Use `useSession` from `src/client/auth.ts`, not Better Auth's own. Only ours knows which sessions this phone has signed out of. A page that can be opened signed out uses `usePageSession`, or a later check empties its form.
- **Reloading the page from code.** Go through `whenNothingToLose` (`src/client/data.ts`). An entry the phone couldn't store lives only in the open tab.
- **Telling server refusals apart on the phone.** Start sends a server function's error with status 200 and only its message, so `classifyTransportError` has to match the words. To show a failure, use `problemText` (`src/client/problem.ts`). The server never says what a "Not found" is about, so pass the words for what the person was doing: `CARD_GONE` if only the card can have gone, your own if it could be something else.
- **Reading before writing in a transaction.** Start it with `.immediate()`. The commands in `src/cli/` write from another process, and SQLite fails a transaction that has already read instead of waiting for them.
- **Running a second server process.** Pending passkey checks are held in memory, so a check started on one would fail on the other.

## What the tests don't show

The browser tests use Chromium with a simulated passkey, nearly all at a phone's size. `e2e/wide.spec.ts` checks where things sit in a wide window, and logs one spend there. They don't cover Safari, an installed home-screen app, a real passkey prompt, a screen reader or a real scanner. No test measures the ten-second goal.
