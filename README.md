# Tally

A gift-card manager for a household, running on your own server. It keeps every card you share in one place, on everyone's phone: the balance, the expiry, the number and the PIN. Install it to your home screen and it opens like an app.

It is built for the register. From unlocking your phone to a logged spend should take under ten seconds, with no signal.

- **Every card in one place.** Shop, number, PIN, expiry, a barcode drawn from the number, and photos of the front and back.
- **Balances that stay honest.** Log each spend as you make it. When the retailer says something different, record what they said, and Tally goes from there.
- **Works offline.** Your phone keeps its own copy, so the barcode shows and spends log in a shop with no signal. They send when you're back online.
- **Shared wallets.** Put cards in a wallet such as "Household", and everyone in it sees them all. The activity page shows who used which card.
- **Passkeys, nothing else.** No passwords. Your phone's face or fingerprint unlock signs you in. Accounts are by invitation only.
- **Encrypted at rest.** Card numbers, PINs and photos are encrypted with a key kept outside the database. Showing a PIN asks for your passkey again.

Tally can't look balances up for you: retailers don't allow it. It links to the retailer's balance page instead. So a balance is only right while everyone logs their spends.

**Nobody has recorded scanning one of its barcodes at a real till yet.** Keep the plastic card until you have.

## Quick start

You need:

- a machine that is always on, with [Docker](https://docs.docker.com/get-docker/) and Compose 2.24 or newer;
- a domain such as `tally.example.com`, pointing at that machine;
- ports 80 and 443 open to it from the internet.

Tally must be on a public HTTPS address. Passkeys need HTTPS, and the people you share with need to reach it from their own phones. [Caddy](https://caddyserver.com) sits in front and gets the certificate for you.

**No image of Tally is published yet, so you build your own.** Put a copy of Tally's source on that machine. In the source folder, the one that holds this file, run:

```bash
image=tally:built-$(date +%Y%m%d-%H%M%S)
docker build -f docker/Dockerfile -t "$image" . && echo "TALLY_IMAGE=$image"
```

It takes a few minutes. Keep the last line it prints, such as `TALLY_IMAGE=tally:built-20270312-091500`: you need it below.

Then make a folder to run Tally from, beside the source, and copy three files into it:

```bash
mkdir ../tally-server &&
  cp docker/docker-compose.yml docker/docker-compose.caddy.yml ../tally-server/ &&
  cp docker/Caddyfile.example ../tally-server/Caddyfile &&
  cd ../tally-server
```

<details>
<summary>Once an image is published</summary>

You won't need the source, or the `TALLY_IMAGE` line below. Make a folder and get the files instead:

```bash
mkdir tally-server && cd tally-server
base=https://raw.githubusercontent.com/sixthshift/tally/main/docker
curl -fO $base/docker-compose.yml
curl -fO $base/docker-compose.caddy.yml
curl -fo Caddyfile $base/Caddyfile.example
```

</details>

In `Caddyfile`, replace `tally.example.com` with your domain.

Make the secret key:

```bash
openssl rand -base64 32
```

**Save a copy of that key in your password manager now.** Without it, every card number, PIN and photo is lost for good.

Make a file named `.env` in the folder, with the line you kept, your key and your address:

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.caddy.yml
TALLY_IMAGE=tally:built-20270312-091500
TALLY_SECRET_KEY=paste-the-key-here
TALLY_PUBLIC_URL=https://tally.example.com
```

Then start it, and read the setup link from the log:

```bash
docker compose up -d
docker compose logs tally
```

If the log shows no link yet, run the second command again.

**If the start fails**, [find out why](docs/deploy.md#5-start-it), then run `docker compose down` before you start it again.

Open the `https://tally.example.com/setup?token=…` link on your phone. Enter your name and make a passkey. You're the admin, with a wallet named "Home". **Add your first card** gets you going.

[Deploying Tally](docs/deploy.md) explains each step, and what to do if one fails. To use your own reverse proxy instead of Caddy, leave out `docker-compose.caddy.yml` and point the proxy at port 9977.

### On your phone

Open your Tally address in the phone's browser and add it to the home screen:

- **iPhone:** in Safari, tap Share, then **Add to Home Screen**.
- **Android:** in Chrome, tap ⋮, then **Add to Home screen** or **Install app**.

It then opens full screen, like an app. Open it there once with a connection, and sign in if it asks. From then on it works without signal.

To add someone else, open the wallet in Settings and tap **Invite someone**. Send them the link however you like. It works once, for 48 hours.

To use Tally on another phone or a computer of your own, go to Settings › Devices › **Add a device**, and open that link on it within 15 minutes.

### On a computer

Open the same address in a browser. A wide window gets a layout of its own, with the cards laid out in a grid and a card's history beside its barcode. It suits adding a pile of cards, because you can type their numbers on a keyboard.

**That browser then keeps every card's number, as a phone does.** On a computer other people use, [sign out when you finish](docs/how-it-behaves.md#on-a-computer).

## Configuration

Tally is configured with environment variables, set in `.env` beside `docker-compose.yml`. After changing one, run `docker compose up -d` again.

| Variable | What it does |
|---|---|
| `TALLY_SECRET_KEY` | **Required.** The key that encrypts card numbers, PINs and photos: 32 random bytes in base64, from `openssl rand -base64 32`. Never change it once cards are saved |
| `TALLY_PUBLIC_URL` | **Required.** The address people open, such as `https://tally.example.com`. It is also what passkeys are tied to, so it must match the address bar exactly |
| `TALLY_DATA_DIR` | Optional. The folder on the host that holds your data. Defaults to `data/` beside `docker-compose.yml` |
| `TALLY_IMAGE` | Optional. Run another image, such as one you built yourself. Defaults to `ghcr.io/sixthshift/tally:latest` |
| `COMPOSE_FILE` | Compose's own setting. With Caddy, `docker-compose.yml:docker-compose.caddy.yml`, so you never need `-f` |

Keep `.env` private: `chmod 600 .env`.

## Your data

Everything Tally stores lives in one folder on the host: `data/` next to `docker-compose.yml`, or wherever `TALLY_DATA_DIR` points. It holds the database, `tally.db`, and the card photos, in `photos/`. `docker compose down` leaves it alone.

Card numbers, PINs and photos in that folder are encrypted with your key. Everything else is readable to anyone who gets the folder: merchants, labels, notes, amounts, dates, names, and the last four characters of each card number. So don't put a PIN in a note.

## Backup, restore and update

A backup has two halves, and you need both: **the data folder** and **the key**. Keep them apart. The key is in `.env`, beside `data/`, so don't copy the whole folder as one backup.

Without the key, nobody can read the card numbers, PINs or photos in a backup, and that includes you if you lose it. Anyone can still read the names, balances and notes, so keep the backup private too.

One command backs up the data while Tally runs, and checks that your key opens it. [Deploying Tally](docs/deploy.md#backups) has it, and the steps to [restore](docs/deploy.md#restoring) and [update](docs/deploy.md#updating). Back up before each update.

## More

- [The handbook](docs/README.md) — start here for how Tally behaves, what it's for, and what to do when something goes wrong.
- [Deploying Tally](docs/deploy.md) — DNS, ports, the key, the setup link, what Caddy logs, and backing up, restoring and updating.
- [Development](docs/development.md) — working on Tally from a checkout: the dev server, tests, the devcontainer, building the image.
- [Intent](docs/intent.md) and [spec](docs/spec.md) — why it is built the way it is, and exactly what it does.
