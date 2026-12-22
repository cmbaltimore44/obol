# Setup

Do this once, on a computer. Button names on these sites change occasionally; look for the closest match.

## 1. Supabase

1. Sign up at [supabase.com](https://supabase.com) and create a project. Pick a London or nearby European region. Save the database password in your password manager; Obol never needs it.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql`, and click **Run**. Run it only once.
3. Open **Authentication > Users**, choose **Add user > Create new user**, enter your email and a strong password, and turn on **Auto Confirm User**.
4. Open **Authentication > Sign In / Providers** and turn **off** "Allow new users to sign up". You're now the only person who can have an account.
5. Copy two values from the project's **Connect** dialog or **Project Settings > API Keys**:
   - Project URL, like `https://abcd.supabase.co`
   - Publishable key, starting `sb_publishable_`

**Never use the secret or `service_role` key.** The publishable key is meant to be public; row-level security protects your data.

## 2. Try it locally

```sh
cp .env.example .env     # then paste in the two values
npm install
npm run dev
```

Open the address it prints and sign in. `.env` is ignored by git. Offline reload works only in the built app, not in `npm run dev`.

## 3. Vercel

1. Push this repo to GitHub, with the version you want live on `main`.
2. At [vercel.com](https://vercel.com), choose **Add New > Project** and import the repo. It detects Vite; keep the defaults.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Click **Deploy**. If you change these values later, redeploy, because they're built into the app.

## 4. Your phone

1. Open the Vercel address:
   - **iPhone:** in Safari, tap Share > **Add to Home Screen**.
   - **Android:** in Chrome, tap the menu > **Install app**.
2. Open Obol **from the Home Screen icon** and sign in there. On iPhone, the installed app keeps its data separate from Safari, so use only the icon.
3. Add your cards and budgets.
4. Test it before you fly: turn on airplane mode, close and reopen Obol, add an expense, then turn airplane mode off. It should go from "Offline · 1 pending" to "Synced".

## Good to know

- Sync runs only while Obol is open. Open it on Wi-Fi now and then.
- Supabase can pause free projects after about a week without activity. If sync stops working, restore the project from its dashboard. Your entries stay on the phone and sync afterwards.
- Export a CSV from Settings every few weeks as a backup.
- Forgot your password? Set a new one from the Supabase dashboard, under Authentication > Users.
- Deleting the Home Screen app deletes its local data. Check that it says "Synced" first.
