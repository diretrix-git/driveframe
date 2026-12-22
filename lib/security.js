const buckets = new Map();

// Periodic cleanup of expired rate-limit entries
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets.entries()) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}, 60_000).unref();

function getClientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.trim()) {
    return xf.split(",")[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || "127.0.0.1";
}

function checkRateLimit(req, res, bucketName, maxRequests = 15, windowMs = 60_000) {
  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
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

function verifySameOriginOrCsrf(req, expectedCsrfToken = "") {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  const headerToken = req.headers["x-csrf-token"];
  if (expectedCsrfToken && headerToken && headerToken === expectedCsrfToken) {
    return true;
  }

  const host = req.headers.host;
  const origin = req.headers.origin;
  if (origin && host) {
    try {
      const u = new URL(origin);
      return u.host === host;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer && host) {
    try {
      const u = new URL(referer);
      return u.host === host;
    } catch {
      return false;
    }
  }

  // Allow non-browser local CLI / smoke tests with no Origin/Referer when no cookie session CSRF mismatch
  return !origin && !referer;
}

function applySecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
}

function isHttpsRequest(req) {
  if (req.socket && req.socket.encrypted) return true;
  const proto = req.headers["x-forwarded-proto"];
  return typeof proto === "string" && proto.split(",")[0].trim() === "https";
}

module.exports = {
  getClientIp,
  checkRateLimit,
  verifySameOriginOrCsrf,
  applySecurityHeaders,
  isHttpsRequest,
};
