# When something goes wrong

## The balance is wrong

Open the card and tap **Check balance**. Enter what the retailer says is on it. **If you remember a forgotten spend after the check, don't log it.** If you have logged it, undo it in the history. A negative balance has the same fix.

If a spend is in the history but didn't lower the balance, look for a balance check dated after it. If the check was really made before the spend, one phone's clock is wrong.

If a spend seems to have been taken off twice, look for one dated in the future. The clock on the phone that logged it runs ahead.

For either, set that phone to automatic time, then record a check. Here is [why the clock matters](how-it-behaves.md#which-clock-counts).

## "Your spend on Myer couldn't be saved"

The server refused the spend, and Tally has removed it from your phone. If the message says you can't see that card any more, [find out where it went](#a-card-has-vanished). Then tell whoever has it what you spent, so they can log it.

## "Your spend on Myer was saved, but the card has been deleted"

Nothing is lost, so **don't log it again**. If the card still has money on it, [get it back](#a-card-has-vanished). Your spend is already taken off its balance.

## "Not saved on this device yet"

Tally still has what you logged, and is trying to send it. **Don't log it again, and don't close or reload Tally** until the line at the top of the **Cards** page stops saying "keep Tally open". The **Reload** button on "A new version is ready" is safe: Tally sends the entry before it reloads.

If you closed it too soon, look at the card's history once Tally has synced. If the line isn't there, log it again.

If the message keeps coming back, free some space on the phone. Once nothing is waiting to send, close and reopen Tally. It doesn't try its storage again until then.

## "1 waiting to send" won't go away

The spend is still only on your phone. **Don't sign out and don't clear the browser's data**: either one deletes it. If the line also says **keep Tally open**, closing the app deletes it too.

1. Check the phone has a connection, then open Tally, or switch away and back, so it tries at once.
2. If the line says **Sign in to sync**, sign in as yourself. The spend is kept and sent.
3. If the line says **Can't reach Tally** on a good connection, the server is the problem. Tell the person who runs it.

## "1 change Ann logged here hasn't been sent"

Someone else signed in here while Ann had something waiting. Only she can send it, by signing in on this phone with a connection.

If the notice says the change **isn't saved**, keep Tally open until she has. If she can't, she should log it again from her own phone. Then she mustn't sign in here afterwards, or it will count twice.

## "Sign in to log entries" when you thought you were signed in

You signed out, or someone else signed in, in another tab. Nothing was logged, so sign in and log it again.

## "The sign-out will finish as soon as this device can reach Tally"

The server hasn't confirmed your sign-out, so your session is still open there. Leave Tally open with a connection until the notice goes. If you close it first, it tries again the next time it's opened.

You, or anyone else, can sign in meanwhile. If the notice stays on a good connection, tell whoever runs Tally.

## "Sign-out didn't finish"

The phone's storage refused to delete the cards, so anyone using this phone could still see them. Clear this site's data in the browser's settings.

## A phone is lost or stolen

Someone who can unlock the phone sees every card number and barcode, without signing in. A PIN also takes the phone's passkey check, but knowing the phone's passcode normally passes that. So if they know it, assume that while the phone is signed in they can also see PINs, and give a device of theirs access to your account. Get to step 2 quickly.

Do these in order:

1. **Lock or erase the phone** with the phone maker's own service, such as Find My on an iPhone. Only this step protects what's already on it.
   - If you can't, one other thing can clear the cards, and only before step 2. If a wallet's owner removes you from the wallet, its cards go from your phones at their next sync. Don't wait for it: someone has to open Tally on the lost phone. A wallet's only owner can't be removed.
2. **Remove its passkey.** On another device where you're signed in, go to Settings › Devices. This also signs out all your other devices, so the lost phone stops syncing and can't sign in again with that passkey. Unused device links, including any made on the lost phone, stop working. If the lost phone was your only device, [get back in first](#someone-has-lost-every-device).
3. **Look for ways back in.** Check your wallets for people and invites you don't recognise. Check Settings › Devices for a passkey you don't recognise: someone may have used a device link before step 2.
4. **Spend or move the money** on any card that matters.

If you can't tell which passkey is the lost phone's, use **Sign out my other devices** in the same place. The phone stops syncing, but it can sign in again with its passkey.

Neither button erases anything. Tally on the lost phone still shows every card it had. The same goes for [a computer you signed in on](how-it-behaves.md#on-a-computer). Nothing logged there is sent unless you sign in on it again.

A passkey may also be shared across your devices by Apple or Google. Removing it from Tally then stops it on all of them.

## Someone has lost every device

The **admin** opens Settings › People and backups, taps **Device link** beside their name, and sends them the link. It works once, for 15 minutes. Opening it on the new phone makes a passkey for their account.

**They aren't finished yet.** The lost devices are still signed in. On the new phone, they open Settings › Devices and remove the passkeys of the devices they lost.

### If it's the admin

Whoever runs the server can make the admin a link, in the folder with `docker-compose.yml`:

```bash
docker compose exec tally bun .output/cli.mjs device-link
```

1. Check that it names the right person, then open the link on the new phone within 15 minutes. Whoever opens it gets the admin's account, so don't share it.
2. Make a passkey.
3. In Settings › Devices, **remove the passkeys of the devices you lost**. That also ends their sessions.

If it says nobody has an account yet, use [the setup link](deploy.md#6-find-the-setup-link) instead.

A second device saves all this: Settings › Devices › **Add a device**.

## You need to stop sharing with someone

A wallet's owner opens it in Settings and removes them. They lose the wallet's cards at their next sync, and every invite to it that nobody has used stops working, so they can't come back with one. If one of those was for someone else, make them a new one.

Assume they still have the numbers. Tally can't erase a phone that never syncs, a screenshot or a PIN they remember. Spend the cards that matter first.

Their account still exists, and Tally has no way to delete one.

## A card has vanished

Search for it on the **Cards** page. The search covers the archive, where used-up and expired cards go by themselves. For 90 days, it also says if someone deleted the card, or moved it to a wallet you're not in.

- **Deleted:** open Archive › **Deleted cards**, with a connection, and tap **Restore**, however long ago it was. If it isn't listed, you joined after it was deleted: ask someone who was in the wallet then. If they have all left, nobody can restore it in the app. Being invited back counts as joining afterwards.
- **Moved:** ask the person named. Only someone in its new wallet can move it back.
- **The whole wallet has gone:** it was deleted, or you were removed. Ask its owners. Whoever owned it when it was deleted can restore it under Settings › **Deleted wallets**, with a connection.

If none of these fits, it was moved too long ago for Tally to say. Ask the others.

## The server is lost, or the data is damaged

Follow [Restoring](deploy.md#restoring), and read its warnings first. It needs a backup **and** the secret key.

Until the server is back, each phone still shows its own copy, numbers included. If there is no backup, write the numbers down from a phone before anyone signs out.
