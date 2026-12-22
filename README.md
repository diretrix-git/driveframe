# DriveFrame

Self-hosted, full-stack client photo gallery delivery studio powered by **Node.js**, **PostgreSQL 16**, **Sharp on-the-fly Image CDN**, and **Google OAuth 2.0 + Zero-Copy Google Drive Sync**.

All studio features are unlocked out of the box with **zero billing/payment tiers** and **zero external redirects**.

---

## Features

- **Google OAuth 2.0 + Email/Password Auth**: Sign in with Google or local email/password (`scrypt` + `HttpOnly` sessions + CSRF + sliding-window rate limiting + Forgot/Reset password emails).
- **Zero-Copy Google Drive Sync**: Browse your Google Drive folders natively inside the Editor (no clunky Google Picker iframe required) or paste any Drive folder link. Photos and videos stream directly through the server CDN without re-uploading.
- **On-the-Fly Sharp Image CDN (`/cdn/media/:id`)**: Auto-negotiates `AVIF`, `WebP`, or `JPEG` from browser `Accept` headers, resizes responsive `srcset` widths (`360w`, `640w`, `960w`, `1400w`, `2048w`), caches variants on disk with `ETag` / `304 Not Modified`, and streams HD/4K videos via **HTTP `206 Partial Content` byte-range requests**.
- **Live Side-by-Side Split-Pane Editor (`/editor`)**: Edit gallery titles, themes (`Light`/`Dark`), layouts (`Masonry`/`Grid`/`Justified`), columns, and branding on the left while previewing changes in real time on the right (with Desktop & Mobile viewport modes).
- **Drag-and-Drop Media Reordering & Streaming Uploads**: Drag cards (or use touch arrow buttons) to reorder photos; upload 300-photo batches or 500MB 4K videos via streaming `multipart/form-data` with live progress bars.
- **Bulk ZIP Downloads & Client Selections**: Visitors can download full galleries or favorites as a streaming `.zip`, filter by `♥ My Favorites`, export CSVs, and submit selections with notes to the photographer (exportable as **Adobe Lightroom filename filter lists**, CSV, or ZIP).
- **Email Delivery & Outbox**: Sends branded HTML emails via **Nodemailer SMTP** (password resets, client gallery invites, client selection alerts) and logs every email in the built-in PostgreSQL **Email Outbox**.

---

## Quick Start on Windows (`D:\Github\driveframe`)

1. **Clone into `D:\Github`**:
   ```powershell
   cd D:\Github
   git clone https://github.com/diretrix-git/driveframe.git
   cd D:\Github\driveframe
   ```

2. **Install dependencies** (Node.js 20+ and PostgreSQL 15+):
   ```powershell
   npm install
   cp .env.example .env
   ```

3. **Configure `.env`**:
   Update `DATABASE_URL` in `.env` to match your local PostgreSQL database, e.g.:
   ```env
   PORT=4173
   DATABASE_URL=postgres://postgres:your_password@127.0.0.1:5432/driveframe
   ```
   *(Create the `driveframe` database once in pgAdmin or `psql -U postgres -c "CREATE DATABASE driveframe;"` — all tables and 9 demo galleries are created automatically on first launch.)*

4. **Start the server**:
   ```powershell
   npm start
   ```
   - Marketing site: `http://localhost:4173`
   - Studio Editor: `http://localhost:4173/editor` (Demo login: `demo@picspot.local` / `demo1234`)
   - Health check: `http://localhost:4173/api/health`

---

## Enabling Google OAuth & Zero-Copy Google Drive Sync

1. Open [Google Cloud Console](https://console.cloud.google.com/), create/select a project, and enable the **Google Drive API**.
2. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Web application).
3. Add Authorized Redirect URI:
   ```text
   http://localhost:4173/api/auth/google/callback
   ```
4. Paste your **Client ID** and **Client Secret** either in `.env` (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) **or** directly inside **`/editor` → Account & Integrations** (stored encrypted with AES-256-GCM in PostgreSQL).
