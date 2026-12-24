# DriveFrame

**Turn Google Drive folders into client-ready photo & video galleries.**  
Self-hosted, full-stack client gallery delivery studio powered by **Node.js**, **React**, **PostgreSQL**, **Sharp WebP CDN**, and **Google OAuth 2.0 + Zero-Copy Google Drive Sync**.

🌐 **Live Website:** [https://driveframe.cv](https://driveframe.cv)

All studio features are unlocked out of the box with **zero billing tiers** and **zero watermarks**.

---

## Preview & Snapshots

### Landing Page & Interactive Drive Comparison Slider
![DriveFrame Landing Page](docs/screenshots/home-hero.png)

### Live Split-Pane Studio Editor
![DriveFrame Studio Editor](docs/screenshots/studio-editor.png)

### Client Gallery Delivery (Desktop & Mobile)
<table>
  <tr>
    <td width="72%">
      <img src="docs/screenshots/client-gallery.png" alt="DriveFrame Client Gallery Desktop" />
    </td>
    <td width="28%">
      <img src="docs/screenshots/mobile-gallery.png" alt="DriveFrame Client Gallery Mobile" />
    </td>
  </tr>
</table>

---

## Key Features

- **Zero-Copy Google Drive Sync**: Browse your Google Drive folders natively inside `/editor` or paste any Drive folder link. Originals stay in Google Drive—no duplicate storage or re-uploading required.
- **On-the-Fly Sharp Image CDN (`/cdn/media/:id`)**: Negotiates `WebP` (or `AVIF`/`JPEG`), generates responsive `srcset` widths (`360w`, `640w`, `960w`, `1400w`), caches variants on disk with `ETag` / `304`, and streams HD/4K videos via **HTTP `206 Partial Content`** byte-range requests.
- **Live Split-Pane Studio Editor (`/editor`)**: Edit gallery titles, themes (`Light` / `Dark`), layouts (`Masonry` / `Grid` / `Justified`), column counts, cover photos, and studio branding while previewing Desktop and Mobile viewports side by side.
- **Client Favorites & Selection Notes**: Clients can heart their favorite shots, filter by `♥ My Favorites`, inspect photo/video resolution & file size metadata, export CSVs, and submit album or retouching notes directly to your studio.
- **One-Click Bulk ZIP Downloads**: Stream full galleries or favorited picks as clean `.zip` archives—including both uploaded and Drive/URL media.
- **Flexible Privacy & Access Control**: Publish galleries as **Public**, **Unlisted**, **Private (Only Me)**, or **Password Protected**, with optional expiration dates.
- **Authentication & Studio Profiles**: Sign in with **Google OAuth 2.0** or local email/password (`scrypt` + `HttpOnly` sessions + CSRF protection + rate limiting + Forgot/Reset password + Studio Avatar/Email/Password management).
- **Production Pages**: Built-in `/pricing`, `/domains`, `/support`, `/privacy`, and `/terms` routes.

---

## Tech Stack

- **Frontend:** React 19, Vite, Custom Editorial CSS
- **Backend:** Node.js (`http` server + REST API), Sharp (image processing & WebP/AVIF CDN), Archiver / streaming ZIP
- **Database:** PostgreSQL (`pg` / Supabase Session Pooler)
- **Integrations:** Google OAuth 2.0, Google Drive API v3, optional SMTP email notifications
- **Hosting:** Railway + Custom Domain (`driveframe.cv`)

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
   - Public Home: `http://localhost:4173`
   - Studio Editor: `http://localhost:4173/editor`
   - Health Check: `http://localhost:4173/api/health`

---

## Deploying to Railway + Supabase

1. Point `DATABASE_URL` to your Supabase **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require`) for IPv4 compatibility.
2. Set environment variables in Railway:
   - `PUBLIC_BASE_URL=https://driveframe.cv`
   - `APP_SECRET` (random 32+ char secret)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_API_KEY`
   - `ADMIN_EMAILS` (comma-separated admin emails)
3. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Drive API** and add `https://driveframe.cv/api/auth/google/callback` under **Authorized redirect URIs**.
