# DriveFrame

Self-hosted, full-stack client photo & video gallery delivery studio powered by **Node.js**, **PostgreSQL**, **Sharp WebP CDN**, and **Google OAuth 2.0 + Zero-Copy Google Drive Sync**.

Live demo: **https://driveframe.cv**

All studio features are unlocked out of the box with **zero billing/payment tiers** and **zero watermarks**.

---

## Features

- **Public Gallery Showcase (`/`)**: Warm editorial landing page with an interactive Google Drive vs. DriveFrame comparison slider, 3-step workflow, feature grid, live public galleries, FAQ, and auth-aware navigation.
- **Google OAuth 2.0 + Email/Password Auth**: Sign in with Google or local email/password (`scrypt` + `HttpOnly` sessions + CSRF + rate limiting + Forgot/Reset password + profile avatar/email/password management).
- **Zero-Copy Google Drive Sync**: Browse your Google Drive folders natively inside `/editor` or paste any Drive folder link. Photos and videos stream directly through the server CDN without re-uploading.
- **On-the-Fly Sharp Image CDN (`/cdn/media/:id`)**: Negotiates `WebP` (or `AVIF`/`JPEG`), resizes responsive `srcset` widths (`360w`, `640w`, `960w`, `1400w`), caches variants on disk with `ETag` / `304`, and streams HD/4K videos via **HTTP `206 Partial Content`** byte-range requests.
- **Visibility Controls**: Publish galleries as **Public**, **Unlisted**, **Private (Only Me)**, or **Password Protected**, with optional expiration dates.
- **Live Split-Pane Editor (`/editor`)**: Edit gallery titles, themes (`Light`/`Dark`), layouts (`Masonry`/`Grid`/`Justified`), columns, and branding on the left while previewing Desktop & Mobile viewports in real time on the right.
- **Bulk ZIP Downloads & Client Selections**: Clients can filter by `♥ My Favorites`, see photo/video resolution & file size metadata, export CSVs, download full or favorited `.zip` archives, and submit selections with notes.
- **Legal, Support & Custom Domain Pages**: Built-in `/pricing`, `/domains`, `/support`, `/privacy`, and `/terms` routes.

---

## Quick Start (Local Development)

1. **Clone & install**:
   ```powershell
   git clone https://github.com/diretrix-git/driveframe.git
   cd driveframe
   npm install
   cp .env.example .env
   ```

2. **Configure `.env`**:
   Update `DATABASE_URL` in `.env` (works with local PostgreSQL or **Supabase** Session Pooler):
   ```env
   PORT=4173
   PUBLIC_BASE_URL=http://localhost:4173
   DATABASE_URL=postgresql://postgres:your_password@127.0.0.1:5432/driveframe
   ```

3. **Build & start**:
   ```powershell
   npm start
   ```
   - Public home: `http://localhost:4173`
   - Studio Editor: `http://localhost:4173/editor`
   - Health check: `http://localhost:4173/api/health`

---

## Deploying to Railway + Supabase

1. Point `DATABASE_URL` to your Supabase **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require`) for IPv4 compatibility.
2. Set `PUBLIC_BASE_URL=https://driveframe.cv` (or your `.up.railway.app` domain), `APP_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_API_KEY`, and `ADMIN_EMAILS`.
3. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Drive API** and add `https://driveframe.cv/api/auth/google/callback` under **Authorized redirect URIs**.
