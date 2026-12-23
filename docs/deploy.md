# Deploying Tally

The [quick start](../README.md#quick-start) has the set-up commands. This page has the reasons, what to do when a step fails, then backing up, restoring and updating.

[Caddy](https://caddyserver.com) is the web server in front of Tally. It gets a free certificate from Let's Encrypt by itself, and renews it.

## What you need

The [README](../README.md#quick-start) has the list. At home, opening ports 80 and 443 means forwarding both from your router to the machine.

If you already run a reverse proxy, skip Caddy. Point your proxy at port 9977 and use `docker-compose.yml` on its own. Then read [Behind your own proxy](#behind-your-own-proxy).

## 1. Point the domain at the machine

Add a DNS `A` record for your domain with the machine's public IP address (and an `AAAA` record if it has IPv6). Check it from another network:

```bash
dig +short tally.example.com
```

It must show your address before Caddy can get a certificate. If your home IP changes, use a dynamic DNS service to keep the record current.

## 2. Get the files

Create `Caddyfile` before the first start. If it is missing, Docker makes an empty folder with that name and Caddy will not start.

## 3. Make the secret key

Tally encrypts every card number, PIN and photo with one key, `TALLY_SECRET_KEY`, and refuses to start without it.

### Back the key up somewhere else, now

**If you lose the key, you lose every card number, PIN and photo.** Merchants, balances and history would survive.

Keep a copy of the key **apart from your backups of the data**, for example in your password manager. Only the two together give the cards back, so make sure you can get to both.

## 4. Write the `.env` file

Only you should be able to read it: `chmod 600 .env`. The README [lists what goes in it](../README.md#configuration). Leave `COMPOSE_FILE` out if you are not using Caddy.

### Getting `TALLY_PUBLIC_URL` right

A passkey is tied to the site it was made on, and the browser refuses to use it anywhere else. So this address must match what the browser's address bar shows **exactly**:

- `https://`, not `http://`.
- The same host name as in the `Caddyfile`. `www.tally.example.com` and `tally.example.com` are different sites.
- No path, and no trailing `/`.
- A port only if people really type one, as in `https://tally.example.com:8443`.

If it is wrong, signing in fails with a passkey error, and nothing else looks broken.

Pick the domain for good. Every passkey is tied to it, so on a new domain nobody can sign in, the admin included. Links made after the change might let people back in one at a time, starting with [the admin's](troubleshooting.md#if-its-the-admin), but nobody has tried it.

## 5. Start it

The first start takes a minute.

**After a start that failed, run `docker compose down` before the next one.** It removes the containers and their network, and keeps your data and certificates. Without it, Caddy can start with the wrong network address and be unable to find Tally, so every page is an error.

What a failed start looks like:

- **An error with `denied` in it.** Docker tried to fetch an image it can't have. Either `.env` has no `TALLY_IMAGE` line and [no image is published yet](../README.md#quick-start), or the line doesn't exactly match one you built. `docker images tally` lists those.
- **"Address already in use", about container networking.** Your `docker-compose.caddy.yml` is an old one. [Replace it](#an-older-caddy-file).
- **The start works, but the page doesn't open.** Caddy may not have its certificate. `docker compose logs caddy` says why; it is nearly always DNS or a closed port 80.

## 6. Find the setup link

With no users yet, Tally writes a setup link to its log, which `docker compose logs tally` shows. The link works once, within 7 days. Each restart before anyone has signed up prints a new link and kills the old one, so use the last one in the log.

## What Caddy logs

Invite links, device links and the setup link all carry their token in the address, such as `/invite/<token>`. Anyone who can read a log of addresses could use a token first. So the `Caddyfile` keeps addresses out of Caddy's log:

- It turns on no access log. Don't add a `log` directive to the site.
- Caddy's error log normally prints the full address of the request that failed. The `exclude` line stops that, so keep it.

## The proxy and client addresses

Tally limits how often one address may try to sign in or redeem a link. Behind a proxy, every connection comes from the proxy, which names the visitor's address in a header, `X-Forwarded-For`. Anyone can send that header, so Tally believes it only from the proxy named in `TALLY_TRUSTED_PROXY`. That is an IP address, a CIDR range such as `172.30.77.0/24`, or several, comma-separated. Unset, it trusts nobody.

The Caddy setup does this for you, and makes Caddy **replace** any `X-Forwarded-For` a visitor sends. Tally trusts one address, 172.30.77.2, and only Caddy is ever given it. To check that Caddy has it, run `docker compose exec caddy hostname -i`.

Tally itself must not be reachable around the proxy. `docker-compose.yml` publishes port 9977 to the same machine only, and the Caddy setup doesn't publish it at all.

### Behind your own proxy

- Make it replace `X-Forwarded-For` with the visitor's address. In nginx that is `proxy_set_header X-Forwarded-For $remote_addr;`. The usual `$proxy_add_x_forwarded_for` appends instead.
- Turn on compression, for JSON as well as pages. Each sync fetches every card and its history, and compressed that is about a tenth of the size. In nginx that is `gzip on;` and `gzip_types application/json;`. The Caddy setup does it already.
- Set `TALLY_TRUSTED_PROXY` in `.env` to the address Tally sees the proxy connect from. For a proxy on the same machine, that is the Docker network's gateway, such as `172.17.0.1`. Left unset, all visitors share one limit, so a burst of sign-ins from one person can slow everyone else's.

## Backups

A backup is one file, holding the database and the photos. Make it while Tally runs, in the folder with `docker-compose.yml`:

```bash
(
  umask 077
  file=tally-data-$(date +%Y%m%d-%H%M%S).tar
  docker compose exec -T tally bun .output/cli.mjs backup > "$file.part" &&
    mv "$file.part" "$file"
)
```

It has worked when it says what it backed up, such as "Backed up 12 cards, 4 photos."

- `umask 077` lets only you read it. Names, balances, notes and sign-in records in it aren't encrypted.
- It is called `.part` until it is finished. **A file still ending in `.part` isn't a good backup**, with one exception: if the message says photos are missing and to keep the file, take `.part` off its name yourself.

**The key is not in the backup, and without it nobody can read the numbers, PINs or photos.** Keep [the key](#back-the-key-up-somewhere-else-now) somewhere else, and copy the file off the machine. Caddy's own volumes don't need backing up: it gets a new certificate if they are lost.

Before writing anything, the command opens every number, PIN and photo with the current key. If it can't open some, the key was changed, or those are damaged. Look for the old key while you still can.

It makes a temporary copy inside the container first, so Docker's disk needs as much free room as your data takes up.

### See when the last one was made

The admin sees the date in Settings › **People and backups**. It is when the command last finished, so check for yourself that the file is where you keep it.

It counts only backups made with the command above, by a version of Tally that records them. After a restore it starts again, with none recorded. If it shows an error each time you open it, the next backup should put it right.

### If the command refuses

A version from before this command says `Module not found ".output/cli.mjs"`. Delete the empty `.part` file, and copy the data this way.

You can still copy the data as it is, unchecked. Stop Tally first, so the database is not mid-write:

```bash
docker compose stop tally
(umask 077 && tar cf tally-data-unchecked.tar data)
docker compose start tally
```

On Linux, `tar` may say it can't open `last-backup.json`. That only records when the last backup was, so the copy is still good.

If you set `TALLY_DATA_DIR`, use that path in place of `data`. Phones keep working meanwhile, and send any spends when Tally is back.

## Restoring

**A restore takes everyone back to the backup.** Spends, cards and members added since then are gone, from the phones as well: a phone replaces its copy with the server's at the next sync. **So before you start Tally again, write down from a phone any card or spend added since the backup.** Only entries still waiting to send survive, and only for cards that are in the backup. Someone you removed since the backup is a member again.

**It also brings back passkeys that were removed and sessions that were ended since the backup.** A phone you locked out can sync and sign in again. Step 3 deals with that. The reverse is true too: a passkey made since the backup is gone, and a phone that signed in since then is signed out. It shows its old copy until someone signs in.

1. On a new machine, follow the [quick start](../README.md#quick-start) as far as the `.env` file, but don't make a new key. Then [point the domain at the machine](#1-point-the-domain-at-the-machine). Use the version of Tally that made the backup, or a newer one. On any machine, `.env` needs **the same `TALLY_SECRET_KEY`** as the backup was made with, and the same `TALLY_PUBLIC_URL`. With another key, card numbers, PINs and photos can't be read. With another address, the existing passkeys won't work.
2. Put the data back, then start. The second command keeps the current data; leave it out if there is none.

   If you set `TALLY_DATA_DIR`, run these one at a time. Move that folder aside in place of `data`, and once the backup is unpacked, move its `data` folder to that path. If the old folder is still there, yours lands inside it and Tally opens the old data.

   ```bash
   docker compose stop tally
   mv data data-before-restore
   tar xf tally-data-20270312-091500.tar
   sleep 10
   docker compose up -d
   ```

   Keep the wait. On a Mac, Docker can go on using the folder you just moved, so Tally would open the old data.

3. Straight away, shut out what was shut out before:
   - **Everyone who has lost a phone since the backup** removes its passkey again, in Settings › Devices. That also ends its session. Only they can do it. If their new phone was added after the backup, it can't sign in: the admin first makes them a [device link](troubleshooting.md#someone-has-lost-every-device).
   - **Anyone who used Sign out my other devices since the backup** does it again, in the same place.
   - **Wallet owners** remove again anyone they had removed, and revoke invites they don't want.
4. Check that it worked. A number showing on a phone proves nothing, because it may come from the phone's own copy.
   - The line at the top of the **Cards** page should say "Synced just now".
   - Then make a fresh [backup](#backups). It refuses if the key can't open every number, PIN and photo.

   Once all is well, delete `data-before-restore`. On Linux that needs `sudo`: Docker's files belong to root.

If nobody can sign in as the admin afterwards, [make them a link](troubleshooting.md#if-its-the-admin).

## Updating

**[Back up](#backups) before each update.** Then keep the version you are on, in case you need to go back. In the folder with `docker-compose.yml`, give it a name of its own:

```bash
old=tally:before-$(date +%Y%m%d-%H%M%S)
docker tag "$(docker compose images -q tally)" "$old" && echo "$old"
```

Write down the name it prints, such as `tally:before-20270312-091500`. After an update to a published image, nothing else names that version. Each update makes a new name, so none replaces one you kept earlier. Once you're sure you won't go back to one, `docker image rm` and its name removes it. If you built that version, remove its `tally:built-` name too.

Then bring in the new version, in one of the two ways below. If you use Caddy, also check once for [an older Caddy file](#an-older-caddy-file). The database is brought up to date when Tally starts. After a change to it, an older version won't start.

### The published image

If `.env` has a `TALLY_IMAGE` line from [going back](#going-back-a-version), take it out. Then:

```bash
docker compose pull
docker compose up -d
```

To stay on one version, name it in place of `latest` in `docker-compose.yml`, for example `image: ghcr.io/sixthshift/tally:1.2.3`.

**If `pull` is refused**, there is no published image you can fetch. Build your own instead.

### An image you built yourself

There is nothing to pull.

1. Get the new source, and [build it](development.md#building-the-image). The new image gets a name of its own, so it replaces nothing. Tally goes on running the old one, even if the build fails.
2. In `.env`, beside `docker-compose.yml`, put the `TALLY_IMAGE` line the build printed in place of the one already there.
3. In that same folder, start the new one:

   ```bash
   docker compose up -d
   ```

### An older Caddy file

Do this once, if you use Caddy and this prints nothing, in the folder with `docker-compose.yml`:

```bash
grep ip_range docker-compose.caddy.yml
```

An older file can give Caddy's address to Tally, and then Caddy can't start. It may work today and fail after the next `docker compose down`.

1. Replace `docker-compose.caddy.yml` with the one in the new source's `docker/` folder. If you had changed anything in yours, make the same change again. Leave your `Caddyfile` alone: it has your domain in it.
2. Stop everything, then start it. **`up` alone isn't enough here:** Caddy then can't find Tally, and every page is an error.

   ```bash
   docker compose down
   docker compose up -d
   ```

3. Run `docker compose exec caddy hostname -i`. It should print `172.30.77.2`, or the address you chose.

Tally is away for a few seconds. Your data, Caddy's certificates and everyone's sign-ins stay. Don't add `-v` to `down`: that deletes the certificates.

### Going back a version

You can [restore](#restoring) the backup and run the older version, but that loses everything since the backup. To keep it, undo the database change instead.

**First check that the phones will follow.** The version you are leaving decides that, not the one you go back to. While it still runs, ask it, with your own address:

```bash
curl -sI https://tally.example.com/sw.js | grep -i cache-control
```

- **It shows `no-store`:** phones can go back to any older version, the first included.
- **It shows nothing:** that version is from before this was fixed, and phones that updated to it would keep its app. Update to one that shows `no-store`, then open Tally on each phone and tap **Reload**. Only then go back.

**Then ask the older version what to undo.**

1. Take a fresh [backup](#backups).
2. In `.env`, name the older version, in place of any `TALLY_IMAGE` line already there. Leave it until you next update. `docker images tally` lists the ones you kept.

   ```bash
   TALLY_IMAGE=tally:before-20270312-091500
   ```

3. Start it, and read its log:

   ```bash
   docker compose up -d
   sleep 10
   docker compose logs --tail 20 tally
   ```

If the last line says "Listening on", there was nothing to undo, and you have gone back.

If it says "Tally can't start: Migration 4 (restore_card) is recorded but missing", the older version has changed nothing. The number is the oldest change it doesn't know, and it doesn't mention any later ones. Stop it with `docker compose stop tally`. Then undo **that change and every one with a higher number, starting with the highest**, as below. Last, run step 3 again.

You need `sqlite3` 3.35 or newer on the host, and your own path if you set `TALLY_DATA_DIR`. On Linux, put `sudo` before each `sqlite3`: Docker's files belong to root.

**Number 4** records restored cards, and where a moved card came from. Undoing it loses both records, so Activity can't say who moved those cards, even after you update again. The cards stay as they are, and so does every entry. The older version can't restore a deleted card, so restore any you want first.

```bash
sqlite3 -bail data/tally.db <<'SQL'
BEGIN;
CREATE TABLE audit_old (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user (id),
  action TEXT NOT NULL CHECK (action IN ('reveal_pin', 'reveal_pin_refused', 'delete_card', 'move_card')),
  card_id TEXT NOT NULL REFERENCES card (id) ON DELETE CASCADE,
  at TEXT NOT NULL
);
INSERT INTO audit_old SELECT id, user_id, action, card_id, at FROM audit WHERE action != 'restore_card' ORDER BY rowid;
DROP TABLE audit;
ALTER TABLE audit_old RENAME TO audit;
CREATE INDEX audit_card_id ON audit (card_id, at);
CREATE INDEX audit_user_action_at ON audit (user_id, action, at);
DELETE FROM migration WHERE id = 4;
COMMIT;
SQL
```

**Number 3** records "No expiry" answers. Undoing it loses those answers; dates stay.

```bash
sqlite3 data/tally.db "BEGIN; ALTER TABLE card DROP COLUMN no_expiry; DELETE FROM migration WHERE id = 3; COMMIT;"
```

The next time each phone opens Tally with a connection, it offers "A new version is ready", which is the older one. Tap **Reload**. Spends still waiting to send are kept.
