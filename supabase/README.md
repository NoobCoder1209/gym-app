# Sync with Supabase: one-time setup

The app works without this. When it is set up, you sign in once per device with a 6-digit code
from an email, and your foods, meals, day types and days sync between devices in the background.

Everything here is on the Supabase **free plan**. You never need the `service_role` key, so don't
copy it anywhere.

## 1. Create the account and project

1. Sign up at [supabase.com](https://supabase.com) **with the same email you will sign in to the
   app with**. Supabase's built-in email sender only delivers to members of your Supabase
   organisation, so any other address never gets its code.
2. Create a new project. Any name and region work; pick a region near you. Save the database
   password in your password manager (the app doesn't need it).

## 2. Create the table and functions

1. Open **SQL editor** → **New query**.
2. Paste the whole of [`migrations/0001_records.sql`](migrations/0001_records.sql) and press **Run**.
   It should finish with "Success. No rows returned".

## 3. Sign-in by email code

1. **Authentication → Sign In / Providers → Email**: enabled, with **Confirm email** on.
2. **Authentication → Emails → Templates**. Edit **both** of these templates:
   - **Confirm signup** (used for the very first sign-in, which creates your account)
   - **Magic Link** (used for every sign-in after that)

   Replace each body with a code, and no link:

   ```html
   <h2>Your Gym sign-in code</h2>
   <p>Enter this code in the app:</p>
   <p style="font-size:28px;font-weight:700;letter-spacing:4px">{{ .Token }}</p>
   <p>It expires in an hour. If you didn't ask for it, ignore this email.</p>
   ```

   Why no link: on an iPhone a link opens Safari, and Safari's storage is separate from the
   home-screen app, so a link would sign in Safari, not the app.
3. **Authentication → URL Configuration → Site URL**: `https://noobcoder1209.github.io/gym-app/`.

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

## 5. Sign in, then lock sign-ups

1. On the phone: **Settings → Account** → your email → **Send code** → type the code.
2. After your first successful sign-in, turn off **Authentication → Sign In / Providers →
   "Allow new users to sign up"**. Your account keeps working; nobody else can create one.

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

- **Emails.** The built-in sender allows only a few emails per hour (about 2). Signing in on the
  phone and on a laptop uses 2. The app waits 60 s before it lets you ask for another code, and
  never re-sends by itself. If you need more, see "Optional: your own email sender" below.
- **Pausing.** A free project pauses after 7 days without requests. The weekly
  `.github/workflows/keepalive.yml` pings it. GitHub turns scheduled workflows off in a public repo
  after 60 days without commits, so also glance at **Settings → Account → Last synced** in the app.
  If it's old and sync fails, open the Supabase dashboard and press **Restore project** (possible
  for 90 days after pausing). Then re-enable the workflow under **Actions → Keep Supabase awake**.
- **Conflicts.** If the same meal or the same day is changed on two devices before they sync,
  the later change wins as a whole and the other is dropped.

## Optional: your own email sender

Only if 2 emails an hour isn't enough. [Resend](https://resend.com) has a free tier:

1. Create a Resend account, add and verify a domain you own, create an API key.
2. Supabase: **Authentication → Emails → SMTP Settings** → enable custom SMTP:
   host `smtp.resend.com`, port `465`, user `resend`, password = the Resend API key,
   sender = an address on your verified domain.
3. **Authentication → Rate Limits**: raise "emails per hour" to what you need.
