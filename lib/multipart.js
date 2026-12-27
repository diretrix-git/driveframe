const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Busboy = require("busboy");
const sharp = require("sharp");
const { UPLOADS_DIR } = require("./db");

const ALLOWED_EXT_BY_MIME = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
};

const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500MB per file for 4K video & large batches

function verifyVideoMagicBytes(filePath, mime) {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead < 4) return false;
    if (mime === "video/webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    // MP4 / QuickTime MOV ISO BMFF ("ftyp" or QuickTime atoms at offset 4)
    if (bytesRead >= 8) {
      const box = buf.toString("ascii", 4, 8);
      return ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(box);
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

async function validateUploadedMedia(filePath, mime) {
  const isVideo = mime.startsWith("video/");
  if (isVideo) {
    if (!verifyVideoMagicBytes(filePath, mime)) {
      throw new Error("Invalid or unsupported video file signature.");
    }
    return { width: 0, height: 0 };
  }
  const meta = await sharp(filePath).metadata();
  const allowedSharpFormats = new Set(["jpeg", "png", "webp", "gif", "heif", "avif"]);
  if (!meta || !meta.format || !allowedSharpFormats.has(meta.format)) {
    throw new Error("Invalid or unsupported image file.");
  }
  return {
    width: meta.width || 0,
    height: meta.height || 0,
  };
}

function parseMultipartUploads(req) {
  return new Promise((resolve, reject) => {
    const bb = Busboy({
      headers: req.headers,
      limits: {
        fileSize: MAX_FILE_SIZE_BYTES,
        files: 300,
      },
    });

    const pendingWrites = [];

    bb.on("file", (_fieldname, fileStream, info) => {
      const mime = String(info.mimeType || "").toLowerCase();
      const ext = ALLOWED_EXT_BY_MIME[mime];
      if (!ext) {
        fileStream.resume();
        return;
      }

      const storedName = `${crypto.randomUUID()}${ext}`;
      const absPath = path.join(UPLOADS_DIR, storedName);
      const safeOrig = path
        .basename(String(info.filename || storedName))
        .replace(/[^a-zA-Z0-9._-]/g, "_");

      let bytesWritten = 0;
      let limitExceeded = false;

      const writePromise = new Promise((resWrite, rejWrite) => {
        const out = fs.createWriteStream(absPath);
        fileStream.on("data", (chunk) => {
          bytesWritten += chunk.length;
        });
        fileStream.on("limit", () => {
          limitExceeded = true;
        });
        fileStream.pipe(out);
        out.on("finish", async () => {
          if (limitExceeded) {
            try { fs.unlinkSync(absPath); } catch {}
            return rejWrite(new Error(`File ${safeOrig} exceeds 500MB limit.`));
          }
          try {
            const { width, height } = await validateUploadedMedia(absPath, mime);
            const isVideo = mime.startsWith("video/");
            resWrite({
              url: `/uploads/${storedName}`,
              filename: safeOrig || storedName,
              mime_type: mime,
              type: isVideo ? "video" : "image",
              size_bytes: bytesWritten,
              width,
              height,
            });
          } catch (err) {
            try { fs.unlinkSync(absPath); } catch {}
            rejWrite(new Error(`Rejected invalid file ${safeOrig}: ${err.message}`));
          }
        });
        out.on("error", (err) => {
          try { fs.unlinkSync(absPath); } catch {}
          rejWrite(err);
        });
      });

      pendingWrites.push(writePromise);
    });

    bb.on("finish", async () => {
      try {
        // Promise.all keeps the order files appeared in the form, so uploads
        // land in the gallery in the same order the user selected them.
        const files = await Promise.all(pendingWrites);
        resolve(files.filter(Boolean));
      } catch (err) {
        reject(err);
      }
    });

    bb.on("error", reject);
    req.pipe(bb);
  });
}

module.exports = {
  parseMultipartUploads,
  validateUploadedMedia,
  ALLOWED_EXT_BY_MIME,
};
