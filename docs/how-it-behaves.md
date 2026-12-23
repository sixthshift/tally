# How Tally behaves

You and Sam share a wallet called Household. It holds one Myer card with $50 on it. This page follows that card. The exact rules are in the [spec](spec.md).

## If you were sent an invite

Open the link on your phone, enter your name and make a passkey. A passkey signs you in with the phone's face, fingerprint or screen lock, so there is no password. You then see every card in the wallet, and everyone in it sees what you log.

[Add Tally to your home screen](../README.md#on-your-phone) too. Open it there once with a connection, and sign in if it asks. After that it works in a shop with no signal.

The link works once, for 48 hours. If it has stopped working, ask for another.

## Why the balance is what it is

Tally stores a list of things people said happened, and works the balance out from it each time.

You add the card and say it holds $50. That is a **balance check**: a statement of exactly what was on the card at that moment. You spend $12.40, and the card shows $37.60. Sam tops it up by $20, and it shows $57.60.

Then the retailer's website says $45. You record that as another check. Tally shows $45 and stops counting everything before it, though the older lines stay in the history. So a check repairs any mistake made before it.

Tally expected $57.60, so the history says "$12.60 less than expected · already counted". It can't tell you what was missed, or who forgot.

**If you then remember the spend, don't log it.** The check already counted it. A spend logged now comes after the check, so it would be taken off twice.

Sometimes nobody forgot: the spend was waiting on Sam's phone, with no signal. When it arrives, the balance stays at $45 and that line shrinks or goes.

**Undo** crosses a line out; it doesn't delete it. Anyone in the wallet can undo anyone's line, and the history says who did. An undo can't itself be undone: log the spend again.

## Two phones with no signal

You and Sam are in different shops, both offline, both looking at $50. You spend $30 and see $20. Sam spends $40 and sees $10. When both are back online, the card shows −$20 in red with a **Check balance** badge. That means a line is wrong, or the card had more on it than you thought. Ask the retailer and record a check.

## Which clock counts

Lines are put in order by the time on the phone that logged them, not the order they reach the server. A spend logged at 10:00 with no signal still belongs at 10:00 when it arrives at noon. If Sam recorded a check at 11:00, your spend doesn't lower the balance, because the retailer's figure already included it.

A wrong clock usually does little harm. Whatever you log is placed after everything your phone already shows for that card. It goes wrong only when your phone and Sam's haven't yet heard from each other:

- **If your clock is slow**, a spend can land before a check Sam has already made, and so not count.
- **If your clock is ahead**, a spend can land after a check Sam makes later, and be taken off twice.

[The balance is wrong](troubleshooting.md#the-balance-is-wrong) has the fix.

## What works with no signal

Once a phone has synced, it holds its own copy of every card you can see.

| With no signal you can | You need a connection to |
|---|---|
| Open the app, search, and read history | Add, edit, move, archive, delete or restore a card |
| Show the barcode and copy the number | See a PIN or a photo |
| Log a spend, top-up or balance check, or undo one | Change wallets, invites or devices |
| Sign out: the cards go at once, and the server is told later | Sign in |

A PIN is never stored on the phone. It hides 30 seconds after you reveal it, or sooner if you leave the app.

## Saved on the phone, or saved for everyone

The message "−$12.40 · $37.60 left" means the spend is on **your** phone. Sam can't see it until the server has it. The small line at the top of the **Cards** page says which:

| It says | It means |
|---|---|
| Synced just now | Everyone's next sync will include your changes |
| Offline, or Can't reach Tally | You're looking at your own copy, which may be out of date |
| … · 1 waiting to send (in red) | One thing you logged hasn't reached anyone else |
| … · keep Tally open (in red) | Something logged here [couldn't be stored on this device](troubleshooting.md#not-saved-on-this-device-yet) |
| Sign in to sync | The phone's session has ended. You can look, but not log |

Tally syncs only while it's open. If you log a spend and close the app with no signal, Sam's balance is too high until you next open it. The waiting spend is lost if you sign out on that phone (Tally warns you first), or if the browser's data is cleared.

## On a computer

You sign in on a laptop to add some cards, then close the browser. Tally on the laptop now holds what your phone holds: every card, its number and its history, but no PINs. Until you sign out, anyone who opens that browser is using Tally as you. They can read every number, change or delete cards, and invite people to wallets you own.

**Sign out** on the laptop itself ends that, and takes the cards off it. If you made a passkey on the laptop, it stays there and can sign in again, so remove it too, in Settings › Devices on your phone.

If you can't get back to the laptop, use Settings › Devices on your phone:

1. If you made a passkey on the laptop, **Remove** it. If not, use **Sign out my other devices**. Either one signs out all your devices but the one you're holding.
2. Check your wallets for people and invites you don't recognise.

The laptop can then change nothing, but **it still shows its copy of the cards**. So does one whose session ran out by itself, after 30 days without use. Treat those numbers as seen.

## Two people, one phone

A spend belongs to whoever logged it. Say you log one with no signal, your session ends, and Sam signs in on your phone. Your spend stays on the phone, is never sent as Sam's, and goes up as yours when you next sign in there. Sam signing out doesn't delete it.

## When a card leaves the list

A card moves to **Archive** when its balance is exactly $0, when its expiry date has passed, or when someone archives it. It is still usable on the expiry day itself.

A card that expires within 30 days appears under **Expiring soon**. That is the only reminder: Tally sends no notifications. It needs the date recorded. A line near the bottom of the **Cards** page lists the cards without one.

## Who can do what

| | Any member | Owner of the wallet | Admin |
|---|---|---|---|
| See cards, reveal PINs, log and undo | Yes | Yes | Only in wallets they belong to |
| Add, edit, move, archive, delete and restore cards | Yes | Yes | Only in wallets they belong to |
| Invite and remove people; rename, delete or restore the wallet | | Yes | Only in wallets they own |
| Make a link that gets someone back in | | | Yes |

In practice:

- **Sam can move a card to a wallet only Sam can see.** Activity, and a search on the **Cards** page, say who moved it, but not where. You can't move it back: ask Sam.
- **Deleting a card isn't final, and it isn't erasing.** Anyone who was in the wallet then, and still is, can bring it back from Archive › **Deleted cards**, however late. Someone invited since can't, even as an owner. The server keeps the card's data either way.
- **Deleting a wallet takes all its cards from everyone.** Anyone who owned it then can bring it back in Settings.
- **A spend still counts if the card, or its wallet, is deleted before it arrives.** If Sam had moved the card instead, your spend would be refused, because you can't see that card any more.
- **Anyone with an account can make a wallet of their own and invite people to it.** The admin can see everyone's name, but can't approve or remove accounts.
- **The admin can't see other people's wallets in the app.** But a device link signs its opener in as that person. The admin could open one themselves, and whoever runs the server holds the key and the data. Trust them as you would trust someone with every card.
