const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { PORT, ROOT_DIR } = require("./lib/config");
const { pool, initDb, UPLOADS_DIR } = require("./lib/db");
const { applySecurityHeaders, checkRateLimit } = require("./lib/security");
const { getCurrentUser } = require("./lib/auth");
const { handleCdnMedia, serveLocalFileWithRange } = require("./lib/cdn");
const { handleApi } = require("./lib/api");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const COMPRESSIBLE_EXTS = new Set([
  ".html",
  ".js",
  ".css",
  ".json",
  ".webmanifest",
  ".svg",
  ".xml",
  ".txt",
]);

function resolveAvatarFile(pathname) {
  const m = pathname.match(/^\/uploads\/avatars\/([a-zA-Z0-9_.-]+\.(?:webp|png|jpe?g|gif))$/i);
  if (!m) return null;
  const avatarDir = path.resolve(UPLOADS_DIR, "avatars");
  const candidate = path.resolve(avatarDir, path.basename(m[1]));
  if (!candidate.startsWith(avatarDir + path.sep)) return null;
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return null;
  return candidate;
}

function resolveStaticFile(pathname) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (cleanPath.includes("\0")) return null;

  const distIndex = path.join(ROOT_DIR, "dist", "index.html");
  if (
    cleanPath === "/" ||
    cleanPath === "/examples" ||
    cleanPath === "/editor" ||
    cleanPath.startsWith("/editor/") ||
    cleanPath === "/gallery" ||
    cleanPath.startsWith("/gallery/") ||
    cleanPath === "/privacy" ||
    cleanPath === "/terms" ||
    cleanPath === "/pricing" ||
    cleanPath === "/domains" ||
    cleanPath === "/support"
  ) {
    if (!path.extname(cleanPath) && fs.existsSync(distIndex)) {
      return distIndex;
    }
  }

  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, "");
  if (safePath.startsWith(`${path.sep}assets${path.sep}`) || safePath.startsWith(`assets${path.sep}`)) {
    const distAsset = path.join(ROOT_DIR, "dist", safePath);
    if (distAsset.startsWith(path.join(ROOT_DIR, "dist") + path.sep) && fs.existsSync(distAsset) && fs.statSync(distAsset).isFile()) {
      return distAsset;
    }
  }

  const fullPath = path.resolve(ROOT_DIR, safePath.replace(/^[/\\]+/, ""));
  if (fullPath !== ROOT_DIR && !fullPath.startsWith(ROOT_DIR + path.sep)) return null;

  // Prevent serving internal backend/source/upload files directly
  const rel = path.relative(ROOT_DIR, fullPath);
  const topSeg = rel.split(path.sep)[0];
  if (
    [
      "lib",
      "src",
      "node_modules",
      "cache",
      "uploads",
      "data",
      "docs",
      ".git",
      ".env",
      ".env.example",
      ".gitignore",
      "index.html",
      "vite.config.js",
      "server.js",
      "package.json",
      "package-lock.json",
    ].includes(topSeg)
  ) {
    return null;
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return fullPath;
  }

  return null;
}

function serveCompressedOrStatic(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const stat = fs.statSync(filePath);
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const isHtml = ext === ".html";
  const isStaticSvg = ext === ".svg" && !filePath.includes(`${path.sep}dist${path.sep}assets${path.sep}`);
  const cacheControl =
    isHtml || isStaticSvg
      ? "no-cache"
      : "public, max-age=86400";

  if (!req.headers.range && req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl });
    res.end();
    return;
  }

  if (COMPRESSIBLE_EXTS.has(ext) && stat.size > 1024 && stat.size < 5 * 1024 * 1024) {
    const acceptEnc = String(req.headers["accept-encoding"] || "");
    if (acceptEnc.includes("br") || acceptEnc.includes("gzip")) {
      const raw = fs.readFileSync(filePath);
      const useBr = acceptEnc.includes("br");
      const out = useBr
        ? zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.gzipSync(raw);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Encoding": useBr ? "br" : "gzip",
        "Content-Length": out.length,
        "Cache-Control": cacheControl,
        ETag: etag,
        Vary: "Accept-Encoding",
      });
      res.end(out);
      return;
    }
  }

  serveLocalFileWithRange(req, res, filePath, contentType, cacheControl);
}

async function start() {
  await initDb();
  console.log("PostgreSQL connected, schema migrated, and demo galleries ready.");

  const server = http.createServer(async (req, res) => {
    try {
      applySecurityHeaders(req, res);
      let urlObj;
      try {
        urlObj = new URL(
          req.url || "/",
          `http://${req.headers.host || "localhost"}`
        );
      } catch {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Bad Request");
        return;
      }
      const pathname = urlObj.pathname;

      if (pathname.startsWith("/api/")) {
        await handleApi(req, res, pathname, urlObj);
        return;
      }

      const cdnMatch = pathname.match(/^\/cdn\/media\/([^/]+)$/);
      if (cdnMatch) {
        if (!checkRateLimit(req, res, "cdn_media", 180, 60_000)) return;
        let itemId;
        try {
          itemId = decodeURIComponent(cdnMatch[1]);
        } catch {
          res.writeHead(400, { "Content-Type": "text/plain" });
          res.end("Bad Request");
          return;
        }
        const currentUser = await getCurrentUser(req);
        await handleCdnMedia(req, res, itemId, urlObj, currentUser);
        return;
      }

      const avatarFile = resolveAvatarFile(pathname);
      if (avatarFile) {
        serveCompressedOrStatic(req, res, avatarFile);
        return;
      }

      const filePath = resolveStaticFile(pathname);
      if (!filePath) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found");
        return;
      }

      serveCompressedOrStatic(req, res, filePath);
    } catch (err) {
      console.error("Unhandled request error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Something went wrong. Please try again.");
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  server.listen(PORT, () => {
    console.log(`Server listening at http://localhost:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      try {
        await pool.end();
      } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
