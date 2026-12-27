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
  // Prefer WebP over AVIF for auto-negotiation: Sharp WebP encoding is ~15-25x faster than AVIF on CPU.
  if (accept.includes("image/webp")) return "webp";
  if (accept.includes("image/avif")) return "avif";
  return "jpeg";
}

const ALLOWED_LOCAL_ROOTS = [
  path.resolve(ROOT_DIR, "uploads"),
  path.resolve(ROOT_DIR, "static"),
];

function resolveLocalFilePath(itemUrl) {
  if (
    !itemUrl ||
    typeof itemUrl !== "string" ||
    !itemUrl.startsWith("/") ||
    itemUrl.startsWith("//")
  ) {
    return null;
  }
  const rel = path.posix.normalize(itemUrl).replace(/^\/+/, "");
  if (!rel || rel.startsWith("..") || rel.includes("\0")) return null;
  const candidate = path.resolve(ROOT_DIR, rel);
  const inAllowed = ALLOWED_LOCAL_ROOTS.some(
    (root) => candidate === root || candidate.startsWith(root + path.sep)
  );
  if (!inAllowed) return null;
  if (!fs.existsSync(candidate)) return null;
  try {
    const real = fs.realpathSync(candidate);
    const realInAllowed = ALLOWED_LOCAL_ROOTS.some((root) => {
      if (!fs.existsSync(root)) return false;
      const realRoot = fs.realpathSync(root);
      return real === realRoot || real.startsWith(realRoot + path.sep);
    });
    if (!realInAllowed) return null;
    return fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

const inFlightDriveDownloads = new Map();
const MAX_CONCURRENT_DRIVE_DOWNLOADS = 5;
const MAX_DRIVE_CACHE_BYTES = 100 * 1024 * 1024; // 100 MB cap for image CDN caching
let activeDriveDownloads = 0;
const driveDownloadQueue = [];

function runWithDriveDownloadSlot(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeDriveDownloads++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activeDriveDownloads--;
          const next = driveDownloadQueue.shift();
          if (next) next();
        });
    };
    if (activeDriveDownloads < MAX_CONCURRENT_DRIVE_DOWNLOADS) {
      start();
    } else {
      driveDownloadQueue.push(start);
    }
  });
}

async function ensureSourceFileForItem(item, ownerUserId) {
  if (item.source === "drive" && item.drive_file_id) {
    const safeId = item.drive_file_id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const rawCachePath = path.join(CACHE_DIR, `drive_raw_${safeId}`);
    if (fs.existsSync(rawCachePath) && fs.statSync(rawCachePath).size > 0) {
      return rawCachePath;
    }
    if (inFlightDriveDownloads.has(safeId)) {
      return inFlightDriveDownloads.get(safeId);
    }
    const promise = runWithDriveDownloadSlot(async () => {
      if (fs.existsSync(rawCachePath) && fs.statSync(rawCachePath).size > 0) {
        return rawCachePath;
      }
      const driveResp = await fetchDriveMediaResponse(
        item.drive_file_id,
        ownerUserId
      );
      const tmpPath = `${rawCachePath}.${process.pid}.${Date.now()}.tmp`;
      try {
        if (driveResp.stream) {
          await new Promise((resolve, reject) => {
            let received = 0;
            const out = fs.createWriteStream(tmpPath);
            driveResp.stream.on("data", (chunk) => {
              received += chunk.length;
              if (received > MAX_DRIVE_CACHE_BYTES) {
                driveResp.stream.destroy(new Error("Drive image exceeds 100MB cache limit."));
              }
            });
            driveResp.stream.on("error", reject);
            out.on("error", reject);
            out.on("finish", resolve);
            driveResp.stream.pipe(out);
          });
        } else {
          const buf = Buffer.from(await driveResp.arrayBuffer());
          if (buf.length > MAX_DRIVE_CACHE_BYTES) {
            throw new Error("Drive image exceeds 100MB cache limit.");
          }
          fs.writeFileSync(tmpPath, buf);
        }
        fs.renameSync(tmpPath, rawCachePath);
        return rawCachePath;
      } catch (err) {
        try { fs.unlinkSync(tmpPath); } catch {}
        throw err;
      }
    }).finally(() => {
      inFlightDriveDownloads.delete(safeId);
    });
    inFlightDriveDownloads.set(safeId, promise);
    return promise;
  }

  const localPath = resolveLocalFilePath(item.url);
  if (localPath) return localPath;

  return null;
}

function pipeStreamSafely(stream, res) {
  stream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain" });
    }
    if (!res.writableEnded) res.end();
  });
  res.on("close", () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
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
      pipeStreamSafely(fs.createReadStream(filePath, { start, end }), res);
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
  pipeStreamSafely(fs.createReadStream(filePath), res);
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
      item.privacy === "private" ||
      !isGalleryUnlocked(req, {
        id: item.gallery_id,
        privacy: item.privacy,
        password_hash: item.password_hash,
      })
    ) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end(item.privacy === "private" ? "Gallery is private" : "Gallery locked");
      return;
    }
  }

  const cachePolicy =
    item.privacy === "password" || item.privacy === "private"
      ? "private, max-age=300"
      : "public, max-age=3600, stale-while-revalidate=86400";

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
        const stream = driveResp.stream;
        res.writeHead(driveResp.status, outHeaders);
        if (stream) {
          stream.on("error", () => {
            if (!res.writableEnded) res.end();
          });
          res.on("close", () => {
            if (!stream.destroyed) stream.destroy();
          });
          stream.pipe(res);
        } else {
          res.end();
        }
        return;
      } catch (err) {
        console.error("Drive video proxy error:", err.message);
        if (!res.headersSent) {
          res.writeHead(502, { "Content-Type": "text/plain" });
          res.end("Upstream video unavailable");
        } else if (!res.writableEnded) {
          res.end();
        }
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

    if (item.source === "external" && /^https?:\/\//i.test(String(item.url || ""))) {
      res.writeHead(302, { Location: item.url });
      res.end();
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Video not found");
    return;
  }

  // ─── Image Handling (On-the-fly Sharp Resize + Format Negotiation + Disk Cache) ─
  if (item.source === "external" && /^https?:\/\//i.test(String(item.url || ""))) {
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
    const rawQ = Number(urlObj.searchParams.get("q"));
    const quality = !rawQ || Number.isNaN(rawQ)
      ? 82
      : rawQ <= 74
        ? 70
        : rawQ >= 88
          ? 90
          : 82;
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
        pipeline = pipeline.avif({ quality: Math.max(50, quality - 10), effort: 2 });
      } else if (fmt === "webp") {
        pipeline = pipeline.webp({ quality, effort: 2 });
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
