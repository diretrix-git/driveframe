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

function ensureAppSecret() {
  if (
    process.env.APP_SECRET &&
    process.env.APP_SECRET !== "change_me_to_a_long_random_secret_string"
  ) {
    return process.env.APP_SECRET;
  }
  const generated = crypto.randomBytes(32).toString("hex");
  process.env.APP_SECRET = generated;
  try {
    if (fs.existsSync(ENV_PATH)) {
      const raw = fs.readFileSync(ENV_PATH, "utf8");
      if (/^APP_SECRET=.*$/m.test(raw)) {
        const updated = raw.replace(/^APP_SECRET=.*$/m, `APP_SECRET=${generated}`);
        fs.writeFileSync(ENV_PATH, updated);
      } else {
        fs.appendFileSync(ENV_PATH, `\nAPP_SECRET=${generated}\n`);
      }
    } else {
      const dbUrl =
        process.env.DATABASE_URL ||
        "postgres://picspot:picspot_local_pass@127.0.0.1:5432/picspot";
      fs.writeFileSync(
        ENV_PATH,
        `PORT=${process.env.PORT || 4173}\nDATABASE_URL=${dbUrl}\nAPP_SECRET=${generated}\n`
      );
    }
  } catch {
    // Ephemeral / read-only FS fallback
  }
  return generated;
}

const APP_SECRET = ensureAppSecret();

function getPublicBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  }
  if (req && req.headers.host) {
    const proto =
      req.headers["x-forwarded-proto"] ||
      (req.socket && req.socket.encrypted ? "https" : "http");
    return `${proto}://${req.headers.host}`;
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
};
