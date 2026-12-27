const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const sharp = require("sharp");
const { getPublicBaseUrl } = require("./config");
const { decryptText } = require("./crypto");
const { pool, getAppSetting, setAppSetting, UPLOADS_DIR } = require("./db");
const {
  checkRateLimit,
  isLoopbackRequest,
  verifySameOriginOrCsrf,
} = require("./security");
const {
  escHtml,
  stripCrlf,
  getSmtpConfig,
  sendMail,
  sendPasswordResetEmail,
  sendGalleryInviteEmail,
  sendClientSelectionEmail,
} = require("./mailer");
const {
  MAX_PASSWORD_LENGTH,
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  revokeUserSessions,
  getCurrentSession,
  getCurrentUser,
  getOrCreateVisitorId,
  isGalleryUnlocked,
  unlockGallery,
  createPasswordResetToken,
  consumePasswordResetToken,
  getGoogleOAuthConfig,
  buildGoogleOAuthUrl,
  handleGoogleOAuthCallback,
  disconnectGoogleAccount,
} = require("./auth");
const {
  extractDriveFolderId,
  listUserDriveFolders,
  syncGalleryWithDriveFolder,
  fetchDriveMediaResponse,
} = require("./drive");
const { ensureSourceFileForItem, resolveLocalFilePath } = require("./cdn");
const {
  parseMultipartUploads,
  validateUploadedMedia,
  ALLOWED_EXT_BY_MIME,
} = require("./multipart");
const { streamItemsAsZip, assertSafeExternalUrl } = require("./zip");

const MAX_JSON_BYTES = 25 * 1024 * 1024;

function sendJson(req, res, status, data) {
  const raw = Buffer.from(JSON.stringify(data), "utf8");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
  };

  const acceptEnc = String(req.headers["accept-encoding"] || "");
  if (raw.length > 1024) {
    if (acceptEnc.includes("br")) {
      const compressed = zlib.brotliCompressSync(raw, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      });
      headers["Content-Encoding"] = "br";
      headers["Content-Length"] = compressed.length;
      res.writeHead(status, headers);
      res.end(compressed);
      return;
    }
    if (acceptEnc.includes("gzip")) {
      const compressed = zlib.gzipSync(raw);
      headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = compressed.length;
      res.writeHead(status, headers);
      res.end(compressed);
      return;
    }
  }

  headers["Content-Length"] = raw.length;
  res.writeHead(status, headers);
  res.end(raw);
}

function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error("JSON payload too large.");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const err = new Error("Invalid JSON body.");
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function safeDecodeParam(raw) {
  try {
    return decodeURIComponent(String(raw || ""));
  } catch {
    const err = new Error("Invalid URL encoding.");
    err.statusCode = 400;
    throw err;
  }
}

function isValidEmail(email) {
  const s = String(email || "").trim();
  if (!s || s.length > 254) return false;
  if (/[\r\n,\s]/.test(s)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

function isSafeHttpOrRelativeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return true;
  if (s.length > 500) return false;
  if (s.startsWith("/")) {
    return !s.startsWith("//") && !s.startsWith("/\\") && !/[\r\n\s]/.test(s);
  }
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isSafeAvatarUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return true;
  if (s.length > 500) return false;
  if (/^\/uploads\/avatars\/[a-zA-Z0-9_.-]+\.(?:webp|png|jpe?g|gif)$/i.test(s)) {
    return true;
  }
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isDemoLoginAllowed(req) {
  if (process.env.ALLOW_DEMO_LOGIN === "true") return true;
  return process.env.NODE_ENV !== "production" && isLoopbackRequest(req);
}

function slugify(str) {
  return (
    String(str || "gallery")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "gallery"
  );
}

async function uniqueSlug(base) {
  const candidate = slugify(base);
  const exists = await pool.query("SELECT id FROM galleries WHERE slug = $1", [
    candidate,
  ]);
  if (exists.rows.length === 0) return candidate;
  for (let i = 0; i < 20; i++) {
    const attempt = `${candidate}-${crypto.randomBytes(2).toString("hex")}`;
    const r = await pool.query("SELECT id FROM galleries WHERE slug = $1", [
      attempt,
    ]);
    if (r.rows.length === 0) return attempt;
  }
  return `${candidate}-${Date.now()}`;
}

function serializeGallery(row, { includePrivate = false } = {}) {
  const out = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description || "",
    drive_folder_id: row.drive_folder_id || "",
    drive_folder_url: row.drive_folder_url || "",
    drive_folder_name: row.drive_folder_name || "",
    drive_last_synced_at: row.drive_last_synced_at || null,
    cover_item_id: row.cover_item_id || "",
    brand_name: row.brand_name || "",
    brand_url: row.brand_url || "",
    hide_branding: Boolean(row.hide_branding),
    layout: row.layout || "masonry",
    theme: row.theme || "light",
    columns: Number(row.columns) || 3,
    privacy: row.privacy || "public",
    has_password: Boolean(row.password_hash),
    expires_at: row.expires_at || "",
    allow_downloads: Boolean(row.allow_downloads),
    allow_likes: Boolean(row.allow_likes),
    allow_bulk_download:
      row.allow_bulk_download !== undefined
        ? Boolean(row.allow_bulk_download)
        : true,
    allow_client_selections:
      row.allow_client_selections !== undefined
        ? Boolean(row.allow_client_selections)
        : true,
    show_filenames: Boolean(row.show_filenames),
    is_demo: Boolean(row.is_demo),
    views_count: Number(row.views_count) || 0,
    downloads_count: Number(row.downloads_count) || 0,
    likes_count: Number(row.likes_count) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (includePrivate) out.user_id = row.user_id;
  return out;
}

function serializeItem(item, { includeInternal = false } = {}) {
  const isExternalEmbed =
    item.source === "external" ||
    (item.type === "video" && /^https?:\/\//i.test(item.url));
  const cdnBase = isExternalEmbed ? item.url : `/cdn/media/${item.id}`;
  const out = {
    ...item,
    size_bytes: Number(item.size_bytes) || 0,
    width: Number(item.width) || 0,
    height: Number(item.height) || 0,
    cdn_url: cdnBase,
  };
  if (!includeInternal && item.source !== "external") {
    out.url = cdnBase;
    out.drive_file_id = "";
  }
  return out;
}

function isExpired(gallery) {
  if (!gallery.expires_at) return false;
  const ts = Date.parse(gallery.expires_at);
  return !Number.isNaN(ts) && ts < Date.now();
}

async function saveDataUrlUpload(dataUrl, originalName = "upload") {
  const m = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!m) throw new Error("Invalid file data URL.");
  const mime = m[1].toLowerCase();
  const ext = ALLOWED_EXT_BY_MIME[mime];
  if (!ext) throw new Error(`Unsupported file type: ${mime}`);
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length) throw new Error("Empty file upload.");
  const filename = `${crypto.randomUUID()}${ext}`;
  const absPath = path.join(UPLOADS_DIR, filename);
  await fs.promises.writeFile(absPath, buf);

  let width = 0;
  let height = 0;
  const isVideo = mime.startsWith("video/");
  try {
    const dims = await validateUploadedMedia(absPath, mime);
    width = dims.width;
    height = dims.height;
  } catch (err) {
    try { fs.unlinkSync(absPath); } catch {}
    err.statusCode = 400;
    throw err;
  }

  const safeOrig = path
    .basename(String(originalName || filename))
    .replace(/[^a-zA-Z0-9._-]/g, "_");

  return {
    url: `/uploads/${filename}`,
    filename: safeOrig || filename,
    mime_type: mime,
    type: isVideo ? "video" : "image",
    size_bytes: buf.length,
    width,
    height,
  };
}

function isStudioAdmin(user) {
  // Integration credentials (Google OAuth, SMTP) are server-wide, so only emails
  // explicitly listed in ADMIN_EMAILS may view or modify them.
  const adminEmails = String(process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (adminEmails.length === 0) return false;
  return adminEmails.includes(String(user.email || "").toLowerCase());
}

async function requireUser(req, res) {
  const sess = await getCurrentSession(req);
  if (!sess) {
    sendJson(req, res, 401, { error: "Authentication required." });
    return null;
  }
  if (!verifySameOriginOrCsrf(req, sess.csrfToken)) {
    sendJson(req, res, 403, { error: "CSRF validation failed." });
    return null;
  }
  Object.defineProperty(sess.user, "_sessionTokenHash", {
    value: sess.sessionTokenHash,
    enumerable: false,
  });
  return sess.user;
}

async function getOwnedGallery(galleryId, userId) {
  const { rows } = await pool.query(
    "SELECT * FROM galleries WHERE id = $1 AND user_id = $2",
    [galleryId, userId]
  );
  return rows[0] || null;
}

async function attachGallerySummary(row) {
  let coverItemId = row.cover_item_id || "";
  if (coverItemId) {
    const c = await pool.query("SELECT id FROM gallery_items WHERE id = $1", [
      coverItemId,
    ]);
    if (!c.rows[0]) coverItemId = "";
  }
  if (!coverItemId) {
    const c = await pool.query(
      "SELECT id FROM gallery_items WHERE gallery_id = $1 AND type = 'image' ORDER BY sort_order ASC LIMIT 1",
      [row.id]
    );
    if (c.rows[0]) coverItemId = c.rows[0].id;
  }
  const cnt = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM gallery_items WHERE gallery_id = $1",
    [row.id]
  );
  const selCnt = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM client_selections WHERE gallery_id = $1",
    [row.id]
  );
  return {
    ...serializeGallery(row, { includePrivate: true }),
    cover_url: coverItemId
      ? `/cdn/media/${coverItemId}?w=640`
      : "/static/examples/driveframe-demo.webp",
    items_count: cnt.rows[0]?.cnt || 0,
    selections_count: selCnt.rows[0]?.cnt || 0,
  };
}

async function handleApi(req, res, pathname, urlObj) {
  const method = (req.method || "GET").toUpperCase();

  try {
    // ─── Health Check ────────────────────────────────────────
    if (pathname === "/api/health" && method === "GET") {
      await pool.query("SELECT 1");
      return sendJson(req, res, 200, {
        status: "ok",
        database: "postgresql",
        uptime_sec: Math.round(process.uptime()),
      });
    }

    // ─── Auth & Google OAuth & Password Reset ────────────────
    if (pathname === "/api/auth/me" && method === "GET") {
      const sess = await getCurrentSession(req);
      const googleCfg = await getGoogleOAuthConfig(req);
      return sendJson(req, res, 200, {
        user: sess ? sess.user : null,
        csrf_token: sess ? sess.csrfToken : "",
        google_oauth: {
          configured: googleCfg.configured,
          redirect_uri: googleCfg.redirectUri,
        },
      });
    }

    if (pathname === "/api/auth/google" && method === "GET") {
      try {
        const redirectAfter = urlObj.searchParams.get("redirect") || "/editor";
        const authUrl = await buildGoogleOAuthUrl(req, { redirectAfter });
        res.writeHead(302, { Location: authUrl });
        res.end();
      } catch (err) {
        res.writeHead(302, {
          Location: `/editor?oauth_error=${encodeURIComponent(err.message)}`,
        });
        res.end();
      }
      return;
    }

    if (pathname === "/api/auth/google/callback" && method === "GET") {
      await handleGoogleOAuthCallback(req, res, urlObj);
      return;
    }

    if (pathname === "/api/auth/google/disconnect" && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      await disconnectGoogleAccount(user.id);
      return sendJson(req, res, 200, { ok: true });
    }

    if (pathname === "/api/auth/register" && method === "POST") {
      if (!checkRateLimit(req, res, "auth_register", 10, 60_000)) return;
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.name || "").trim().slice(0, 120) || email.split("@")[0];
      const password = String(body.password || "");

      if (!isValidEmail(email)) {
        return sendJson(req, res, 400, { error: "Please enter a valid email." });
      }
      if (password.length < 6 || password.length > MAX_PASSWORD_LENGTH) {
        return sendJson(req, res, 400, {
          error: `Password must be between 6 and ${MAX_PASSWORD_LENGTH} characters.`,
        });
      }

      const existing = await pool.query(
        "SELECT id FROM users WHERE email = $1",
        [email]
      );
      if (existing.rows.length > 0) {
        return sendJson(req, res, 409, {
          error: "An account with this email already exists.",
        });
      }

      const id = `user_${crypto.randomBytes(6).toString("hex")}`;
      await pool.query(
        `INSERT INTO users (id, email, name, password_hash, brand_name, brand_url)
         VALUES ($1, $2, $3, $4, $5, '')`,
        [id, email, name, hashPassword(password), name]
      );

      const { csrfToken } = await createSession(id, req, res);
      const userRow = (
        await pool.query(
          `SELECT id, email, name, avatar_url, google_id, google_email,
                  (password_hash != '') AS has_password,
                  FALSE AS google_drive_connected,
                  brand_name, brand_url, created_at
           FROM users WHERE id = $1`,
          [id]
        )
      ).rows[0];
      return sendJson(req, res, 201, { user: userRow, csrf_token: csrfToken });
    }

    if (pathname === "/api/auth/login" && method === "POST") {
      if (!checkRateLimit(req, res, "auth_login", 12, 60_000)) return;
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");

      const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [
        email,
      ]);
      const row = rows[0];
      if (row && row.id === "user_demo_picspot" && !isDemoLoginAllowed(req)) {
        return sendJson(req, res, 403, {
          error: "Demo account sign-in is disabled outside local development.",
        });
      }
      if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
        return sendJson(req, res, 401, { error: "Invalid email or password." });
      }

      const { csrfToken } = await createSession(row.id, req, res);
      return sendJson(req, res, 200, {
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          avatar_url: row.avatar_url || "",
          google_id: row.google_id || "",
          google_email: row.google_email || "",
          has_password: Boolean(row.password_hash),
          google_drive_connected: Boolean(
            decryptText(row.google_access_token_enc) ||
              decryptText(row.google_refresh_token_enc)
          ),
          brand_name: row.brand_name || "",
          brand_url: row.brand_url || "",
          created_at: row.created_at,
        },
        csrf_token: csrfToken,
      });
    }

    if (pathname === "/api/auth/logout" && method === "POST") {
      const sess = await getCurrentSession(req);
      if (sess && !verifySameOriginOrCsrf(req, sess.csrfToken)) {
        return sendJson(req, res, 403, { error: "CSRF validation failed." });
      }
      await destroySession(req, res);
      return sendJson(req, res, 200, { ok: true });
    }

    if (pathname === "/api/auth/forgot-password" && method === "POST") {
      if (!checkRateLimit(req, res, "forgot_pw", 6, 60_000)) return;
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (!isValidEmail(email)) {
        return sendJson(req, res, 400, { error: "Please enter a valid email." });
      }

      const { rows } = await pool.query(
        "SELECT id, email, name FROM users WHERE email = $1",
        [email]
      );
      let resetPreviewUrl = "";
      let deliveryStatus = "queued";
      if (
        rows[0] &&
        !(rows[0].id === "user_demo_picspot" && !isDemoLoginAllowed(req))
      ) {
        const rawToken = await createPasswordResetToken(rows[0].id);
        const resetUrl = `${getPublicBaseUrl(req)}/editor?reset_token=${encodeURIComponent(rawToken)}`;
        const mailRes = await sendPasswordResetEmail({
          userId: rows[0].id,
          to: rows[0].email,
          name: rows[0].name,
          resetUrl,
        });
        deliveryStatus = mailRes.status;
        if (
          !mailRes.smtp_configured &&
          process.env.ALLOW_LOCAL_RESET_LINK === "true" &&
          isLoopbackRequest(req)
        ) {
          resetPreviewUrl = resetUrl;
        }
      }

      return sendJson(req, res, 200, {
        ok: true,
        delivery_status: deliveryStatus,
        local_reset_url: resetPreviewUrl,
        message: resetPreviewUrl
          ? "Password reset email saved to local Outbox (SMTP not configured yet — direct reset link provided below)."
          : "If an account exists for that email, a password reset link has been sent.",
      });
    }

    if (pathname === "/api/auth/reset-password" && method === "POST") {
      if (!checkRateLimit(req, res, "reset_pw", 8, 60_000)) return;
      const body = await readJsonBody(req);
      const token = String(body.token || "").trim();
      const password = String(body.password || "");
      if (!token) {
        return sendJson(req, res, 400, { error: "Missing reset token." });
      }
      if (password.length < 6 || password.length > MAX_PASSWORD_LENGTH) {
        return sendJson(req, res, 400, {
          error: `New password must be between 6 and ${MAX_PASSWORD_LENGTH} characters.`,
        });
      }
      const userId = await consumePasswordResetToken(token, password);
      if (!userId) {
        return sendJson(req, res, 400, {
          error: "Reset link is invalid or has expired.",
        });
      }
      const { csrfToken } = await createSession(userId, req, res);
      const { rows } = await pool.query(
        `SELECT id, email, name, avatar_url, google_id, google_email,
                (password_hash != '') AS has_password,
                (google_refresh_token_enc != '' OR google_access_token_enc != '') AS google_drive_connected,
                brand_name, brand_url, created_at
         FROM users WHERE id = $1`,
        [userId]
      );
      return sendJson(req, res, 200, {
        ok: true,
        user: rows[0],
        csrf_token: csrfToken,
      });
    }

    if (pathname === "/api/auth/profile" && method === "PATCH") {
      const user = await requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const { rows: fullRows } = await pool.query(
        "SELECT * FROM users WHERE id = $1",
        [user.id]
      );
      const cur = fullRows[0];
      if (!cur) return sendJson(req, res, 404, { error: "User not found." });

      const name = String(body.name ?? cur.name).trim().slice(0, 120) || cur.name;
      const brandName = String(body.brand_name ?? cur.brand_name ?? "")
        .trim()
        .slice(0, 120);
      const brandUrl = String(body.brand_url ?? cur.brand_url ?? "").trim();
      if (!isSafeHttpOrRelativeUrl(brandUrl)) {
        return sendJson(req, res, 400, {
          error: "Please enter a valid http(s) or relative brand website URL.",
        });
      }
      const avatarUrl =
        body.avatar_url !== undefined
          ? String(body.avatar_url || "").trim().slice(0, 500)
          : cur.avatar_url || "";
      if (!isSafeAvatarUrl(avatarUrl)) {
        return sendJson(req, res, 400, {
          error: "Please enter a valid http(s) avatar image URL or upload a file.",
        });
      }

      let nextEmail = cur.email;
      if (body.email !== undefined) {
        const requestedEmail = String(body.email || "").trim().toLowerCase();
        if (requestedEmail && requestedEmail !== cur.email) {
          if (cur.google_id) {
            return sendJson(req, res, 400, {
              error: "Email cannot be changed for Google-linked accounts.",
            });
          }
          if (!isValidEmail(requestedEmail)) {
            return sendJson(req, res, 400, { error: "Please enter a valid email address." });
          }
          if (
            cur.password_hash &&
            !verifyPassword(String(body.current_password || ""), cur.password_hash)
          ) {
            return sendJson(req, res, 400, {
              error: "Current password is required to change your email.",
            });
          }
          const dup = await pool.query(
            "SELECT id FROM users WHERE email = $1 AND id != $2",
            [requestedEmail, user.id]
          );
          if (dup.rows.length > 0) {
            return sendJson(req, res, 409, { error: "Email is already in use." });
          }
          nextEmail = requestedEmail;
        }
      }

      let nextPwHash = cur.password_hash || "";
      let passwordChanged = false;
      if (body.new_password) {
        const newPw = String(body.new_password);
        if (newPw.length < 6 || newPw.length > MAX_PASSWORD_LENGTH) {
          return sendJson(req, res, 400, {
            error: `New password must be between 6 and ${MAX_PASSWORD_LENGTH} characters.`,
          });
        }
        if (cur.password_hash) {
          if (!verifyPassword(String(body.current_password || ""), cur.password_hash)) {
            return sendJson(req, res, 400, {
              error: "Current password is incorrect.",
            });
          }
        }
        nextPwHash = hashPassword(newPw);
        passwordChanged = true;
      }

      await pool.query(
        "UPDATE users SET name = $1, brand_name = $2, brand_url = $3, avatar_url = $4, email = $5, password_hash = $6 WHERE id = $7",
        [name, brandName, brandUrl, avatarUrl, nextEmail, nextPwHash, user.id]
      );
      if (passwordChanged) {
        await revokeUserSessions(user.id, user._sessionTokenHash || "");
      }
      const { rows } = await pool.query(
        `SELECT id, email, name, avatar_url, google_id, google_email,
                (password_hash != '') AS has_password,
                google_access_token_enc, google_refresh_token_enc,
                brand_name, brand_url, created_at
         FROM users WHERE id = $1`,
        [user.id]
      );
      const updated = rows[0];
      updated.google_drive_connected = Boolean(
        decryptText(updated.google_access_token_enc) ||
          decryptText(updated.google_refresh_token_enc)
      );
      delete updated.google_access_token_enc;
      delete updated.google_refresh_token_enc;
      return sendJson(req, res, 200, { user: updated });
    }

    if (pathname === "/api/auth/avatar" && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (!checkRateLimit(req, res, "avatar_upload", 10, 60_000)) return;
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const dataUrl = String(body.data_url || "").trim();
      const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
      if (!m) {
        return sendJson(req, res, 400, {
          error: "Please select a valid PNG, JPEG, WebP, or GIF image.",
        });
      }
      const buf = Buffer.from(m[2], "base64");
      if (!buf.length || buf.length > 4 * 1024 * 1024) {
        return sendJson(req, res, 400, {
          error: "Avatar image must be under 4 MB.",
        });
      }
      const avatarDir = path.join(UPLOADS_DIR, "avatars");
      fs.mkdirSync(avatarDir, { recursive: true });
      const fileName = `${crypto.randomUUID()}.webp`;
      const outPath = path.join(avatarDir, fileName);
      await sharp(buf)
        .rotate()
        .resize(256, 256, { fit: "cover" })
        .webp({ quality: 86 })
        .toFile(outPath);

      const oldAvatar = String(user.avatar_url || "");
      const avatarUrl = `/uploads/avatars/${fileName}`;
      await pool.query("UPDATE users SET avatar_url = $1 WHERE id = $2", [
        avatarUrl,
        user.id,
      ]);
      if (oldAvatar.startsWith("/uploads/avatars/")) {
        const oldPath = path.resolve(avatarDir, path.basename(oldAvatar));
        if (oldPath.startsWith(avatarDir + path.sep) && oldPath !== outPath) {
          try { fs.unlinkSync(oldPath); } catch {}
        }
      }
      const { rows } = await pool.query(
        `SELECT id, email, name, avatar_url, google_id,
                (password_hash != '') AS has_password,
                google_access_token_enc, google_refresh_token_enc,
                brand_name, brand_url, created_at
         FROM users WHERE id = $1`,
        [user.id]
      );
      const updated = rows[0];
      updated.google_drive_connected = Boolean(
        decryptText(updated.google_access_token_enc) ||
          decryptText(updated.google_refresh_token_enc)
      );
      delete updated.google_access_token_enc;
      delete updated.google_refresh_token_enc;
      return sendJson(req, res, 200, { ok: true, avatar_url: avatarUrl, user: updated });
    }

    // ─── Integrations & Email Outbox ─────────────────────────
    if (pathname === "/api/integrations" && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const googleCfg = await getGoogleOAuthConfig(req);
      const driveApiKey = await getAppSetting(
        "google_drive_api_key",
        "GOOGLE_DRIVE_API_KEY"
      );
      const smtp = await getSmtpConfig();
      const canManage = isStudioAdmin(user);
      return sendJson(req, res, 200, {
        can_manage: canManage,
        google: {
          configured: googleCfg.configured,
          client_id: canManage ? googleCfg.clientId || "" : "",
          has_client_secret: Boolean(googleCfg.clientSecret),
          has_drive_api_key: Boolean(driveApiKey),
          redirect_uri: googleCfg.redirectUri,
        },
        smtp: {
          configured: Boolean(smtp.host),
          host: canManage ? smtp.host || "" : "",
          port: smtp.port || 587,
          secure: Boolean(smtp.secure),
          user: canManage ? smtp.user || "" : "",
          has_pass: Boolean(smtp.pass),
          from: canManage ? smtp.from || "" : "",
        },
      });
    }

    if (pathname === "/api/integrations" && method === "PATCH") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (!isStudioAdmin(user)) {
        return sendJson(req, res, 403, {
          error: "Only the studio admin can change server integration settings.",
        });
      }
      const body = await readJsonBody(req);
      const allowedKeys = [
        "google_client_id",
        "google_client_secret",
        "google_drive_api_key",
        "smtp_host",
        "smtp_port",
        "smtp_secure",
        "smtp_user",
        "smtp_pass",
        "smtp_from",
      ];
      for (const k of allowedKeys) {
        if (body[k] !== undefined) {
          await setAppSetting(k, String(body[k]).trim());
        }
      }
      const googleCfg = await getGoogleOAuthConfig(req);
      const smtp = await getSmtpConfig();
      return sendJson(req, res, 200, {
        ok: true,
        google_configured: googleCfg.configured,
        smtp_configured: Boolean(smtp.host),
      });
    }

    if (pathname === "/api/emails/outbox" && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const { rows } = await pool.query(
        "SELECT id, to_email, subject, html_body, text_body, category, transport_status, error_msg, created_at FROM outbound_emails WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30",
        [user.id]
      );
      return sendJson(req, res, 200, { emails: rows });
    }

    // ─── Google Drive Folder Browser ─────────────────────────
    if (pathname === "/api/drive/folders" && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const query = urlObj.searchParams.get("q") || "";
      const parentId = urlObj.searchParams.get("parent") || "";
      const folders = await listUserDriveFolders(
        user.id,
        { query, parentId },
        req
      );
      return sendJson(req, res, 200, { folders });
    }

    // ─── Galleries CRUD ──────────────────────────────────────
    if (pathname === "/api/galleries" && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const { rows } = await pool.query(
        "SELECT * FROM galleries WHERE user_id = $1 ORDER BY updated_at DESC",
        [user.id]
      );
      const summaries = await Promise.all(rows.map(attachGallerySummary));
      return sendJson(req, res, 200, { galleries: summaries });
    }

    if (pathname === "/api/galleries" && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const title = String(body.title || "").trim().slice(0, 160) || "Untitled Gallery";
      const slug = await uniqueSlug(body.slug || title);
      const rawDriveInput = String(
        body.drive_folder_url || body.drive_folder_id || ""
      ).trim();
      const driveFolderId = extractDriveFolderId(rawDriveInput);
      if (rawDriveInput && !driveFolderId) {
        return sendJson(req, res, 400, {
          error: "Please enter a valid Google Drive folder link or ID.",
        });
      }
      const brandUrl = String(body.brand_url || user.brand_url || "").trim();
      if (!isSafeHttpOrRelativeUrl(brandUrl)) {
        return sendJson(req, res, 400, {
          error: "Please enter a valid http(s) or relative brand website URL.",
        });
      }
      const driveFolderUrl = driveFolderId
        ? `https://drive.google.com/drive/folders/${driveFolderId}`
        : "";
      const privacy = ["public", "unlisted", "private", "password"].includes(
        body.privacy
      )
        ? body.privacy
        : "public";
      let passwordHash = "";
      if (privacy === "password" && body.password) {
        const rawPw = String(body.password);
        if (rawPw.length > MAX_PASSWORD_LENGTH) {
          return sendJson(req, res, 400, {
            error: `Gallery password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
          });
        }
        passwordHash = hashPassword(rawPw);
      }
      const id = `gal_${crypto.randomBytes(6).toString("hex")}`;

      await pool.query(
        `INSERT INTO galleries (
          id, user_id, slug, title, description, drive_folder_id, drive_folder_url,
          brand_name, brand_url, privacy, password_hash
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          user.id,
          slug,
          title,
          String(body.description || "").trim().slice(0, 2000),
          driveFolderId,
          driveFolderUrl,
          String(body.brand_name || user.brand_name || user.name || "")
            .trim()
            .slice(0, 120),
          brandUrl,
          privacy,
          passwordHash,
        ]
      );

      let syncResult = null;
      let syncWarning = "";
      if (driveFolderId) {
        try {
          const gRow = (
            await pool.query("SELECT * FROM galleries WHERE id = $1", [id])
          ).rows[0];
          syncResult = await syncGalleryWithDriveFolder(
            gRow,
            user.id,
            driveFolderId,
            req
          );
        } catch (err) {
          syncWarning = err.message;
        }
      }

      const { rows } = await pool.query(
        "SELECT * FROM galleries WHERE id = $1",
        [id]
      );
      return sendJson(req, res, 201, {
        gallery: await attachGallerySummary(rows[0]),
        drive_sync: syncResult,
        drive_warning: syncWarning,
      });
    }

    // ─── Gallery Zero-Copy Drive Sync ────────────────────────
    const driveSyncMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/drive-sync$/
    );
    if (driveSyncMatch && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (!checkRateLimit(req, res, "drive_sync", 15, 60_000)) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(driveSyncMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });
      const body = await readJsonBody(req);
      const syncResult = await syncGalleryWithDriveFolder(
        gallery,
        user.id,
        body.folder_url || body.folder_id || "",
        req
      );
      const updated = (
        await pool.query("SELECT * FROM galleries WHERE id = $1", [gallery.id])
      ).rows[0];
      return sendJson(req, res, 200, {
        gallery: await attachGallerySummary(updated),
        sync: syncResult,
      });
    }

    // ─── Email Gallery Invite to Client ──────────────────────
    const shareEmailMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/share-email$/
    );
    if (shareEmailMatch && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (!checkRateLimit(req, res, "share_email", 10, 60_000)) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(shareEmailMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });
      const body = await readJsonBody(req);
      const to = String(body.to || "").trim();
      if (!isValidEmail(to)) {
        return sendJson(req, res, 400, {
          error: "Please enter a valid client email address.",
        });
      }
      const galleryUrl = `${getPublicBaseUrl(req)}/gallery/${encodeURIComponent(gallery.slug)}`;
      const mailRes = await sendGalleryInviteEmail({
        userId: user.id,
        to,
        galleryTitle: gallery.title,
        brandName: gallery.brand_name || user.name,
        galleryUrl,
        message: String(body.message || "").trim().slice(0, 2000),
        passwordHint: String(body.password_hint || "").trim().slice(0, 200),
      });
      return sendJson(req, res, 200, { ok: true, mail: mailRes });
    }

    // ─── Client Selections (Photographer View & Export) ──────
    const selectionsListMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/selections$/
    );
    if (selectionsListMatch && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(selectionsListMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      const selRes = await pool.query(
        "SELECT * FROM client_selections WHERE gallery_id = $1 ORDER BY created_at DESC",
        [gallery.id]
      );
      const itemsRes = await pool.query(
        "SELECT id, filename, title, url, type, source FROM gallery_items WHERE gallery_id = $1",
        [gallery.id]
      );
      const itemMap = new Map(
        itemsRes.rows.map((i) => [i.id, serializeItem(i, { includeInternal: true })])
      );

      const selections = selRes.rows.map((row) => {
        const ids = Array.isArray(row.item_ids) ? row.item_ids : [];
        const picked = ids.map((id) => itemMap.get(id)).filter(Boolean);
        const filenames = picked.map((p) => p.filename);
        const lightroomList = filenames
          .map((f) => f.replace(/\.[^.]+$/, ""))
          .join(", ");
        return {
          id: row.id,
          client_name: row.client_name,
          client_email: row.client_email,
          notes: row.notes || "",
          created_at: row.created_at,
          items: picked,
          filenames,
          lightroom_filter: lightroomList,
        };
      });

      return sendJson(req, res, 200, { selections });
    }

    const selectionZipMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/selections\/([^/]+)\/zip$/
    );
    if (selectionZipMatch && method === "GET") {
      const sess = await getCurrentSession(req);
      if (!sess) return sendJson(req, res, 401, { error: "Authentication required." });
      const gallery = await getOwnedGallery(
        safeDecodeParam(selectionZipMatch[1]),
        sess.user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });
      const selId = safeDecodeParam(selectionZipMatch[2]);
      const selRes = await pool.query(
        "SELECT * FROM client_selections WHERE id = $1 AND gallery_id = $2",
        [selId, gallery.id]
      );
      const sel = selRes.rows[0];
      if (!sel) return sendJson(req, res, 404, { error: "Selection not found." });
      const ids = Array.isArray(sel.item_ids) ? sel.item_ids : [];
      if (ids.length === 0) {
        return sendJson(req, res, 400, { error: "Selection contains no items." });
      }
      const itemsRes = await pool.query(
        "SELECT * FROM gallery_items WHERE gallery_id = $1 AND id = ANY($2::text[]) ORDER BY sort_order ASC",
        [gallery.id, ids]
      );
      await streamItemsAsZip(
        res,
        itemsRes.rows,
        gallery.user_id,
        `${gallery.slug}-${sel.client_name}-picks`
      );
      return;
    }

    // ─── Drag-and-Drop Reorder Items ─────────────────────────
    const reorderMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/items\/reorder$/
    );
    if (reorderMatch && method === "PUT") {
      const user = await requireUser(req, res);
      if (!user) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(reorderMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      const body = await readJsonBody(req);
      const orderedIds = Array.isArray(body.item_ids) ? body.item_ids : [];
      if (orderedIds.length === 0 || orderedIds.length > 2000) {
        return sendJson(req, res, 400, {
          error: "item_ids array (1-2000 items) required.",
        });
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (let idx = 0; idx < orderedIds.length; idx++) {
          await client.query(
            "UPDATE gallery_items SET sort_order = $1 WHERE id = $2 AND gallery_id = $3",
            [idx, String(orderedIds[idx]), gallery.id]
          );
        }
        await client.query(
          "UPDATE galleries SET updated_at = NOW() WHERE id = $1",
          [gallery.id]
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      return sendJson(req, res, 200, { ok: true });
    }

    // ─── Single Gallery GET / PATCH / DELETE ─────────────────
    const galleryMatch = pathname.match(/^\/api\/galleries\/([^/]+)$/);
    if (galleryMatch) {
      const user = await requireUser(req, res);
      if (!user) return;
      const galleryId = safeDecodeParam(galleryMatch[1]);
      const gallery = await getOwnedGallery(galleryId, user.id);
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      if (method === "GET") {
        const itemsRes = await pool.query(
          "SELECT * FROM gallery_items WHERE gallery_id = $1 ORDER BY sort_order ASC, created_at ASC",
          [gallery.id]
        );
        return sendJson(req, res, 200, {
          gallery: await attachGallerySummary(gallery),
          items: itemsRes.rows.map((it) =>
            serializeItem(it, { includeInternal: true })
          ),
        });
      }

      if (method === "PATCH") {
        const body = await readJsonBody(req);
        let slug = gallery.slug;
        if (body.slug !== undefined && body.slug !== gallery.slug) {
          const candidate = slugify(body.slug);
          const taken = await pool.query(
            "SELECT id FROM galleries WHERE slug = $1 AND id != $2",
            [candidate, gallery.id]
          );
          if (taken.rows.length > 0) {
            return sendJson(req, res, 409, {
              error: "That gallery slug is already in use.",
            });
          }
          slug = candidate;
        }

        const brandUrl = String(body.brand_url ?? gallery.brand_url ?? "").trim();
        if (!isSafeHttpOrRelativeUrl(brandUrl)) {
          return sendJson(req, res, 400, {
            error: "Please enter a valid http(s) or relative brand website URL.",
          });
        }

        let passwordHash = gallery.password_hash;
        if (body.clear_password) {
          passwordHash = "";
        } else if (typeof body.password === "string" && body.password.length > 0) {
          if (body.password.length > MAX_PASSWORD_LENGTH) {
            return sendJson(req, res, 400, {
              error: `Gallery password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
            });
          }
          passwordHash = hashPassword(body.password);
        }

        const privacy = ["public", "unlisted", "private", "password"].includes(
          body.privacy
        )
          ? body.privacy
          : gallery.privacy;
        const layout = ["masonry", "grid", "justified"].includes(body.layout)
          ? body.layout
          : gallery.layout;
        const theme = ["light", "dark"].includes(body.theme)
          ? body.theme
          : gallery.theme;
        const columns = [2, 3, 4].includes(Number(body.columns))
          ? Number(body.columns)
          : gallery.columns;

        let driveFolderId = gallery.drive_folder_id;
        if (
          body.drive_folder_url !== undefined ||
          body.drive_folder_id !== undefined
        ) {
          const rawDrive = String(
            body.drive_folder_url ?? body.drive_folder_id ?? ""
          ).trim();
          const extracted = extractDriveFolderId(rawDrive);
          if (rawDrive && !extracted) {
            return sendJson(req, res, 400, {
              error: "Please enter a valid Google Drive folder link or ID.",
            });
          }
          driveFolderId = extracted;
        }

        await pool.query(
          `UPDATE galleries SET
            slug = $1, title = $2, description = $3, drive_folder_id = $4, drive_folder_url = $5,
            cover_item_id = $6, brand_name = $7, brand_url = $8, hide_branding = $9,
            layout = $10, theme = $11, columns = $12, privacy = $13, password_hash = $14,
            expires_at = $15, allow_downloads = $16, allow_likes = $17,
            allow_bulk_download = $18, allow_client_selections = $19, show_filenames = $20,
            updated_at = NOW()
          WHERE id = $21`,
          [
            slug,
            String(body.title ?? gallery.title).trim().slice(0, 160) || gallery.title,
            String(body.description ?? gallery.description ?? "").trim().slice(0, 2000),
            driveFolderId,
            driveFolderId
              ? `https://drive.google.com/drive/folders/${driveFolderId}`
              : "",
            String(body.cover_item_id ?? gallery.cover_item_id ?? ""),
            String(body.brand_name ?? gallery.brand_name ?? "").trim().slice(0, 120),
            brandUrl,
            body.hide_branding !== undefined
              ? Boolean(body.hide_branding)
              : gallery.hide_branding,
            layout,
            theme,
            columns,
            privacy,
            passwordHash,
            body.expires_at !== undefined
              ? String(body.expires_at || "").trim().slice(0, 40)
              : gallery.expires_at,
            body.allow_downloads !== undefined
              ? Boolean(body.allow_downloads)
              : gallery.allow_downloads,
            body.allow_likes !== undefined
              ? Boolean(body.allow_likes)
              : gallery.allow_likes,
            body.allow_bulk_download !== undefined
              ? Boolean(body.allow_bulk_download)
              : gallery.allow_bulk_download,
            body.allow_client_selections !== undefined
              ? Boolean(body.allow_client_selections)
              : gallery.allow_client_selections,
            body.show_filenames !== undefined
              ? Boolean(body.show_filenames)
              : gallery.show_filenames,
            gallery.id,
          ]
        );

        const updated = await pool.query(
          "SELECT * FROM galleries WHERE id = $1",
          [gallery.id]
        );
        return sendJson(req, res, 200, {
          gallery: await attachGallerySummary(updated.rows[0]),
        });
      }

      if (method === "DELETE") {
        const items = await pool.query(
          "SELECT url FROM gallery_items WHERE gallery_id = $1",
          [gallery.id]
        );
        for (const item of items.rows) {
          if (
            item.url &&
            item.url.startsWith("/uploads/") &&
            !item.url.startsWith("/uploads/demo/")
          ) {
            const fp = path.join(UPLOADS_DIR, path.basename(item.url));
            if (fs.existsSync(fp)) {
              try {
                fs.unlinkSync(fp);
              } catch {}
            }
          }
        }
        await pool.query("DELETE FROM galleries WHERE id = $1", [gallery.id]);
        return sendJson(req, res, 200, { ok: true });
      }
    }

    // ─── Gallery Item Upload (Streaming Multipart + JSON Fallback) ─
    const uploadMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/items\/upload$/
    );
    if (uploadMatch && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (!checkRateLimit(req, res, "media_upload", 20, 60_000)) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(uploadMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      const contentType = String(req.headers["content-type"] || "");
      let uploadedFiles = [];

      if (contentType.includes("multipart/form-data")) {
        uploadedFiles = await parseMultipartUploads(req);
      } else {
        const body = await readJsonBody(req);
        const files = Array.isArray(body.files) ? body.files : [];
        if (files.length > 50) {
          return sendJson(req, res, 400, {
            error: "At most 50 files per JSON upload request.",
          });
        }
        for (const f of files) {
          uploadedFiles.push(await saveDataUrlUpload(f.data_url, f.name));
        }
      }

      if (uploadedFiles.length === 0) {
        return sendJson(req, res, 400, {
          error: "No supported image or video files provided.",
        });
      }

      const maxRow = await pool.query(
        "SELECT COALESCE(MAX(sort_order), -1)::int AS max_ord FROM gallery_items WHERE gallery_id = $1",
        [gallery.id]
      );
      let nextOrder = (maxRow.rows[0]?.max_ord ?? -1) + 1;
      const inserted = [];

      for (const saved of uploadedFiles) {
        const itemId = `item_${crypto.randomBytes(6).toString("hex")}`;
        const niceTitle = path
          .basename(saved.filename, path.extname(saved.filename))
          .replace(/[-_]+/g, " ")
          .trim();
        const ins = await pool.query(
          `INSERT INTO gallery_items (
            id, gallery_id, type, source, url, filename, title, caption,
            mime_type, width, height, size_bytes, sort_order
          ) VALUES ($1,$2,$3,'local',$4,$5,$6,'',$7,$8,$9,$10,$11) RETURNING *`,
          [
            itemId,
            gallery.id,
            saved.type,
            saved.url,
            saved.filename,
            niceTitle || saved.filename,
            saved.mime_type,
            saved.width || 0,
            saved.height || 0,
            saved.size_bytes || 0,
            nextOrder++,
          ]
        );
        if (!gallery.cover_item_id && inserted.length === 0 && saved.type === "image") {
          await pool.query(
            "UPDATE galleries SET cover_item_id = $1 WHERE id = $2",
            [itemId, gallery.id]
          );
          gallery.cover_item_id = itemId;
        }
        inserted.push(serializeItem(ins.rows[0], { includeInternal: true }));
      }

      await pool.query("UPDATE galleries SET updated_at = NOW() WHERE id = $1", [
        gallery.id,
      ]);
      return sendJson(req, res, 201, { items: inserted });
    }

    // ─── Add Media by URL ────────────────────────────────────
    const urlItemMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/items\/url$/
    );
    if (urlItemMatch && method === "POST") {
      const user = await requireUser(req, res);
      if (!user) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(urlItemMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      const body = await readJsonBody(req);
      const rawUrl = String(body.url || "").trim();
      if (!rawUrl || (!/^https?:\/\//i.test(rawUrl))) {
        return sendJson(req, res, 400, {
          error: "Please provide a valid http(s) media URL.",
        });
      }
      try {
        await assertSafeExternalUrl(rawUrl);
      } catch (err) {
        return sendJson(req, res, 400, {
          error: err.message || "Invalid or disallowed external URL.",
        });
      }
      const looksLikeVideo =
        /(youtube\.com\/watch|youtu\.be\/|vimeo\.com\/\d+|\.(mp4|mov|webm|m4v)(\?|$))/i.test(
          rawUrl
        );
      const type = body.type === "video" || looksLikeVideo ? "video" : "image";
      const title =
        String(body.title || "").trim().slice(0, 160) ||
        (type === "video" ? "Video Clip" : "Photo");
      const maxRow = await pool.query(
        "SELECT COALESCE(MAX(sort_order), -1)::int AS max_ord FROM gallery_items WHERE gallery_id = $1",
        [gallery.id]
      );
      const itemId = `item_${crypto.randomBytes(6).toString("hex")}`;
      const ins = await pool.query(
        `INSERT INTO gallery_items (
          id, gallery_id, type, source, url, filename, title, caption, mime_type, size_bytes, sort_order
        ) VALUES ($1,$2,$3,'external',$4,$5,$6,$7,$8,0,$9) RETURNING *`,
        [
          itemId,
          gallery.id,
          type,
          rawUrl,
          title,
          title,
          String(body.caption || "").trim().slice(0, 500),
          type === "video" ? "video/mp4" : "image/jpeg",
          (maxRow.rows[0]?.max_ord ?? -1) + 1,
        ]
      );
      return sendJson(req, res, 201, {
        item: serializeItem(ins.rows[0], { includeInternal: true }),
      });
    }

    // ─── Update / Delete Single Item ─────────────────────────
    const itemMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/items\/([^/]+)$/
    );
    if (itemMatch) {
      const user = await requireUser(req, res);
      if (!user) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(itemMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });
      const itemId = safeDecodeParam(itemMatch[2]);
      const itemRes = await pool.query(
        "SELECT * FROM gallery_items WHERE id = $1 AND gallery_id = $2",
        [itemId, gallery.id]
      );
      const item = itemRes.rows[0];
      if (!item) return sendJson(req, res, 404, { error: "Item not found." });

      if (method === "PATCH") {
        const body = await readJsonBody(req);
        const upd = await pool.query(
          "UPDATE gallery_items SET title = $1, caption = $2, sort_order = $3 WHERE id = $4 RETURNING *",
          [
            String(body.title ?? item.title).trim().slice(0, 160),
            String(body.caption ?? item.caption ?? "").trim().slice(0, 500),
            body.sort_order !== undefined
              ? Number(body.sort_order)
              : item.sort_order,
            item.id,
          ]
        );
        if (body.set_cover) {
          await pool.query(
            "UPDATE galleries SET cover_item_id = $1 WHERE id = $2",
            [item.id, gallery.id]
          );
        }
        return sendJson(req, res, 200, {
          item: serializeItem(upd.rows[0], { includeInternal: true }),
        });
      }

      if (method === "DELETE") {
        if (
          item.url &&
          item.url.startsWith("/uploads/") &&
          !item.url.startsWith("/uploads/demo/")
        ) {
          const fp = path.join(UPLOADS_DIR, path.basename(item.url));
          if (fs.existsSync(fp)) {
            try {
              fs.unlinkSync(fp);
            } catch {}
          }
        }
        await pool.query("DELETE FROM gallery_items WHERE id = $1", [item.id]);
        if (gallery.cover_item_id === item.id) {
          const next = await pool.query(
            "SELECT id FROM gallery_items WHERE gallery_id = $1 AND type = 'image' ORDER BY sort_order ASC LIMIT 1",
            [gallery.id]
          );
          await pool.query(
            "UPDATE galleries SET cover_item_id = $1 WHERE id = $2",
            [next.rows[0]?.id || "", gallery.id]
          );
        }
        return sendJson(req, res, 200, { ok: true });
      }
    }

    // ─── Gallery Analytics ───────────────────────────────────
    const analyticsMatch = pathname.match(
      /^\/api\/galleries\/([^/]+)\/analytics$/
    );
    if (analyticsMatch && method === "GET") {
      const user = await requireUser(req, res);
      if (!user) return;
      const gallery = await getOwnedGallery(
        safeDecodeParam(analyticsMatch[1]),
        user.id
      );
      if (!gallery) return sendJson(req, res, 404, { error: "Gallery not found." });

      const uniqueRes = await pool.query(
        "SELECT COUNT(DISTINCT visitor_id)::int AS cnt FROM analytics_events WHERE gallery_id = $1 AND event_type = 'view' AND visitor_id != ''",
        [gallery.id]
      );
      const selCountRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM client_selections WHERE gallery_id = $1",
        [gallery.id]
      );
      const eventsRes = await pool.query(
        "SELECT event_type, item_id, created_at FROM analytics_events WHERE gallery_id = $1 ORDER BY id DESC LIMIT 30",
        [gallery.id]
      );
      const topRes = await pool.query(
        "SELECT id, title, filename, url, type, likes_count, downloads_count FROM gallery_items WHERE gallery_id = $1 ORDER BY (likes_count + downloads_count) DESC LIMIT 6",
        [gallery.id]
      );

      return sendJson(req, res, 200, {
        stats: {
          views: gallery.views_count,
          unique_visitors: uniqueRes.rows[0]?.cnt || 0,
          likes: gallery.likes_count,
          downloads: gallery.downloads_count,
          selections: selCountRes.rows[0]?.cnt || 0,
        },
        top_items: topRes.rows,
        recent_events: eventsRes.rows,
      });
    }

    // ─── Public Gallery Access Helper ────────────────────────
    async function loadPublicGalleryAccess(
      slug,
      { allowLocked = false, includeOwnerEmail = false } = {}
    ) {
      const sql = includeOwnerEmail
        ? `SELECT g.*, u.email AS owner_email
           FROM galleries g
           JOIN users u ON u.id = g.user_id
           WHERE g.slug = $1`
        : "SELECT * FROM galleries WHERE slug = $1";
      const gRes = await pool.query(sql, [slug]);
      const gallery = gRes.rows[0];
      if (!gallery) {
        sendJson(req, res, 404, { error: "Gallery not found." });
        return null;
      }

      if (isExpired(gallery)) {
        sendJson(req, res, 410, {
          expired: true,
          error: "This gallery has expired.",
          title: gallery.title,
          brand_name: gallery.brand_name,
          expires_at: gallery.expires_at,
        });
        return null;
      }

      if (gallery.privacy === "private") {
        const viewer = await getCurrentUser(req);
        if (!viewer || viewer.id !== gallery.user_id) {
          sendJson(req, res, 403, {
            private: true,
            error: "This gallery is private.",
            title: gallery.title,
            brand_name: gallery.brand_name,
            hide_branding: Boolean(gallery.hide_branding),
            theme: gallery.theme,
          });
          return null;
        }
      }

      if (!allowLocked && !isGalleryUnlocked(req, gallery)) {
        sendJson(req, res, 403, {
          locked: true,
          error: "Gallery is locked.",
          title: gallery.title,
          brand_name: gallery.brand_name,
          hide_branding: Boolean(gallery.hide_branding),
          theme: gallery.theme,
        });
        return null;
      }

      return gallery;
    }

    // ─── Public Gallery Viewer API ───────────────────────────
    const pubGalleryMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)$/
    );
    if (pubGalleryMatch && method === "GET") {
      const slug = safeDecodeParam(pubGalleryMatch[1]);
      const gallery = await loadPublicGalleryAccess(slug);
      if (!gallery) return;

      const visitorId = getOrCreateVisitorId(req, res);
      if (urlObj.searchParams.get("noview") !== "1") {
        await pool.query(
          "UPDATE galleries SET views_count = views_count + 1 WHERE id = $1",
          [gallery.id]
        );
        await pool.query(
          "INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id) VALUES ($1, '', 'view', $2)",
          [gallery.id, visitorId]
        );
        gallery.views_count += 1;
      }

      const itemsRes = await pool.query(
        "SELECT id, gallery_id, type, source, url, filename, title, caption, mime_type, width, height, size_bytes, sort_order, likes_count, downloads_count FROM gallery_items WHERE gallery_id = $1 ORDER BY sort_order ASC, created_at ASC",
        [gallery.id]
      );
      const likedRes = await pool.query(
        "SELECT item_id FROM gallery_likes WHERE gallery_id = $1 AND visitor_id = $2",
        [gallery.id, visitorId]
      );
      const likedIds = new Set(likedRes.rows.map((r) => r.item_id));

      return sendJson(req, res, 200, {
        gallery: serializeGallery(gallery),
        items: itemsRes.rows.map((it) => ({
          ...serializeItem(it),
          liked: likedIds.has(it.id),
        })),
      });
    }

    const pubUnlockMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)\/unlock$/
    );
    if (pubUnlockMatch && method === "POST") {
      if (!checkRateLimit(req, res, "gallery_unlock", 10, 60_000)) return;
      const slug = safeDecodeParam(pubUnlockMatch[1]);
      const gallery = await loadPublicGalleryAccess(slug, { allowLocked: true });
      if (!gallery) return;
      if (gallery.privacy !== "password" || !gallery.password_hash) {
        return sendJson(req, res, 400, {
          error: "This gallery does not require a password.",
        });
      }

      const body = await readJsonBody(req);
      if (!verifyPassword(String(body.password || ""), gallery.password_hash)) {
        return sendJson(req, res, 401, {
          error: "Incorrect gallery password.",
        });
      }
      unlockGallery(req, res, gallery);
      return sendJson(req, res, 200, { ok: true });
    }

    const pubLikeMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)\/items\/([^/]+)\/like$/
    );
    if (pubLikeMatch && method === "POST") {
      if (!checkRateLimit(req, res, "gallery_like", 60, 60_000)) return;
      const slug = safeDecodeParam(pubLikeMatch[1]);
      const itemId = safeDecodeParam(pubLikeMatch[2]);
      const gallery = await loadPublicGalleryAccess(slug);
      if (!gallery) return;
      if (!gallery.allow_likes) {
        return sendJson(req, res, 403, {
          error: "Likes are disabled for this gallery.",
        });
      }

      const iRes = await pool.query(
        "SELECT * FROM gallery_items WHERE id = $1 AND gallery_id = $2",
        [itemId, gallery.id]
      );
      const item = iRes.rows[0];
      if (!item) return sendJson(req, res, 404, { error: "Item not found." });

      const visitorId = getOrCreateVisitorId(req, res);
      const ex = await pool.query(
        "SELECT id FROM gallery_likes WHERE item_id = $1 AND visitor_id = $2",
        [item.id, visitorId]
      );

      let liked;
      if (ex.rows.length > 0) {
        await pool.query("DELETE FROM gallery_likes WHERE id = $1", [
          ex.rows[0].id,
        ]);
        await pool.query(
          "UPDATE gallery_items SET likes_count = GREATEST(0, likes_count - 1) WHERE id = $1",
          [item.id]
        );
        await pool.query(
          "UPDATE galleries SET likes_count = GREATEST(0, likes_count - 1) WHERE id = $1",
          [gallery.id]
        );
        liked = false;
      } else {
        await pool.query(
          "INSERT INTO gallery_likes (gallery_id, item_id, visitor_id) VALUES ($1, $2, $3)",
          [gallery.id, item.id, visitorId]
        );
        await pool.query(
          "UPDATE gallery_items SET likes_count = likes_count + 1 WHERE id = $1",
          [item.id]
        );
        await pool.query(
          "UPDATE galleries SET likes_count = likes_count + 1 WHERE id = $1",
          [gallery.id]
        );
        await pool.query(
          "INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id) VALUES ($1, $2, 'like', $3)",
          [gallery.id, item.id, visitorId]
        );
        liked = true;
      }

      const upd = await pool.query(
        "SELECT likes_count FROM gallery_items WHERE id = $1",
        [item.id]
      );
      return sendJson(req, res, 200, {
        liked,
        likes_count: upd.rows[0].likes_count,
      });
    }

    // ─── Single Item Original Download ───────────────────────
    const pubDlMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)\/items\/([^/]+)\/download$/
    );
    if (pubDlMatch && method === "GET") {
      if (!checkRateLimit(req, res, "item_download", 60, 60_000)) return;
      const slug = safeDecodeParam(pubDlMatch[1]);
      const itemId = safeDecodeParam(pubDlMatch[2]);
      const gallery = await loadPublicGalleryAccess(slug);
      if (!gallery) return;
      if (!gallery.allow_downloads) {
        return sendJson(req, res, 403, { error: "Downloads are disabled." });
      }

      const iRes = await pool.query(
        "SELECT * FROM gallery_items WHERE id = $1 AND gallery_id = $2",
        [itemId, gallery.id]
      );
      const item = iRes.rows[0];
      if (!item) return sendJson(req, res, 404, { error: "Item not found." });

      const visitorId = getOrCreateVisitorId(req, res);
      await pool.query(
        "UPDATE gallery_items SET downloads_count = downloads_count + 1 WHERE id = $1",
        [item.id]
      );
      await pool.query(
        "UPDATE galleries SET downloads_count = downloads_count + 1 WHERE id = $1",
        [gallery.id]
      );
      await pool.query(
        "INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id) VALUES ($1, $2, 'download', $3)",
        [gallery.id, item.id, visitorId]
      );

      let safeName = path
        .basename(item.filename || "download")
        .replace(/[^a-zA-Z0-9._-]/g, "_");
      if (!safeName || safeName === "." || safeName === "..") {
        safeName = "download";
      }

      const pipeDownloadStream = (stream) => {
        stream.on("error", () => {
          if (!res.writableEnded) res.end();
        });
        res.on("close", () => {
          if (!stream.destroyed) stream.destroy();
        });
        stream.pipe(res);
      };

      if (item.source === "drive" && item.drive_file_id) {
        if (item.type === "video") {
          const driveResp = await fetchDriveMediaResponse(
            item.drive_file_id,
            gallery.user_id
          );
          res.writeHead(200, {
            "Content-Type": item.mime_type || "application/octet-stream",
            "Content-Disposition": `attachment; filename="${safeName}"`,
          });
          if (driveResp.stream) pipeDownloadStream(driveResp.stream);
          else res.end();
          return;
        }
        const cached = await ensureSourceFileForItem(item, gallery.user_id);
        if (cached && fs.existsSync(cached)) {
          res.writeHead(200, {
            "Content-Type": item.mime_type || "application/octet-stream",
            "Content-Disposition": `attachment; filename="${safeName}"`,
          });
          pipeDownloadStream(fs.createReadStream(cached));
          return;
        }
      }

      const localPath = resolveLocalFilePath(item.url);
      if (localPath && fs.existsSync(localPath)) {
        res.writeHead(200, {
          "Content-Type": item.mime_type || "application/octet-stream",
          "Content-Disposition": `attachment; filename="${safeName}"`,
        });
        pipeDownloadStream(fs.createReadStream(localPath));
        return;
      }

      if (item.source === "external" && /^https?:\/\//i.test(String(item.url || ""))) {
        res.writeHead(302, { Location: item.url });
        res.end();
        return;
      }

      return sendJson(req, res, 404, { error: "Download file unavailable." });
    }

    // ─── Bulk ZIP Download (Full Gallery or Favorited Items) ─
    const pubZipMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)\/download-zip$/
    );
    if (pubZipMatch && method === "GET") {
      if (!checkRateLimit(req, res, "zip_download", 6, 60_000)) return;
      const slug = safeDecodeParam(pubZipMatch[1]);
      const gallery = await loadPublicGalleryAccess(slug);
      if (!gallery) return;
      if (!gallery.allow_downloads || gallery.allow_bulk_download === false) {
        return sendJson(req, res, 403, {
          error: "Bulk ZIP download is disabled for this gallery.",
        });
      }

      const idsParam = (urlObj.searchParams.get("ids") || "").trim();
      let itemsRes;
      let zipSuffix = "";
      if (idsParam) {
        const ids = idsParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 1000);
        itemsRes = await pool.query(
          "SELECT * FROM gallery_items WHERE gallery_id = $1 AND id = ANY($2::text[]) ORDER BY sort_order ASC",
          [gallery.id, ids]
        );
        zipSuffix = "-favorites";
      } else {
        itemsRes = await pool.query(
          "SELECT * FROM gallery_items WHERE gallery_id = $1 ORDER BY sort_order ASC",
          [gallery.id]
        );
      }

      if (itemsRes.rows.length === 0) {
        return sendJson(req, res, 400, { error: "No downloadable files found." });
      }

      const visitorId = getOrCreateVisitorId(req, res);
      await pool.query(
        "UPDATE galleries SET downloads_count = downloads_count + $1 WHERE id = $2",
        [itemsRes.rows.length, gallery.id]
      );
      await pool.query(
        "INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id) VALUES ($1, '', 'bulk_zip', $2)",
        [gallery.id, visitorId]
      );

      await streamItemsAsZip(
        res,
        itemsRes.rows,
        gallery.user_id,
        `${gallery.slug}${zipSuffix}`
      );
      return;
    }

    // ─── Public Client Favorites Selection Submit ────────────
    const pubSelectionMatch = pathname.match(
      /^\/api\/public\/galleries\/([^/]+)\/selections$/
    );
    if (pubSelectionMatch && method === "POST") {
      if (!checkRateLimit(req, res, "client_selection", 8, 60_000)) return;
      const slug = safeDecodeParam(pubSelectionMatch[1]);
      const gallery = await loadPublicGalleryAccess(slug, {
        includeOwnerEmail: true,
      });
      if (!gallery) return;
      if (gallery.allow_client_selections === false) {
        return sendJson(req, res, 403, {
          error: "Client selection submissions are disabled for this gallery.",
        });
      }

      const body = await readJsonBody(req);
      const clientName = String(body.client_name || "").trim().slice(0, 120);
      const clientEmail = String(body.client_email || "").trim();
      const notes = String(body.notes || "").trim().slice(0, 2000);
      const itemIds = Array.isArray(body.item_ids)
        ? body.item_ids.map(String).slice(0, 1000)
        : [];

      if (!clientName || !isValidEmail(clientEmail)) {
        return sendJson(req, res, 400, {
          error: "Please enter your name and a valid email address.",
        });
      }
      if (itemIds.length === 0) {
        return sendJson(req, res, 400, {
          error: "Please heart at least one photo before submitting your selection.",
        });
      }

      const validItems = await pool.query(
        "SELECT id, filename FROM gallery_items WHERE gallery_id = $1 AND id = ANY($2::text[]) ORDER BY sort_order ASC",
        [gallery.id, itemIds]
      );
      if (validItems.rows.length === 0) {
        return sendJson(req, res, 400, { error: "No valid items selected." });
      }

      const validIds = validItems.rows.map((r) => r.id);
      const filenames = validItems.rows.map((r) => r.filename);
      const selId = `sel_${crypto.randomBytes(6).toString("hex")}`;

      await pool.query(
        `INSERT INTO client_selections (id, gallery_id, client_name, client_email, notes, item_ids)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [selId, gallery.id, clientName, clientEmail, notes, JSON.stringify(validIds)]
      );

      const visitorId = getOrCreateVisitorId(req, res);
      await pool.query(
        "INSERT INTO analytics_events (gallery_id, item_id, event_type, visitor_id) VALUES ($1, '', 'selection_submitted', $2)",
        [gallery.id, visitorId]
      );

      await sendClientSelectionEmail({
        userId: gallery.user_id,
        to: gallery.owner_email,
        galleryTitle: gallery.title,
        clientName,
        clientEmail,
        notes,
        filenames,
        editorUrl: `${getPublicBaseUrl(req)}/editor`,
      });

      return sendJson(req, res, 201, {
        ok: true,
        selection_id: selId,
        count: validIds.length,
        filenames,
      });
    }

    // ─── Public Directory ────────────────────────────────────
    if (pathname === "/api/public/galleries" && method === "GET") {
      const { rows } = await pool.query(
        "SELECT * FROM galleries WHERE privacy = 'public' ORDER BY is_demo DESC, updated_at DESC"
      );
      const summaries = await Promise.all(rows.map(attachGallerySummary));
      return sendJson(req, res, 200, { galleries: summaries });
    }

    // ─── Support Form ────────────────────────────────────────
    if (pathname === "/api/support" && method === "POST") {
      if (!checkRateLimit(req, res, "support", 6, 60_000)) return;
      const body = await readJsonBody(req);
      const user = await getCurrentUser(req);
      const email = String(body.email || (user && user.email) || "").trim();
      const subject = stripCrlf(String(body.subject || "General Support")).slice(0, 200);
      const message = String(body.message || "").trim().slice(0, 5000);
      if (!isValidEmail(email) || !message) {
        return sendJson(req, res, 400, {
          error: "Valid email and message are required.",
        });
      }

      const id = `sup_${crypto.randomBytes(6).toString("hex")}`;
      await pool.query(
        "INSERT INTO support_messages (id, user_id, email, subject, message) VALUES ($1, $2, $3, $4, $5)",
        [id, user ? user.id : "", email, subject, message]
      );
      const smtp = await getSmtpConfig();
      const adminTarget =
        String(process.env.ADMIN_EMAILS || "").split(",")[0].trim() || smtp.from;
      let emailed = false;
      if (smtp.host && adminTarget) {
        const safeEmail = escHtml(email);
        const safeSubject = escHtml(subject);
        const safeMsgHtml = escHtml(message).replace(/\n/g, "<br/>");
        const mailRes = await sendMail({
          to: adminTarget,
          subject: `[DriveFrame Support] ${subject}`,
          html: `<p><strong>From:</strong> ${safeEmail}</p><p><strong>Subject:</strong> ${safeSubject}</p><p>${safeMsgHtml}</p>`,
          text: `From: ${email}\nSubject: ${subject}\n\n${message}`,
          category: "support",
          userId: user ? user.id : "",
        }).catch(() => null);
        emailed = Boolean(mailRes && mailRes.status === "sent_smtp");
      }
      return sendJson(req, res, 201, { ok: true, id, emailed });
    }

    return sendJson(req, res, 404, {
      error: `Unknown API route: ${method} ${pathname}`,
    });
  } catch (err) {
    console.error("API error:", err);
    if (res.headersSent) {
      res.end();
      return;
    }
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    const message =
      status < 500 && err.message
        ? err.message
        : "Something went wrong. Please try again.";
    return sendJson(req, res, status, { error: message });
  }
}

module.exports = { handleApi };
