const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { ROOT_DIR } = require("./config");
const { pool, CACHE_DIR } = require("./db");
const { isGalleryUnlocked } = require("./auth");
const { fetchDriveMediaResponse } = require("./drive");

const ALLOWED_WIDTHS = [360, 640, 960, 1400, 2048];

function pickNearestWidth(requested) {
  const n = Number(requested);
  if (!n || n <= 0) return 0; // original
  for (const w of ALLOWED_WIDTHS) {
    if (n <= w) return w;
  }
  return 2048;
}

function negotiateFormat(req, explicitFmt) {
  if (explicitFmt && ["webp", "avif", "jpeg", "jpg"].includes(explicitFmt)) {
    return explicitFmt === "jpg" ? "jpeg" : explicitFmt;
  }
  const accept = String(req.headers.accept || "");
  if (accept.includes("image/avif")) return "avif";
  if (accept.includes("image/webp")) return "webp";
  return "jpeg";
}

function resolveLocalFilePath(itemUrl) {
  if (!itemUrl || !itemUrl.startsWith("/")) return null;
  const clean = path.normalize(itemUrl).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(ROOT_DIR, clean);
  if (!full.startsWith(ROOT_DIR)) return null;
  return fs.existsSync(full) && fs.statSync(full).isFile() ? full : null;
}

async function ensureSourceFileForItem(item, ownerUserId) {
  if (item.source === "drive" && item.drive_file_id) {
    const rawCachePath = path.join(
      CACHE_DIR,
      `drive_raw_${item.drive_file_id.replace(/[^a-zA-Z0-9_-]/g, "_")}`
    );
    if (fs.existsSync(rawCachePath) && fs.statSync(rawCachePath).size > 0) {
      return rawCachePath;
    }
    const driveResp = await fetchDriveMediaResponse(
      item.drive_file_id,
      ownerUserId
    );
    const buf = Buffer.from(await driveResp.arrayBuffer());
    fs.writeFileSync(rawCachePath, buf);
    return rawCachePath;
  }

  const localPath = resolveLocalFilePath(item.url);
  if (localPath) return localPath;

  return null;
}

function serveLocalFileWithRange(req, res, filePath, mimeType, cacheControl) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

  if (!req.headers.range && req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl });
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range) {
    const match = String(range).match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      if (start >= total || start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": mimeType,
        "Cache-Control": cacheControl,
        ETag: etag,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    "Content-Length": total,
    "Accept-Ranges": "bytes",
    "Content-Type": mimeType,
    "Cache-Control": cacheControl,
    ETag: etag,
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleCdnMedia(req, res, itemId, urlObj, currentUser = null) {
  const { rows } = await pool.query(
    `SELECT i.*, g.user_id AS owner_id, g.privacy, g.password_hash, g.expires_at
     FROM gallery_items i
     JOIN galleries g ON g.id = i.gallery_id
     WHERE i.id = $1`,
    [itemId]
  );
  const item = rows[0];
  if (!item) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Media not found");
    return;
  }

  // Enforce gallery password / expiration unless owner is viewing in Editor
  const isOwner = currentUser && currentUser.id === item.owner_id;
  if (!isOwner) {
    if (item.expires_at) {
      const ts = Date.parse(item.expires_at);
      if (!Number.isNaN(ts) && ts < Date.now()) {
        res.writeHead(410, { "Content-Type": "text/plain" });
        res.end("Gallery expired");
        return;
      }
    }
    if (
      !isGalleryUnlocked(req, {
        id: item.gallery_id,
        privacy: item.privacy,
        password_hash: item.password_hash,
      })
    ) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Gallery locked");
      return;
    }
  }

  const cachePolicy =
    item.privacy === "password"
      ? "private, max-age=3600"
      : "public, max-age=31536000, immutable";

  // ─── Video Handling (HTTP 206 Byte-Range Support) ──────────
  if (item.type === "video") {
    if (item.source === "drive" && item.drive_file_id) {
      try {
        const driveResp = await fetchDriveMediaResponse(
          item.drive_file_id,
          item.owner_id,
          req.headers.range || ""
        );
        const outHeaders = {
          "Content-Type":
            driveResp.headers.get("content-type") || item.mime_type || "video/mp4",
          "Accept-Ranges": "bytes",
          "Cache-Control": cachePolicy,
        };
        for (const h of ["content-length", "content-range"]) {
          const v = driveResp.headers.get(h);
          if (v) outHeaders[h] = v;
        }
        res.writeHead(driveResp.status, outHeaders);
        if (driveResp.stream) driveResp.stream.pipe(res);
        else res.end();
        return;
      } catch (err) {
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end(err.message);
        return;
      }
    }

    const localVideo = resolveLocalFilePath(item.url);
    if (localVideo) {
      serveLocalFileWithRange(
        req,
        res,
        localVideo,
        item.mime_type || "video/mp4",
        cachePolicy
      );
      return;
    }

    res.writeHead(302, { Location: item.url });
    res.end();
    return;
  }

  // ─── Image Handling (On-the-fly Sharp Resize + Format Negotiation + Disk Cache) ─
  if (item.source === "external" && /^https?:\/\//i.test(item.url)) {
    res.writeHead(302, { Location: item.url });
    res.end();
    return;
  }

  try {
    const srcPath = await ensureSourceFileForItem(item, item.owner_id);
    if (!srcPath) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Source image missing");
      return;
    }

    const reqWidth = pickNearestWidth(urlObj.searchParams.get("w"));
    const quality = Math.min(
      95,
      Math.max(50, Number(urlObj.searchParams.get("q")) || 82)
    );
    const isOriginal = urlObj.searchParams.get("orig") === "1";

    if (isOriginal) {
      serveLocalFileWithRange(
        req,
        res,
        srcPath,
        item.mime_type || "image/jpeg",
        cachePolicy
      );
      return;
    }

    const fmt = negotiateFormat(req, urlObj.searchParams.get("fmt"));
    const srcStat = fs.statSync(srcPath);
    const cacheKey = crypto
      .createHash("sha1")
      .update(`${srcPath}:${srcStat.mtimeMs}:${reqWidth}:${quality}:${fmt}`)
      .digest("hex")
      .slice(0, 24);
    const cachedFile = path.join(
      CACHE_DIR,
      `${item.id}_${cacheKey}.${fmt === "jpeg" ? "jpg" : fmt}`
    );

    res.setHeader("Vary", "Accept");

    if (!fs.existsSync(cachedFile)) {
      let pipeline = sharp(srcPath).rotate();
      if (reqWidth > 0) {
        pipeline = pipeline.resize({
          width: reqWidth,
          withoutEnlargement: true,
        });
      }
      if (fmt === "avif") {
        pipeline = pipeline.avif({ quality: Math.max(50, quality - 10) });
      } else if (fmt === "webp") {
        pipeline = pipeline.webp({ quality });
      } else {
        pipeline = pipeline.jpeg({ quality, mozjpeg: true });
      }
      await pipeline.toFile(cachedFile);
    }

    const mimeMap = {
      avif: "image/avif",
      webp: "image/webp",
      jpeg: "image/jpeg",
    };
    serveLocalFileWithRange(req, res, cachedFile, mimeMap[fmt], cachePolicy);
  } catch (err) {
    console.error("CDN transform error:", err.message);
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Image processing error");
  }
}

module.exports = {
  handleCdnMedia,
  ensureSourceFileForItem,
  resolveLocalFilePath,
  serveLocalFileWithRange,
};
