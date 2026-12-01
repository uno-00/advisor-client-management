# Putting AdvisorDesk online (Hostinger)

AdvisorDesk runs as one Laravel site: the app and the API share one address (e.g. `https://your-domain.com`).
These steps are for Hostinger **Premium, Business or Cloud** web hosting (hPanel). A VPS works too (see the end).

> **Client data.** Once it is online, real client data lives on Hostinger's servers. Keep the advisor password
> strong, never share the `.env` file, and delete the `deploy\` folder on your computer after uploading.

---

## What you need first

1. A Hostinger plan with **PHP 8.4 or newer** and **SSH access** (Premium, Business or Cloud).
2. A **domain** connected to the plan.
3. **SSL turned on** for the domain: hPanel → **Security → SSL**. AdvisorDesk only runs over `https://`.
4. **SSH turned on**: hPanel → **Advanced → SSH Access**. Note the command it shows (e.g. `ssh -p 65002 u123456789@…`).

## 1. Make the package (on your computer)

When you are ready to move, stop entering data on the computer, then run in the project folder:

```
node scripts/build-deploy.mjs --with-data
```

It creates, in the `deploy\` folder:

| File | What it is |
|---|---|
| `advisordesk-deploy-<date>.zip` | The whole app, ready to upload. Its `.env` already has your **APP_KEY**. Do not change that key: client notes and income bands are encrypted with it. |
| `database-for-hostinger.sql` | All your current data, for phpMyAdmin. |

## 2. Create the database

hPanel → **Databases → MySQL Databases**:

1. Create a database, e.g. `advisordesk`. Hostinger adds a prefix, e.g. `u123456789_advisordesk`.
2. Create a user with a **strong password** and give it access to that database.
3. Write down the full database name, the user and the password.

Then hPanel → **Databases → phpMyAdmin** → open the new database → **Import** → choose
`database-for-hostinger.sql` → **Import**. You should see about 43 tables.

## 3. PHP version

hPanel → **Advanced → PHP Configuration**: choose **PHP 8.4** (or newer — 8.3 is too old for Laravel 13). Keep the default extensions on.
AdvisorDesk needs `pdo_mysql`, `mbstring`, `openssl`, `fileinfo`, `zip` and `curl`.

## 4. Upload the app

hPanel → **Files → File Manager**:

1. Open your domain's folder, e.g. `domains/your-domain.com/` (the folder that contains `public_html`).
2. Upload `advisordesk-deploy-<date>.zip` there and **Extract** it into a new folder named `advisordesk`.
   You now have `domains/your-domain.com/advisordesk/` (with `app`, `public`, `vendor`, `.env` …).

## 5. Point the domain to the app

Only the `advisordesk/public` folder may be visible on the web (never `.env`, never `storage`).
In the SSH terminal (hPanel → Advanced → SSH Access, or the Terminal button):

```
cd ~/domains/your-domain.com
mv public_html public_html_old
ln -s advisordesk/public public_html
```

## 6. Settings (`.env`)

File Manager → `advisordesk/.env` → **Edit**. Replace every value under a `FILL IN` line:

- `APP_URL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`: `https://your-domain.com`
- `SANCTUM_STATEFUL_DOMAINS`: `your-domain.com,www.your-domain.com`
- `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`: from step 2

Save. Then in SSH:

```
cd ~/domains/your-domain.com/advisordesk
php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

`migrate` only adds what is missing; it never deletes data. **Run `php artisan config:cache` again every time
you change `.env`.**

## 7. Open it

Go to `https://your-domain.com` and sign in with the **same email and password** as on your computer.
Check Clients, Policies and Fund Prices.

## 8. Scheduled jobs

hPanel → **Advanced → Cron Jobs** → add a job that runs **every minute**:

```
/usr/bin/php /home/u123456789/domains/your-domain.com/advisordesk/artisan schedule:run
```

(Use your own `u…` number and domain.) This runs the daily automation (greeting and premium reminder drafts for your
approval, follow-up and review tasks, approved emails you scheduled), updates the PRULink fund prices on weekdays,
makes a backup once a day and checks the newest backup every Sunday.

## 9. Email

AdvisorDesk sends from the advisor's personal **Gmail** (set up by default). Approved emails then also appear in
Gmail's Sent folder, and replies come back to that inbox. Gmail allows about 500 emails a day.

1. Google account → **Security** → turn on **2-Step Verification**.
2. Go to **myaccount.google.com/apppasswords**, name it `AdvisorDesk`, **Create**, and copy the 16 letters.
   This App Password is used instead of the Gmail password (which never goes into AdvisorDesk).
3. In `.env`: `MAIL_USERNAME` and `MAIL_FROM_ADDRESS` = the Gmail address, `MAIL_PASSWORD` = the App Password
   (no spaces), and `MAIL_MAILER=smtp` (host `smtp.gmail.com`, port `587`, scheme `smtp` are already set).
4. `php artisan config:cache`.
5. Test: add yourself as a client with your own email, write an email in the Email Center, approve it and send it.

To use a Hostinger mailbox instead (e.g. `danina@your-domain.com`, hPanel → **Emails**): `MAIL_SCHEME=smtps`,
`MAIL_HOST=smtp.hostinger.com`, `MAIL_PORT=465`, and the mailbox address and password.

While `MAIL_MAILER=log`, nothing is sent: emails are only written to the log.

## 10. Backups

- **Restoring on web hosting: use Hostinger's backups** (hPanel → **Files → Backups**, database and files).
  AdvisorDesk's own `backup:verify` / `backup:restore` load a backup into a temporary database first, and web
  hosting does not let an app create databases (only hPanel can), so those two commands work on a VPS or on your
  computer, not on web hosting.
- AdvisorDesk's own daily backup (`backup:run`, by the cron job) still makes a full .zip copy on the server.
  Test it once with `php artisan backup:run`. If the server blocks it (some plans do not allow running
  `mysqldump`), rely on Hostinger's backups.
- Now and then, also keep a copy off the server: **Settings → Backup → Back up now** downloads your records.

## 11. After it works

- Delete `deploy\` on your computer (it contains the app key and all client data).
- Use only the online AdvisorDesk from now on. The copy on your computer is no longer updated.

---

## Updating later

On your computer:

```
node scripts/build-deploy.mjs --update
```

This makes `deploy\advisordesk-update-<date>.zip`, which has **no `.env` and no `storage`**, so your settings,
files and backups on the server stay as they are. Upload it to `domains/your-domain.com/`, **extract it over
the `advisordesk` folder**, then in SSH:

```
cd ~/domains/your-domain.com/advisordesk
php artisan migrate --force
php artisan optimize:clear
php artisan config:cache && php artisan route:cache && php artisan view:cache
```

## VPS instead of web hosting

Same package and steps. Use Nginx or Apache with the site's root set to `advisordesk/public`, PHP 8.4+ with the
extensions above, MySQL/MariaDB, a Let's Encrypt certificate, and the cron line from step 8.
