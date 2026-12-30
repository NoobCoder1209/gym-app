# Sync with Supabase: one-time setup

The app works without this. When it is set up, you sign in once per device with your email and a
password, and your foods, meals, day types and days sync between devices in the background.

Everything here is on the Supabase **free plan**. You never need the `service_role` key, so don't
copy it anywhere.

## 1. Create the account and project

1. Sign up at [supabase.com](https://supabase.com) **with the same email you will use in the
   app**. Supabase's built-in email sender only delivers to members of your Supabase
   organisation, so the confirmation email for any other address never arrives.
2. Create a new project. Any name and region work; pick a region near you. Save the database
   password in your password manager (the app doesn't need it).

## 2. Create the table and functions

1. Open **SQL editor** → **New query**.
2. Paste the whole of [`migrations/0001_records.sql`](migrations/0001_records.sql) and press **Run**.
   It should finish with "Success. No rows returned".

## 3. Sign-in by email and password

1. **Authentication → Sign In / Providers → Email**: enabled, with **Confirm email** on.
2. Same page: **Minimum password length** = `8` (the app asks for at least 8 characters too).
3. **Authentication → URL Configuration → Site URL**: `https://noobcoder1209.github.io/gym-app/`.
   The confirmation link in the sign-up email lands there. It may open in Safari rather than the
   home-screen app; that's fine, the link only confirms the account.

The email templates stay as they are (the free plan with the built-in sender doesn't allow
custom templates, and the app doesn't need them).

## 4. Connect the app

1. **Project Settings → API Keys** (or **Settings → API**): copy the **Project URL** and the
   **publishable** key (`sb_publishable_…`), or the legacy **anon** key if that's what you see.
   Both are meant to be public; the row-level security in the SQL above is what protects your data.
2. In GitHub: **NoobCoder1209/gym-app → Settings → Secrets and variables → Actions →
   Variables** (the Variables tab, not Secrets) → **New repository variable**:
   - `SUPABASE_URL` = the Project URL, e.g. `https://abcd1234.supabase.co`
   - `SUPABASE_ANON_KEY` = the publishable (or anon) key
3. Re-run the deploy: **Actions → Deploy to GitHub Pages → Run workflow** (or push to `main`).

For local development, copy `.env.example` to `.env.local` and fill in the same two values.
`.env.local` is gitignored.

## 5. Create your account, then lock sign-ups

1. On the phone: **Settings → Account → Create account** → your email and a password (8+
   characters; save it in your password manager).
2. Open the email from Supabase and tap the confirmation link.
3. Back in the app: **Sign in** with the same email and password. On other devices, just sign in.
4. Once your account is confirmed and you're signed in, turn off **Authentication → Sign In /
   Providers → "Allow new users to sign up"**. Your account keeps working; nobody else can
   create one.

Forgot the password? The app has no reset screen, and a reset email would carry a link (which
doesn't reach the home-screen app). Set a new one in the **SQL editor** instead, with your own
email and new password in place of the placeholders:

```sql
update auth.users
set encrypted_password = extensions.crypt('<new password>', extensions.gen_salt('bf'))
where email = '<your email>';
```

On Supabase, `pgcrypto` (which provides `crypt` and `gen_salt`) lives in the `extensions` schema,
hence the prefix. Then sign in again on each device with the new password. Don't save this query
with the password in it.

## Check that the data is private

Run these with your own URL and key (`$URL`, `$ANON`). Both must fail or return nothing:

```sh
# Reading records without signing in: expect [] or a permission error, never rows.
curl -sS "$URL/rest/v1/records?select=*" -H "apikey: $ANON"

# Writing without signing in: expect HTTP 401 or a 42501 "permission denied" error.
curl -sS -X POST "$URL/rest/v1/rpc/push_records" -H "apikey: $ANON" \
  -H "Content-Type: application/json" -d '{"p_rows":[]}'
```

And the keep-alive must answer `1`:

```sh
curl -sS -X POST "$URL/rest/v1/rpc/ping" -H "apikey: $ANON" -H "Content-Type: application/json" -d '{}'
```

And to check the rules inside the database (newer wins, an equal time keeps the server copy,
one user can't see another's rows): open **SQL editor → New query**, paste
[`tests/smoke.sql`](tests/smoke.sql) and run it. It works in a transaction that is rolled back, so
it leaves nothing behind. The result is one row, `smoke test passed`, or an error naming the check
that failed.

## Limits worth knowing

- **Emails.** Signing in sends no email; only creating the account does (one confirmation). The
  built-in sender allows about 2 emails an hour, which is plenty for that. If you ever need more,
  see "Optional: your own email sender" below.
- **Pausing.** A free project pauses after 7 days without requests. The weekly
  `.github/workflows/keepalive.yml` pings it. GitHub turns scheduled workflows off in a public repo
  after 60 days without commits, so also glance at **Settings → Account → Last synced** in the app.
  If it's old and sync fails, open the Supabase dashboard and press **Restore project** (possible
  for 90 days after pausing). Then re-enable the workflow under **Actions → Keep Supabase awake**.
- **Conflicts.** If the same meal or the same day is changed on two devices before they sync,
  the later change wins as a whole and the other is dropped.

## Optional: your own email sender

Only if 2 emails an hour isn't enough (or you want custom email templates). [Resend](https://resend.com) has a free tier:

1. Create a Resend account, add and verify a domain you own, create an API key.
2. Supabase: **Authentication → Emails → SMTP Settings** → enable custom SMTP:
   host `smtp.resend.com`, port `465`, user `resend`, password = the Resend API key,
   sender = an address on your verified domain.
3. **Authentication → Rate Limits**: raise "emails per hour" to what you need.
