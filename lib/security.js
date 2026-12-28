const crypto = require("node:crypto");
const net = require("node:net");
const { getPublicBaseUrl, isTrustedProxy } = require("./config");

const buckets = new Map();
const MAX_RATE_LIMIT_BUCKETS = 10_000;

// Periodic cleanup of expired rate-limit entries
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets.entries()) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}, 60_000).unref();

function getClientIp(req) {
  if (isTrustedProxy()) {
    const xf = req.headers["x-forwarded-for"];
    if (typeof xf === "string" && xf.trim()) {
      const parts = xf
        .split(",")
        .map((s) => s.trim())
        .filter((s) => net.isIP(s) !== 0);
      if (parts.length > 0) {
        const rawTrust = String(process.env.TRUST_PROXY || "").trim();
        const hops = /^\d+$/.test(rawTrust) ? Math.max(1, Number(rawTrust)) : 1;
        const idx = Math.max(0, parts.length - hops);
        return parts[idx];
      }
    }
  }
  return (req.socket && req.socket.remoteAddress) || "127.0.0.1";
}

function isLoopbackAddress(addr) {
  if (!addr) return false;
  const s = String(addr).trim();
  return s === "127.0.0.1" || s === "::1" || s === "::ffff:127.0.0.1";
}

function isLoopbackRequest(req) {
  const remote = req.socket && req.socket.remoteAddress;
  if (!isLoopbackAddress(remote)) return false;
  if (req.headers["x-forwarded-for"] || req.headers["forwarded"]) {
    return false;
  }
  const host = String(req.headers.host || "").trim().toLowerCase();
  return (
    host === "" ||
    /^localhost(:\d{1,5})?$/.test(host) ||
    /^127\.0\.0\.1(:\d{1,5})?$/.test(host) ||
    /^\[::1\](:\d{1,5})?$/.test(host)
  );
}

function checkRateLimit(req, res, bucketName, maxRequests = 15, windowMs = 60_000) {
  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now || buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
          buckets.delete(k);
          if (buckets.size < MAX_RATE_LIMIT_BUCKETS * 0.9) break;
        }
      }
    }
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  entry.count += 1;

  res.setHeader("X-RateLimit-Limit", String(maxRequests));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxRequests - entry.count)));

  if (entry.count > maxRequests) {
    const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.writeHead(429, {
      "Content-Type": "application/json; charset=utf-8",
      "Retry-After": String(retrySec),
    });
    res.end(
      JSON.stringify({
        error: `Too many attempts. Please wait ${retrySec}s and try again.`,
      })
    );
    return false;
  }
  return true;
}

function timingSafeStrEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isOriginAllowed(originHeader, req) {
  if (!originHeader) return false;
  try {
    const u = new URL(originHeader);
    if (process.env.PUBLIC_BASE_URL) {
      const pub = new URL(getPublicBaseUrl(req));
      if (u.origin === pub.origin) return true;
    }
    const host = req.headers.host;
    return Boolean(host && u.host === host);
  } catch {
    return false;
  }
}

function verifySameOriginOrCsrf(req, expectedCsrfToken = "") {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(origin, req)) {
    return false;
  }

  const headerToken = String(req.headers["x-csrf-token"] || "");
  if (expectedCsrfToken) {
    if (!timingSafeStrEqual(headerToken, expectedCsrfToken)) {
      return false;
    }
    if (!origin && req.headers.referer && !isOriginAllowed(req.headers.referer, req)) {
      return false;
    }
    return true;
  }

  // When no authenticated session exists, verify Origin or Referer if present
  if (origin) return isOriginAllowed(origin, req);
  if (req.headers.referer) return isOriginAllowed(req.headers.referer, req);
  return true;
}

function isHttpsRequest(req) {
  if (!req) return false;
  if (req.socket && req.socket.encrypted) return true;
  if (!isTrustedProxy()) return false;
  const proto = req.headers["x-forwarded-proto"];
  return (
    typeof proto === "string" &&
    proto.split(",")[0].trim().toLowerCase() === "https"
  );
}

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function applySecurityHeaders(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  res.setHeader("Content-Security-Policy", CSP_HEADER);
  if (isHttpsRequest(req)) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
}

module.exports = {
  getClientIp,
  isLoopbackRequest,
  checkRateLimit,
  verifySameOriginOrCsrf,
  applySecurityHeaders,
  isHttpsRequest,
};
