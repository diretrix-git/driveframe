const crypto = require("node:crypto");
const { pool, getAppSetting } = require("./db");
const { encryptText, decryptText } = require("./crypto");
const { APP_SECRET, getPublicBaseUrl } = require("./config");
const { isHttpsRequest } = require("./security");

const SESSION_COOKIE = "picspot_session";
const VISITOR_COOKIE = "picspot_visitor";
const UNLOCK_COOKIE_PREFIX = "picspot_unlock_";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const UNLOCK_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MAX_PASSWORD_LENGTH = 256;

const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.readonly",
].join(" ");

function hashPassword(password) {
  const pw = String(password || "");
  if (pw.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const pw = String(password || "");
  if (!pw || pw.length > MAX_PASSWORD_LENGTH) return false;
  if (!stored || !stored.includes(":")) return false;
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(pw, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function hashSessionToken(rawToken) {
  return crypto
    .createHash("sha256")
    .update(String(rawToken || ""))
    .digest("hex");
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function setCookie(req, res, name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path || "/"}`);
  if (opts.httpOnly !== false) parts.push("HttpOnly");
  parts.push(`SameSite=${opts.sameSite || "Lax"}`);
  if (isHttpsRequest(req)) parts.push("Secure");
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);

  const prev = res.getHeader("Set-Cookie");
  if (!prev) {
    res.setHeader("Set-Cookie", [parts.join("; ")]);
  } else if (Array.isArray(prev)) {
    res.setHeader("Set-Cookie", [...prev, parts.join("; ")]);
  } else {
    res.setHeader("Set-Cookie", [String(prev), parts.join("; ")]);
  }
}

function clearCookie(req, res, name) {
  setCookie(req, res, name, "", { maxAge: 0 });
}

async function createSession(userId, req, res) {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = Date.now() + SESSION_TTL_MS;

  await pool.query(
    `INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES ($1, $2, $3, $4)`,
    [tokenHash, userId, csrfToken, expiresAt]
  );

  setCookie(req, res, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return { token, tokenHash, csrfToken };
}

async function destroySession(req, res) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    await pool.query("DELETE FROM sessions WHERE token = $1", [
      hashSessionToken(token),
    ]);
  }
  clearCookie(req, res, SESSION_COOKIE);
}

async function revokeUserSessions(userId, exceptTokenHash = "") {
  if (exceptTokenHash) {
    await pool.query(
      "DELETE FROM sessions WHERE user_id = $1 AND token != $2",
      [userId, exceptTokenHash]
    );
  } else {
    await pool.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
  }
}

async function getCurrentSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashSessionToken(token);

  const { rows } = await pool.query(
    `SELECT
       u.id, u.email, u.name, u.avatar_url, u.google_id, u.google_email,
       (u.password_hash != '') AS has_password,
       u.google_access_token_enc, u.google_refresh_token_enc,
       u.brand_name, u.brand_url, u.created_at,
       s.csrf_token, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1`,
    [tokenHash]
  );

  const row = rows[0];
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    await pool.query("DELETE FROM sessions WHERE token = $1", [tokenHash]);
    return null;
  }

  const google_drive_connected = Boolean(
    decryptText(row.google_access_token_enc) ||
      decryptText(row.google_refresh_token_enc)
  );
  delete row.google_access_token_enc;
  delete row.google_refresh_token_enc;
  row.google_drive_connected = google_drive_connected;

  let csrfToken = row.csrf_token;
  if (!csrfToken) {
    csrfToken = crypto.randomBytes(24).toString("hex");
    await pool.query("UPDATE sessions SET csrf_token = $1 WHERE token = $2", [
      csrfToken,
      tokenHash,
    ]);
  }

  const { expires_at, csrf_token, ...user } = row;
  return { user, csrfToken, sessionTokenHash: tokenHash };
}

async function getCurrentUser(req) {
  const sess = await getCurrentSession(req);
  return sess ? sess.user : null;
}

function getOrCreateVisitorId(req, res) {
  const cookies = parseCookies(req);
  if (cookies[VISITOR_COOKIE]) return cookies[VISITOR_COOKIE];
  const vid = `v_${crypto.randomBytes(12).toString("hex")}`;
  setCookie(req, res, VISITOR_COOKIE, vid, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return vid;
}

function signUnlockToken(galleryId, passwordHash, expiresAt) {
  const sig = crypto
    .createHmac("sha256", `${APP_SECRET}:${passwordHash || "empty"}`)
    .update(`${galleryId}:${expiresAt}`)
    .digest("hex")
    .slice(0, 32);
  return `${expiresAt}.${sig}`;
}

function isGalleryUnlocked(req, gallery) {
  if (gallery.privacy !== "password" || !gallery.password_hash) return true;
  const cookies = parseCookies(req);
  const token = cookies[UNLOCK_COOKIE_PREFIX + gallery.id];
  if (!token || !token.includes(".")) return false;
  const [expStr] = token.split(".");
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  const expected = signUnlockToken(gallery.id, gallery.password_hash, expMs);
  if (token.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

function unlockGallery(req, res, gallery) {
  const expMs = Date.now() + UNLOCK_TTL_MS;
  const token = signUnlockToken(gallery.id, gallery.password_hash, expMs);
  setCookie(req, res, UNLOCK_COOKIE_PREFIX + gallery.id, token, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: Math.floor(UNLOCK_TTL_MS / 1000),
  });
}

// ─── Password Reset Tokens ─────────────────────────────────────
async function createPasswordResetToken(userId) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = Date.now() + 1000 * 60 * 60; // 1 hour
  await pool.query(
    `INSERT INTO password_resets (token_hash, user_id, expires_at, used)
     VALUES ($1, $2, $3, FALSE)`,
    [tokenHash, userId, expiresAt]
  );
  return rawToken;
}

async function consumePasswordResetToken(rawToken, newPassword) {
  const tokenHash = crypto
    .createHash("sha256")
    .update(String(rawToken || ""))
    .digest("hex");
  const { rows } = await pool.query(
    `UPDATE password_resets
     SET used = TRUE
     WHERE token_hash = $1 AND used = FALSE AND expires_at > $2
     RETURNING user_id`,
    [tokenHash, Date.now()]
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
    hashPassword(newPassword),
    row.user_id,
  ]);
  await revokeUserSessions(row.user_id);
  return row.user_id;
}

// ─── Google OAuth 2.0 + Drive Token Management ─────────────────
async function getGoogleOAuthConfig(req) {
  const clientId = await getAppSetting("google_client_id", "GOOGLE_CLIENT_ID");
  const clientSecret = await getAppSetting(
    "google_client_secret",
    "GOOGLE_CLIENT_SECRET"
  );
  const redirectUri = `${getPublicBaseUrl(req)}/api/auth/google/callback`;
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

function isSafeLocalRedirectPath(target) {
  return (
    typeof target === "string" &&
    target.startsWith("/") &&
    !target.startsWith("//") &&
    !target.startsWith("/\\")
  );
}

async function buildGoogleOAuthUrl(req, { redirectAfter = "/editor" } = {}) {
  const cfg = await getGoogleOAuthConfig(req);
  if (!cfg.configured) {
    throw new Error(
      "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env or in Account & Integrations."
    );
  }
  const safeRedirect = isSafeLocalRedirectPath(redirectAfter)
    ? redirectAfter
    : "/editor";
  const currentUser = await getCurrentUser(req);
  const state = crypto.randomBytes(24).toString("hex");
  const expiresAt = Date.now() + 1000 * 60 * 15; // 15 min

  await pool.query("DELETE FROM oauth_states WHERE expires_at < $1", [
    Date.now(),
  ]);
  await pool.query(
    `INSERT INTO oauth_states (state, user_id, redirect_after, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [state, currentUser ? currentUser.id : "", safeRedirect, expiresAt]
  );

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", cfg.clientId);
  authUrl.searchParams.set("redirect_uri", cfg.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", GOOGLE_SCOPES);
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);

  return authUrl.toString();
}

async function handleGoogleOAuthCallback(req, res, urlObj) {
  const code = urlObj.searchParams.get("code") || "";
  const state = urlObj.searchParams.get("state") || "";
  const oauthErr = urlObj.searchParams.get("error") || "";

  if (oauthErr) {
    res.writeHead(302, {
      Location: `/editor?oauth_error=${encodeURIComponent(oauthErr)}`,
    });
    res.end();
    return;
  }

  const stateRes = await pool.query(
    "SELECT * FROM oauth_states WHERE state = $1",
    [state]
  );
  const stateRow = stateRes.rows[0];
  await pool.query("DELETE FROM oauth_states WHERE state = $1", [state]);

  if (!stateRow || Number(stateRow.expires_at) < Date.now() || !code) {
    res.writeHead(302, {
      Location: `/editor?oauth_error=${encodeURIComponent("Invalid or expired OAuth state.")}`,
    });
    res.end();
    return;
  }

  const cfg = await getGoogleOAuthConfig(req);
  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenData = await tokenResp.json();
  if (!tokenResp.ok || !tokenData.access_token) {
    const msg =
      tokenData.error_description || tokenData.error || "Google token exchange failed.";
    res.writeHead(302, {
      Location: `/editor?oauth_error=${encodeURIComponent(msg)}`,
    });
    res.end();
    return;
  }

  const profileResp = await fetch(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    }
  );
  const profile = await profileResp.json();
  if (!profileResp.ok || !profile.email || !profile.sub) {
    res.writeHead(302, {
      Location: `/editor?oauth_error=${encodeURIComponent("Unable to read Google account profile.")}`,
    });
    res.end();
    return;
  }

  if (profile.email_verified !== true) {
    res.writeHead(302, {
      Location: `/editor?oauth_error=${encodeURIComponent("Your Google email address must be verified before signing in.")}`,
    });
    res.end();
    return;
  }

  const googleId = String(profile.sub || "");
  const googleEmail = String(profile.email).toLowerCase();
  const displayName = String(profile.name || googleEmail.split("@")[0]);
  const avatarUrl = String(profile.picture || "");
  const accessEnc = encryptText(tokenData.access_token);
  const refreshEnc = tokenData.refresh_token
    ? encryptText(tokenData.refresh_token)
    : "";
  const expiry = Date.now() + (Number(tokenData.expires_in) || 3500) * 1000;

  let userId = stateRow.user_id || "";

  if (userId) {
    // Linking Google Drive to currently signed-in account
    await pool.query(
      `UPDATE users SET
         google_id = $1,
         google_email = $2,
         avatar_url = CASE WHEN avatar_url = '' THEN $3 ELSE avatar_url END,
         google_access_token_enc = $4,
         google_refresh_token_enc = CASE WHEN $5 != '' THEN $5 ELSE google_refresh_token_enc END,
         google_token_expiry = $6
       WHERE id = $7`,
      [googleId, googleEmail, avatarUrl, accessEnc, refreshEnc, expiry, userId]
    );
  } else {
    // Sign in or register via Google OAuth
    const byGoogleId = await pool.query(
      "SELECT * FROM users WHERE google_id = $1 LIMIT 1",
      [googleId]
    );
    let existingUser = byGoogleId.rows[0];
    if (!existingUser) {
      const byEmail = await pool.query(
        "SELECT * FROM users WHERE email = $1 LIMIT 1",
        [googleEmail]
      );
      if (byEmail.rows[0]) {
        if (byEmail.rows[0].password_hash && !byEmail.rows[0].google_id) {
          res.writeHead(302, {
            Location: `/editor?oauth_error=${encodeURIComponent("An account with this email already exists. Sign in with your password first, then connect Google in Account & Integrations.")}`,
          });
          res.end();
          return;
        }
        existingUser = byEmail.rows[0];
      }
    }

    if (existingUser) {
      userId = existingUser.id;
      await pool.query(
        `UPDATE users SET
           google_id = $1,
           google_email = $2,
           avatar_url = $3,
           google_access_token_enc = $4,
           google_refresh_token_enc = CASE WHEN $5 != '' THEN $5 ELSE google_refresh_token_enc END,
           google_token_expiry = $6
         WHERE id = $7`,
        [googleId, googleEmail, avatarUrl, accessEnc, refreshEnc, expiry, userId]
      );
    } else {
      userId = `user_${crypto.randomBytes(6).toString("hex")}`;
      await pool.query(
        `INSERT INTO users (
           id, email, name, password_hash, avatar_url, google_id, google_email,
           google_access_token_enc, google_refresh_token_enc, google_token_expiry,
           brand_name, brand_url
         ) VALUES ($1,$2,$3,'',$4,$5,$6,$7,$8,$9,$10,'')`,
        [
          userId,
          googleEmail,
          displayName,
          avatarUrl,
          googleId,
          googleEmail,
          accessEnc,
          refreshEnc,
          expiry,
          displayName,
        ]
      );
    }
    await createSession(userId, req, res);
  }

  const target = isSafeLocalRedirectPath(stateRow.redirect_after)
    ? stateRow.redirect_after
    : "/editor";
  const sep = target.includes("?") ? "&" : "?";
  res.writeHead(302, { Location: `${target}${sep}google_connected=1` });
  res.end();
}

async function getValidGoogleAccessToken(userId, req = null) {
  const { rows } = await pool.query(
    `SELECT google_access_token_enc, google_refresh_token_enc, google_token_expiry
     FROM users WHERE id = $1`,
    [userId]
  );
  const row = rows[0];
  if (!row) return "";

  const currentAccess = decryptText(row.google_access_token_enc);
  const refresh = decryptText(row.google_refresh_token_enc);
  const expiry = Number(row.google_token_expiry) || 0;

  if (currentAccess && expiry > Date.now() + 60_000) {
    return currentAccess;
  }
  if (!refresh) return currentAccess || "";

  const cfg = await getGoogleOAuthConfig(req);
  if (!cfg.configured) return currentAccess || "";

  try {
    const resp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: refresh,
        grant_type: "refresh_token",
      }),
    });
    const data = await resp.json();
    if (resp.ok && data.access_token) {
      const nextEnc = encryptText(data.access_token);
      const nextExp = Date.now() + (Number(data.expires_in) || 3500) * 1000;
      await pool.query(
        "UPDATE users SET google_access_token_enc = $1, google_token_expiry = $2 WHERE id = $3",
        [nextEnc, nextExp, userId]
      );
      return data.access_token;
    }
  } catch {
    // Fallback to existing token if any
  }
  return "";
}

async function disconnectGoogleAccount(userId) {
  await pool.query(
    `UPDATE users SET
       google_access_token_enc = '',
       google_refresh_token_enc = '',
       google_token_expiry = 0
     WHERE id = $1`,
    [userId]
  );
}

module.exports = {
  MAX_PASSWORD_LENGTH,
  hashPassword,
  verifyPassword,
  hashSessionToken,
  parseCookies,
  setCookie,
  clearCookie,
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
  getValidGoogleAccessToken,
  disconnectGoogleAccount,
};
