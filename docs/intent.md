# Tally — intent

This page is the argument for Tally, and the place to disagree with it. The [spec](spec.md) says what the app does.

## Why

Gift cards get lost: in a drawer, in an email, in someone else's wallet. Their balances are never known at the register. Tally keeps every card a household shares on everyone's phone, with the balance kept honest by logging each spend.

## Who it's for

A household, or a few people who trust each other and already share gift cards. The design leans on that trust: anyone in a wallet can see every card in it, log or undo any entry, and edit, move or delete any card.

- **The person at the register** has a phone in one hand, a queue behind them and maybe no signal. They need the right card and a fast way to record what they spent. In return they log every spend.
- **The person who runs it** needs an always-on machine, a domain, open ports, a secret key kept safe apart from the data, and the will to back it up. Every group needs one of these people.

It isn't for a business tracking card stock, for people who don't trust each other with the balance, or for anyone who wants balances to update by themselves.

## The proposition

> Keep every shared gift card on everyone's phone, with a balance you can believe, in exchange for logging each spend. Logging one takes under ten seconds, with no signal.

That is two promises. The first is **finding the card**: it's on your phone, not in a drawer. That holds as soon as a card is added.

The second is **believing the balance**. That holds only while every member keeps logging. If someone forgets, the balance is wrong and looks no different, until a check against the retailer or a declined payment shows it. So speed is [the measure of success](spec.md#1-what-success-looks-like).

## What it refuses to do

- **Look up balances by itself.** Retailers don't offer public balance APIs. Their balance pages sit behind CAPTCHAs and terms that forbid scraping. Tally links to the page instead.
- **Be a native app.** It's a home-screen web app. That rules out reading the Wi-Fi network name and silent background sync, and neither is needed.
- **Send push notifications, for now.** Deferred, not rejected. Expiry reminders are the likely first use.

The [spec](spec.md#11-out-of-scope-for-v1) lists the rest.

## What has to be true

These assumptions were read out of the design, not written down by the owner. None has been tested with real use. [The critique](roadmap.md#the-critique) says which look weakest.

| Tally assumes | If that's wrong | What we know today |
|---|---|---|
| People will log every spend if it takes under ten seconds | The balances drift, and Tally is only a card locker | Tests show a spend logs offline. No one has timed a person |
| A shop's scanner accepts a barcode drawn on a phone from the card's number | The person needs the plastic card, so the phone copy doesn't pay | No scan at a real register is recorded |
| A PIN mostly matters online | With no signal, a card whose till asks for a PIN can't be used | It's the stated reason for not keeping PINs on the phone. No list of retailers backs it |
| A group shares enough cards, often enough, to justify the set-up | A shared note or photo album does the job with no server | Nobody has said how many cards or people prompted this, or compared Tally with a note, a spreadsheet or the phone's own wallet app |
| Someone in the group will run a server for years | Losing the server, the key or the domain costs everyone | How long people keep it up isn't known |
| Members trust each other fully | One member can delete a shared card, or move it to a private wallet. The others can restore a deleted card, but can't take back a moved one | Deliberate for undoing entries ([spec §5](spec.md#5-balance)). For moving and deleting, it isn't argued anywhere |
| Expiry shown on Home is enough to stop cards lapsing | Money is lost on cards nobody opened the app to see | Reminders are deferred |

## Decisions, and the alternatives turned down

A **passkey** signs you in with your phone's face, fingerprint or screen lock. A **step-up** is asking for it again when you're already signed in.

| Decision | Turned down | Why |
|---|---|---|
| Public HTTPS URL with passkey login | Tailscale or another VPN | The people it's shared with can't be relied on to install a VPN |
| Passkeys only, through Better Auth | Passwords; a hand-written login | Nothing to phish or reuse; hand-written login code is where subtle bugs live |
| Invite-only accounts | Open sign-up | It's a few people sharing a wallet |
| No client certificates (mTLS) | Whitelisting phones by certificate | Installing certificates is too much hassle for the people it's shared with, and home-screen web apps on iPhone handle them unreliably |
| Sync from anywhere | Sync only on the home network | That idea only made sense without a public URL. It also left balances stale while away from home |
| The balance is worked out from a log of entries | Storing and overwriting a balance | Offline spends from two phones merge without conflicts, and there's a history |
| Offline copy on the phone, holding numbers but not PINs | Online-only; or caching PINs too | Shops have bad signal, and the barcode is what pays. A PIN mostly matters online, where a step-up is acceptable |
| No step-up to see a number or barcode | Step-up for both | At the register it must be instant and offline. The session is already a passkey login |
| Server-side encryption of numbers, PINs and photos | End-to-end encryption | E2E makes sharing a wallet hard, and a lost key means lost cards. Server-side encryption protects a leaked database or backup, but not a fully compromised running server. That's an accepted risk |
| Login handled inside the app | A login gate in front, like Cloudflare Access | Cloudflare decrypts traffic at its own servers, so it could read card details |

**Made by an agent in December 2026, awaiting the owner's review:**

| Decision | Turned down | Why |
|---|---|---|
| The server refuses a batch of entries that someone else logged ([spec §7.2](spec.md#72-authorisation)) | Trusting the phone to notice that its session changed | The session can change between the phone's check and its request. Only the server sees both |
| Unsent entries stay on the phone for their author when someone else signs in | Deleting them, as before | Deleting made the shared balance wrong without a word. The cost is that they stay on that phone until their author returns or signs out |
| A phone lists the sessions it has signed out of, never uses them again, and names each one when it tells the server ([spec §7.1](spec.md#71-login)) | Forgetting an unconfirmed sign-out, as before; making every sign-in wait for it, as at first | Forgetting it left the session alive, and the cards came back. Waiting worked, but took three guards against late answers and could end the wrong person's session. The cost is that the phone keeps session ids, which can only end a session |
| Removing a passkey ends all the person's other sessions | Ending only the sessions that passkey started; leaving them alone, as before | The server doesn't record which passkey started a session, so it can't pick out the lost phone's, which would go on syncing. The cost is signing in again on every other device |
| Ending your other sessions, or removing a passkey, also cancels your unused device links ([spec §7.1](spec.md#71-login)) | Letting each run out its 15 minutes, as before | A link made on a lost phone could add a passkey and sign in after its session had ended. The cost is making a new link if you had one ready, or an admin had just made one for someone. Wallet invites are left alone, because they don't open your account |
| Signing out ends the session on the server but leaves the dead cookie in the browser ([spec §7.1](spec.md#71-login)) | Clearing the cookie, as before; clearing it, with tabs taking turns so that a late answer can't clear a newer one | Tabs share one cookie, so a slow answer in one could end a new sign-in in another. Taking turns stopped that, but was complicated. A cookie whose session is gone opens nothing. The cost is [a rare gap](roadmap.md#done), after which someone signs in once more |
| A command on the server makes a sign-in link for the admin, with no passkey check ([spec §7.6](spec.md#76-commands-on-the-server)) | Leaving a locked-out admin with no way back; a recovery code; a second admin | Whoever can run it already controls the server, its key and its data. A recovery code is one more secret to lose or leak. The cost is that someone with the server can become the admin with one command, and only a new passkey in Settings shows it |
| A deleted card can be restored only by people who were in its wallet then and still are, owners included. The server takes any member's entries for it meanwhile ([spec §7.2](spec.md#72-authorisation)) | Refusing entries for a deleted card, as before; holding them on the phone in case it comes back; letting only an owner restore; letting every member restore, as at first; letting an owner restore however late they joined, as before | Refusing lost a spend already made, so a restored card showed too much. Holding them would leave spends on phones, perhaps for ever. Any member can delete, so whoever was there can put it back. Someone who came later, owner or not, was never shown the card, and restoring it would open its number and PIN. This loosens §7.2, but only for adding entries. The cost is that a newcomer must ask someone who was there |
| A deleted wallet can be restored only by those who owned it then. The server takes entries for its cards meanwhile, from anyone who was in it ([spec §7.2](spec.md#72-authorisation)) | No way back in the app, as before; letting any member restore; letting its unused invites work again | One tap took every card from everyone. Only an owner can delete a wallet, so only an owner can undo that. A revived link could let in someone nobody was expecting. The cost is that a plain member has to ask an owner |
| Whoever holds a live invite link can see the wallet's name and who made the link, without signing in ([spec §8](spec.md#8-server-api)) | Saying nothing until they join, as before; putting the names in the link's preview | An invite that names nobody could come from anyone. Holding the link already lets someone join and see every card, so two names add little. The cost is that someone can look without joining, and nobody is told |
| Whoever used an invite can use it again while they're still in its wallet, which changes nothing ([spec §3.7](spec.md#37-sharing)) | Refusing them like anyone else, as before; telling a signed-out visitor that the link was used, or by whom | A lost reply left them told the link was dead, when they had joined. It needs their own session, and adds nobody. The cost is that every signed-out visitor to a dead link is offered **Sign in**, because the page can't tell who needs it |
| Removing someone from a wallet cancels every unused invite to it ([spec §3.7](spec.md#37-sharing)) | Leaving them, as before; cancelling only the ones that person made; cancelling them when someone leaves, too | Someone removed could come straight back with an invite they held, for up to 48 hours. The server can't tell who holds a link, so it cancels them all. Someone who leaves wasn't shut out. The cost is sending a new invite to anyone else who was still waiting |
| A spend already stored is accepted again from its author, even after they lose sight of the card ([spec §7.2](spec.md#72-authorisation)) | Refusing it as not found, as before | After a lost reply, the phone said a stored spend couldn't be saved. If someone logged it again, it counted twice. The answer repeats only what its author sent |
| The people left behind are told who moved a card, and the name it had ([spec §3.6](spec.md#36-activity)) | Saying nothing, as before; naming the new wallet; asking before a move | A card with money on it vanished without a word. The new wallet's name, and later changes to the card, belong to the people in it. The cost is that a move can't be made quietly |

## Threat model

From most to least likely:

1. Internet bots probing the public URL.
2. A bug that shows one wallet's cards to another wallet's member.
3. A leaked backup or database file.
4. A lost or compromised phone.
5. A compromised server.

How each is answered:

1. Passkeys, invite-only accounts, rate limits, strict headers.
2. One authorisation function, plus required refusal tests.
3. Encryption at rest, with the key kept outside the database.
4. The phone's own lock and disk encryption. PINs are never stored on it. Its owner can end its session from another device.
5. Accepted for v1. End-to-end encryption is the answer if that changes.

What remains exposed: Tally can't erase a copy that is already on a phone. The cards on [a lost phone](troubleshooting.md#a-phone-is-lost-or-stolen) stay readable to anyone who can unlock it. Someone removed from a wallet loses its cards at their next sync, but nothing can force that sync, or undo a screenshot. Assume anyone ever shared with keeps what they had.
