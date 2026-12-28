const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT_DIR = path.join(__dirname, "..");
const ENV_PATH = path.join(ROOT_DIR, ".env");

function loadDotEnv() {
  if (!fs.existsSync(ENV_PATH)) return;
  const lines = fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const PLACEHOLDER_APP_SECRET = "change_me_to_a_long_random_secret_string";

function isTrustedProxy() {
  const v = String(process.env.TRUST_PROXY || "").trim().toLowerCase();
  return v === "true" || v === "1" || (/^\d+$/.test(v) && Number(v) > 0);
}

function assertProdConfig() {
  if (process.env.NODE_ENV !== "production") return;
  const rawSecret = String(process.env.APP_SECRET || "").trim();
  if (!rawSecret || rawSecret === PLACEHOLDER_APP_SECRET || rawSecret.length < 32) {
    throw new Error(
      "Fatal: APP_SECRET must be set to a random 32+ character string when NODE_ENV=production."
    );
  }
  const rawBase = String(process.env.PUBLIC_BASE_URL || "").trim();
  let parsedBase;
  try {
    parsedBase = new URL(rawBase);
  } catch {
    throw new Error(
      "Fatal: PUBLIC_BASE_URL must be set to a valid http(s) URL when NODE_ENV=production."
    );
  }
  if (parsedBase.protocol !== "https:" && parsedBase.protocol !== "http:") {
    throw new Error(
      "Fatal: PUBLIC_BASE_URL must use http:// or https:// when NODE_ENV=production."
    );
  }
}

assertProdConfig();

function ensureAppSecret() {
  if (
    process.env.APP_SECRET &&
    process.env.APP_SECRET !== PLACEHOLDER_APP_SECRET
  ) {
    return process.env.APP_SECRET;
  }
  const generated = crypto.randomBytes(32).toString("hex");
  process.env.APP_SECRET = generated;
  let persisted = false;
  try {
    if (fs.existsSync(ENV_PATH)) {
      const raw = fs.readFileSync(ENV_PATH, "utf8");
      if (/^APP_SECRET=.*$/m.test(raw)) {
        const updated = raw.replace(/^APP_SECRET=.*$/m, `APP_SECRET=${generated}`);
        fs.writeFileSync(ENV_PATH, updated, { mode: 0o600 });
      } else {
        fs.appendFileSync(ENV_PATH, `\nAPP_SECRET=${generated}\n`);
      }
      fs.chmodSync(ENV_PATH, 0o600);
      persisted = true;
    } else {
      const dbUrl =
        process.env.DATABASE_URL ||
        "postgres://picspot:picspot_local_pass@127.0.0.1:5432/picspot";
      fs.writeFileSync(
        ENV_PATH,
        `PORT=${process.env.PORT || 4173}\nDATABASE_URL=${dbUrl}\nAPP_SECRET=${generated}\n`,
        { mode: 0o600 }
      );
      persisted = true;
    }
  } catch {
    // Ephemeral / read-only FS fallback
  }
  if (!persisted && process.env.NODE_ENV === "production") {
    console.warn(
      "[SECURITY] APP_SECRET is not configured in production and could not be persisted; encrypted DB tokens will become unreadable after restart."
    );
  }
  return generated;
}

const APP_SECRET = ensureAppSecret();

function getPublicBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  }
  if (req && req.headers.host) {
    const rawHost = String(req.headers.host).trim();
    if (/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
      const forwardedProto = isTrustedProxy()
        ? String(req.headers["x-forwarded-proto"] || "")
            .split(",")[0]
            .trim()
            .toLowerCase()
        : "";
      const proto =
        forwardedProto === "https" || forwardedProto === "http"
          ? forwardedProto
          : req.socket && req.socket.encrypted
            ? "https"
            : "http";
      return `${proto}://${rawHost}`;
    }
  }
  return `http://localhost:${Number(process.env.PORT) || 4173}`;
}

module.exports = {
  ROOT_DIR,
  APP_SECRET,
  PORT: Number(process.env.PORT) || 4173,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    "postgres://picspot:picspot_local_pass@127.0.0.1:5432/picspot",
  getPublicBaseUrl,
  isTrustedProxy,
};
