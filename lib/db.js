const { Pool } = require("pg");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { ROOT_DIR, DATABASE_URL } = require("./config");
const { encryptText, decryptText } = require("./crypto");

const UPLOADS_DIR = path.join(ROOT_DIR, "uploads");
const CACHE_DIR = path.join(ROOT_DIR, "cache", "cdn");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(path.join(UPLOADS_DIR, "demo"), { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 15,
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL DEFAULT '',
      avatar_url TEXT DEFAULT '',
      google_id TEXT DEFAULT '',
      google_email TEXT DEFAULT '',
      google_access_token_enc TEXT DEFAULT '',
      google_refresh_token_enc TEXT DEFAULT '',
      google_token_expiry BIGINT DEFAULT 0,
      brand_name TEXT DEFAULT '',
      brand_url TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_email TEXT DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_access_token_enc TEXT DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_refresh_token_enc TEXT DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_token_expiry BIGINT DEFAULT 0;

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL DEFAULT '',
      expires_at BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS csrf_token TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      redirect_after TEXT DEFAULT '/editor',
      expires_at BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at BIGINT NOT NULL,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS galleries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      drive_folder_id TEXT DEFAULT '',
      drive_folder_url TEXT DEFAULT '',
      drive_folder_name TEXT DEFAULT '',
      drive_last_synced_at TIMESTAMPTZ,
      cover_item_id TEXT DEFAULT '',
      brand_name TEXT DEFAULT '',
      brand_url TEXT DEFAULT '',
      hide_branding BOOLEAN NOT NULL DEFAULT FALSE,
      layout TEXT NOT NULL DEFAULT 'masonry',
      theme TEXT NOT NULL DEFAULT 'light',
      columns INTEGER NOT NULL DEFAULT 3,
      privacy TEXT NOT NULL DEFAULT 'public',
      password_hash TEXT DEFAULT '',
      expires_at TEXT DEFAULT '',
      allow_downloads BOOLEAN NOT NULL DEFAULT TRUE,
      allow_likes BOOLEAN NOT NULL DEFAULT TRUE,
      allow_bulk_download BOOLEAN NOT NULL DEFAULT TRUE,
      allow_client_selections BOOLEAN NOT NULL DEFAULT TRUE,
      show_filenames BOOLEAN NOT NULL DEFAULT FALSE,
      custom_domain TEXT DEFAULT '',
      is_demo BOOLEAN NOT NULL DEFAULT FALSE,
      views_count INTEGER NOT NULL DEFAULT 0,
      downloads_count INTEGER NOT NULL DEFAULT 0,
      likes_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE galleries ADD COLUMN IF NOT EXISTS drive_folder_name TEXT DEFAULT '';
    ALTER TABLE galleries ADD COLUMN IF NOT EXISTS drive_last_synced_at TIMESTAMPTZ;
    ALTER TABLE galleries ADD COLUMN IF NOT EXISTS allow_bulk_download BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE galleries ADD COLUMN IF NOT EXISTS allow_client_selections BOOLEAN NOT NULL DEFAULT TRUE;

    CREATE TABLE IF NOT EXISTS gallery_items (
      id TEXT PRIMARY KEY,
      gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'image',
      source TEXT NOT NULL DEFAULT 'local',
      drive_file_id TEXT DEFAULT '',
      url TEXT NOT NULL,
      filename TEXT NOT NULL,
      title TEXT DEFAULT '',
      caption TEXT DEFAULT '',
      mime_type TEXT DEFAULT 'image/webp',
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      size_bytes BIGINT NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      likes_count INTEGER NOT NULL DEFAULT 0,
      downloads_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE gallery_items ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'local';
    ALTER TABLE gallery_items ADD COLUMN IF NOT EXISTS drive_file_id TEXT DEFAULT '';
    ALTER TABLE gallery_items ADD COLUMN IF NOT EXISTS width INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE gallery_items ADD COLUMN IF NOT EXISTS height INTEGER NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS idx_gallery_items_gallery_sort
      ON gallery_items (gallery_id, sort_order ASC);
    CREATE INDEX IF NOT EXISTS idx_galleries_user_updated
      ON galleries (user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_analytics_gallery_created
      ON analytics_events (gallery_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_gallery_likes_gallery_visitor
      ON gallery_likes (gallery_id, visitor_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON sessions (expires_at);

    CREATE TABLE IF NOT EXISTS gallery_likes (
      id SERIAL PRIMARY KEY,
      gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL REFERENCES gallery_items(id) ON DELETE CASCADE,
      visitor_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (item_id, visitor_id)
    );

    CREATE TABLE IF NOT EXISTS client_selections (
      id TEXT PRIMARY KEY,
      gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      notes TEXT DEFAULT '',
      item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id SERIAL PRIMARY KEY,
      gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
      item_id TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      visitor_id TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS outbound_emails (
      id TEXT PRIMARY KEY,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      html_body TEXT NOT NULL,
      text_body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      transport_status TEXT NOT NULL DEFAULT 'local_outbox',
      error_msg TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE outbound_emails ADD COLUMN IF NOT EXISTS user_id TEXT DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_outbound_emails_user ON outbound_emails(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_enc TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function getAppSetting(key, envName = "") {
  if (envName && process.env[envName]) {
    return process.env[envName];
  }
  const { rows } = await pool.query(
    "SELECT value_enc FROM app_settings WHERE key = $1",
    [key]
  );
  if (!rows[0] || !rows[0].value_enc) return "";
  return decryptText(rows[0].value_enc);
}

async function setAppSetting(key, plainValue) {
  const enc = plainValue ? encryptText(plainValue) : "";
  await pool.query(
    `INSERT INTO app_settings (key, value_enc, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value_enc = EXCLUDED.value_enc, updated_at = NOW()`,
    [key, enc]
  );
}

async function ensureDemoCropVariant(srcRelPath, variantSlug, idx, forceRegen = false) {
  const outName = `${variantSlug}-${idx}.webp`;
  const outAbs = path.join(UPLOADS_DIR, "demo", outName);
  const outUrl = `/uploads/demo/${outName}`;

  const srcAbs = path.join(ROOT_DIR, srcRelPath.replace(/^\/+/, ""));
  if (!fs.existsSync(srcAbs)) {
    return { url: srcRelPath, width: 1200, height: 800, size_bytes: 150000 };
  }

  if (!forceRegen && fs.existsSync(outAbs)) {
    const meta = await sharp(outAbs).metadata().catch(() => ({}));
    const st = fs.statSync(outAbs);
    return {
      url: outUrl,
      width: meta.width || 1200,
      height: meta.height || 800,
      size_bytes: st.size,
    };
  }

  try {
    const img = sharp(srcAbs);
    const meta = await img.metadata();
    const w = meta.width || 1200;
    const h = meta.height || 800;

    if (idx === 0) {
      // Full-frame crisp showcase copy
      await sharp(srcAbs)
        .webp({ quality: 86 })
        .toFile(outAbs);
    } else if (idx % 3 === 1) {
      // Portrait editorial crop (4:5)
      const targetW = Math.max(320, Math.floor(Math.min(w, h * 0.8) * 0.85));
      const targetH = Math.max(400, Math.min(h, Math.floor(targetW * 1.22)));
      const left = Math.max(0, Math.floor(((w - targetW) * ((idx * 37) % 100)) / 100));
      const top = Math.max(0, Math.floor((h - targetH) / 2));
      await sharp(srcAbs)
        .extract({ left, top, width: Math.min(targetW, w - left), height: Math.min(targetH, h - top) })
        .modulate({ saturation: 1.04, brightness: 1.01 })
        .webp({ quality: 84 })
        .toFile(outAbs);
    } else if (idx % 3 === 2) {
      // Wide cinema crop (16:10)
      const targetW = Math.max(400, Math.floor(w * 0.9));
      const targetH = Math.max(250, Math.min(h, Math.floor(targetW * 0.62)));
      const left = Math.max(0, Math.floor((w - targetW) / 2));
      const top = Math.max(0, Math.floor(((h - targetH) * ((idx * 53) % 100)) / 100));
      await sharp(srcAbs)
        .extract({ left, top, width: Math.min(targetW, w - left), height: Math.min(targetH, h - top) })
        .webp({ quality: 84 })
        .toFile(outAbs);
    } else {
      // Detail square/4:3 crop
      const targetW = Math.max(360, Math.floor(w * 0.72));
      const targetH = Math.max(360, Math.min(h, Math.floor(targetW * 0.92)));
      const left = Math.max(0, Math.floor(((w - targetW) * ((idx * 29) % 100)) / 100));
      const top = Math.max(0, Math.floor(((h - targetH) * ((idx * 41) % 100)) / 100));
      await sharp(srcAbs)
        .extract({ left, top, width: Math.min(targetW, w - left), height: Math.min(targetH, h - top) })
        .webp({ quality: 85 })
        .toFile(outAbs);
    }

    const outMeta = await sharp(outAbs).metadata();
    const st = fs.statSync(outAbs);
    return {
      url: outUrl,
      width: outMeta.width || w,
      height: outMeta.height || h,
      size_bytes: st.size,
    };
  } catch {
    return { url: srcRelPath, width: 1200, height: 800, size_bytes: 150000 };
  }
}

async function seedDemoData() {
  const existingUser = await pool.query(
    "SELECT id FROM users WHERE id = 'user_demo_picspot' OR email IN ('demo@driveframe.local', 'demo@shuttersync.local', 'demo@picspot.local') LIMIT 1"
  );
  const now = new Date().toISOString();

  let demoUserId;
  if (existingUser.rows.length > 0) {
    demoUserId = existingUser.rows[0].id;
    await pool.query(
      "UPDATE users SET email = 'demo@driveframe.local', name = 'DriveFrame Demo Studio', brand_name = 'DriveFrame Studio' WHERE id = $1 AND email IN ('demo@picspot.local', 'demo@shuttersync.local')",
      [demoUserId]
    );
  } else {
    demoUserId = "user_demo_picspot";
    await pool.query(
      `INSERT INTO users (id, email, name, password_hash, brand_name, brand_url, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        demoUserId,
        "demo@driveframe.local",
        "DriveFrame Demo Studio",
        hashPassword("demo1234"),
        "DriveFrame Studio",
        "/#examples",
        now,
      ]
    );
  }
  await pool.query("UPDATE galleries SET brand_url = '/#examples' WHERE brand_url = '/examples'");

  const demos = [
    {
      slug: "colorful-interior-by-polina-kuzovkova",
      title: "Colorful Interior",
      description:
        "Warm architectural light, bold accent furniture, and editorial interior photography curated for client delivery.",
      brand_name: "Polina Kuzovkova",
      sources: [
        { src: "/static/examples/colorful-interior.webp", title: "Living Room Hero" },
        { src: "/static/examples/colorful-interior.webp", title: "Accent Lounge Chair" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Timber Window Light" },
        { src: "/static/examples/colorful-interior.webp", title: "Color Palette Study" },
        { src: "/static/examples/selfcare-details.webp", title: "Ceramic Table Styling" },
        { src: "/static/examples/brunching-in-style.webp", title: "Morning Dining Corner" },
      ],
      views: 148,
    },
    {
      slug: "a-j-wedding-by-ahmed",
      title: "A & J Wedding",
      description:
        "Full wedding gallery highlighting candid moments, ceremony portraits, and golden hour celebrations.",
      brand_name: "Ahmed Photography",
      sources: [
        { src: "/static/examples/a-j-wedding.webp", title: "Vows Under the Arch" },
        { src: "/static/examples/a-j-wedding.webp", title: "Bridal Bouquet Detail" },
        { src: "/static/examples/family.webp", title: "Golden Hour Embrace" },
        { src: "/static/examples/a-j-wedding.webp", title: "First Walk Together" },
        { src: "/static/examples/brunching-in-style.webp", title: "Reception Table Setting" },
        { src: "/static/examples/british-lifestyle.webp", title: "Evening Celebration" },
      ],
      views: 312,
    },
    {
      slug: "bike-trends-by-natalia-blauth",
      title: "Bike Trends",
      description:
        "Dynamic outdoor cycling lookbook shot across coastal roads and city trails.",
      brand_name: "Natalia Blauth",
      sources: [
        { src: "/static/examples/bike-trends.webp", title: "Coastal Sprint" },
        { src: "/static/examples/bike-trends.webp", title: "Frame & Gear Detail" },
        { src: "/static/examples/british-lifestyle.webp", title: "Morning Commute" },
        { src: "/static/examples/bike-trends.webp", title: "Peloton Horizon" },
        { src: "/static/examples/jungle-escape.webp", title: "Trail Elevation" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Rest Stop Cabin" },
      ],
      views: 94,
    },
    {
      slug: "british-lifestyle-by-toa-heftiba",
      title: "British Lifestyle",
      description:
        "Everyday editorial moments, cozy cafes, and timeless street scenes.",
      brand_name: "Toa Heftiba",
      sources: [
        { src: "/static/examples/british-lifestyle.webp", title: "Kensington Morning" },
        { src: "/static/examples/british-lifestyle.webp", title: "Stone Facade Portrait" },
        { src: "/static/examples/brunching-in-style.webp", title: "Espresso & Pastry" },
        { src: "/static/examples/british-lifestyle.webp", title: "Afternoon Stroll" },
        { src: "/static/examples/colorful-interior.webp", title: "Townhouse Parlor" },
        { src: "/static/examples/selfcare-details.webp", title: "Quiet Weekend Ritual" },
      ],
      views: 176,
    },
    {
      slug: "brunching-in-style-by-natalia-blauth",
      title: "Brunching in Style",
      description:
        "Overhead culinary styling, natural morning light, and hospitality campaign selects.",
      brand_name: "Natalia Blauth",
      sources: [
        { src: "/static/examples/brunching-in-style.webp", title: "Sunday Spread" },
        { src: "/static/examples/brunching-in-style.webp", title: "Artisan Plating" },
        { src: "/static/examples/selfcare-details.webp", title: "Linen & Glassware" },
        { src: "/static/examples/brunching-in-style.webp", title: "Pour Over Coffee" },
        { src: "/static/examples/colorful-interior.webp", title: "Sunlit Banquette" },
        { src: "/static/examples/british-lifestyle.webp", title: "Patio Seating" },
      ],
      views: 121,
    },
    {
      slug: "family-by-toa-heftiba",
      title: "Family Session",
      description:
        "Relaxed natural-light family portraits delivered ready for print and sharing.",
      brand_name: "Toa Heftiba",
      sources: [
        { src: "/static/examples/family.webp", title: "Together in the Meadow" },
        { src: "/static/examples/family.webp", title: "Candid Laughter" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Porch Afternoon" },
        { src: "/static/examples/family.webp", title: "Hand in Hand" },
        { src: "/static/examples/a-j-wedding.webp", title: "Generations Portrait" },
        { src: "/static/examples/jungle-escape.webp", title: "Garden Path" },
      ],
      views: 205,
    },
    {
      slug: "jungle-escape-by-polina-kuzovkova",
      title: "Jungle Escape",
      description:
        "Destination adventure and lush botanical textures from a week-long retreat.",
      brand_name: "Polina Kuzovkova",
      sources: [
        { src: "/static/examples/jungle-escape.webp", title: "Emerald Canopy" },
        { src: "/static/examples/jungle-escape.webp", title: "Monstera Dew Detail" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Eco Villa Exterior" },
        { src: "/static/examples/jungle-escape.webp", title: "Misty Ridge" },
        { src: "/static/examples/selfcare-details.webp", title: "Spa Sanctuary" },
        { src: "/static/examples/bike-trends.webp", title: "Island Road" },
      ],
      views: 164,
    },
    {
      slug: "modern-wooden-house-by-polina-kuzovkova",
      title: "Modern Wooden House",
      description:
        "Minimalist timber cabin exterior and warm sunlit interior compositions.",
      brand_name: "Polina Kuzovkova",
      sources: [
        { src: "/static/examples/modern-wooden-house.webp", title: "Nordic Timber Facade" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Cedar Joinery Detail" },
        { src: "/static/examples/colorful-interior.webp", title: "Open Plan Living" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Dusk Courtyard" },
        { src: "/static/examples/selfcare-details.webp", title: "Minimal Bath Suite" },
        { src: "/static/examples/jungle-escape.webp", title: "Forest Backdrop" },
      ],
      views: 139,
    },
    {
      slug: "selfcare-details-by-natalia-blauth",
      title: "Selfcare Details",
      description:
        "Soft neutral product styling, studio textures, and wellness brand imagery.",
      brand_name: "Natalia Blauth",
      sources: [
        { src: "/static/examples/selfcare-details.webp", title: "Botanical Serum Flatlay" },
        { src: "/static/examples/selfcare-details.webp", title: "Stone Tray Texture" },
        { src: "/static/examples/brunching-in-style.webp", title: "Herbal Tea Ritual" },
        { src: "/static/examples/selfcare-details.webp", title: "Apothecary Bottles" },
        { src: "/static/examples/colorful-interior.webp", title: "Warm Studio Corner" },
        { src: "/static/examples/modern-wooden-house.webp", title: "Natural Cedar Surface" },
      ],
      views: 112,
    },
  ];

  const DEMO_ASSET_VERSION = "2026-12-24-editorial-v2";
  const demoVersionFile = path.join(UPLOADS_DIR, "demo", ".version");
  const currentDemoVersion = fs.existsSync(demoVersionFile)
    ? fs.readFileSync(demoVersionFile, "utf8").trim()
    : "";
  const forceDemoRegen = currentDemoVersion !== DEMO_ASSET_VERSION;

  for (const demo of demos) {
    const existing = await pool.query(
      "SELECT id FROM galleries WHERE slug = $1",
      [demo.slug]
    );

    let galleryId;
    if (existing.rows.length > 0) {
      galleryId = existing.rows[0].id;
      // Ensure demo crop files exist on disk (or force-refresh when editorial assets bump)
      for (let i = 0; i < demo.sources.length; i++) {
        const s = demo.sources[i];
        const variant = await ensureDemoCropVariant(s.src, demo.slug, i, forceDemoRegen);
        if (forceDemoRegen) {
          await pool.query(
            "UPDATE gallery_items SET width = $1, height = $2, size_bytes = $3 WHERE gallery_id = $4 AND url = $5",
            [variant.width, variant.height, variant.size_bytes, galleryId, variant.url]
          );
        }
      }
      // Upgrade existing seeded items to distinct Sharp variants if still pointing at shared root webps
      const oldItems = await pool.query(
        "SELECT id, sort_order FROM gallery_items WHERE gallery_id = $1 AND url NOT LIKE '/uploads/%' ORDER BY sort_order ASC",
        [galleryId]
      );
      for (let i = 0; i < oldItems.rows.length && i < demo.sources.length; i++) {
        const s = demo.sources[i];
        const variant = await ensureDemoCropVariant(s.src, demo.slug, i);
        await pool.query(
          "UPDATE gallery_items SET url = $1, title = $2, filename = $3, width = $4, height = $5, size_bytes = $6 WHERE id = $7",
          [
            variant.url,
            s.title,
            `${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`,
            variant.width,
            variant.height,
            variant.size_bytes,
            oldItems.rows[i].id,
          ]
        );
      }
      continue;
    }

    galleryId = `gal_${crypto.randomBytes(6).toString("hex")}`;
    const coverItemId = `item_${crypto.randomBytes(6).toString("hex")}`;

    await pool.query(
      `INSERT INTO galleries (
        id, user_id, slug, title, description, drive_folder_id, drive_folder_url,
        cover_item_id, brand_name, brand_url, hide_branding, layout, theme, columns,
        privacy, allow_downloads, allow_likes, allow_bulk_download, allow_client_selections,
        show_filenames, is_demo, views_count, downloads_count, likes_count, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,'masonry','light',3,'public',true,true,true,true,false,true,$11,0,0,$12,$13)`,
      [
        galleryId,
        demoUserId,
        demo.slug,
        demo.title,
        demo.description,
        "1ZpWqeReEufUMOn2PRNBQp8tmMK834BDJ",
        "https://drive.google.com/drive/folders/1ZpWqeReEufUMOn2PRNBQp8tmMK834BDJ",
        coverItemId,
        demo.brand_name,
        "/#examples",
        demo.views,
        now,
        now,
      ]
    );

    let sumLikes = 0;
    let sumDownloads = 0;
    for (let idx = 0; idx < demo.sources.length; idx++) {
      const s = demo.sources[idx];
      const variant = await ensureDemoCropVariant(s.src, demo.slug, idx);
      const itemId =
        idx === 0 ? coverItemId : `item_${crypto.randomBytes(6).toString("hex")}`;
      const likes = Math.max(2, 12 - idx * 2);
      const dls = Math.max(3, 16 - idx * 2);
      sumLikes += likes;
      sumDownloads += dls;

      await pool.query(
        `INSERT INTO gallery_items (
          id, gallery_id, type, source, url, filename, title, caption, mime_type,
          width, height, size_bytes, sort_order, likes_count, downloads_count, created_at
        ) VALUES ($1,$2,'image','local',$3,$4,$5,$6,'image/webp',$7,$8,$9,$10,$11,$12,$13)`,
        [
          itemId,
          galleryId,
          variant.url,
          `${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`,
          s.title,
          `Shot by ${demo.brand_name}`,
          variant.width,
          variant.height,
          variant.size_bytes,
          idx,
          likes,
          dls,
          now,
        ]
      );
    }

    await pool.query(
      "UPDATE galleries SET likes_count = $1, downloads_count = $2 WHERE id = $3",
      [sumLikes, sumDownloads, galleryId]
    );

    for (let i = 0; i < 6; i++) {
      const ts = new Date(Date.now() - i * 3600 * 1000 * 6).toISOString();
      await pool.query(
        `INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id, created_at)
         VALUES ($1, '', 'view', $2, $3)`,
        [galleryId, `seed_v_${i}`, ts]
      );
    }
  }
  if (forceDemoRegen) {
    fs.mkdirSync(path.dirname(demoVersionFile), { recursive: true });
    fs.writeFileSync(demoVersionFile, DEMO_ASSET_VERSION, "utf8");
  }
}

async function initDb() {
  await initSchema();
  await seedDemoData();
}

module.exports = {
  pool,
  initDb,
  getAppSetting,
  setAppSetting,
  UPLOADS_DIR,
  CACHE_DIR,
  DATABASE_URL,
};
