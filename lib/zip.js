const fs = require("node:fs");
const path = require("node:path");
const archiverPkg = require("archiver");
const { ensureSourceFileForItem, resolveLocalFilePath } = require("./cdn");
const { fetchDriveMediaResponse } = require("./drive");

function createZipArchive(opts) {
  if (typeof archiverPkg.ZipArchive === "function") {
    return new archiverPkg.ZipArchive(opts);
  }
  const fn = archiverPkg.default || archiverPkg.create || archiverPkg;
  return fn("zip", opts);
}

function deduplicateFilename(rawName, usedNames) {
  const clean = path
    .basename(String(rawName || "photo.jpg"))
    .replace(/[^a-zA-Z0-9._ -]/g, "_");
  if (!usedNames.has(clean.toLowerCase())) {
    usedNames.add(clean.toLowerCase());
    return clean;
  }
  const ext = path.extname(clean);
  const base = path.basename(clean, ext);
  let counter = 2;
  while (usedNames.has(`${base}-${counter}${ext}`.toLowerCase())) {
    counter += 1;
  }
  const unique = `${base}-${counter}${ext}`;
  usedNames.add(unique.toLowerCase());
  return unique;
}

async function streamItemsAsZip(res, items, ownerUserId, zipBaseName = "gallery") {
  const safeZip =
    String(zipBaseName || "gallery")
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "gallery";

  res.writeHead(200, {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${safeZip}.zip"`,
    "Cache-Control": "no-store",
  });

  const archive = createZipArchive({ zlib: { level: 5 } });
  archive.on("error", (err) => {
    console.error("ZIP archive error:", err.message);
    if (!res.headersSent) {
      res.writeHead(500);
    }
    res.end();
  });

  archive.pipe(res);

  const usedNames = new Set();

  for (const item of items) {
    const entryName = deduplicateFilename(item.filename || item.title, usedNames);

    try {
      if (item.source === "drive" && item.drive_file_id) {
        if (item.type === "video") {
          const driveResp = await fetchDriveMediaResponse(
            item.drive_file_id,
            ownerUserId
          );
          if (driveResp.stream) {
            archive.append(driveResp.stream, { name: entryName });
          }
          continue;
        }
        const cachedSrc = await ensureSourceFileForItem(item, ownerUserId);
        if (cachedSrc && fs.existsSync(cachedSrc)) {
          archive.file(cachedSrc, { name: entryName });
        }
        continue;
      }

      const localPath = resolveLocalFilePath(item.url);
      if (localPath && fs.existsSync(localPath)) {
        archive.file(localPath, { name: entryName });
        continue;
      }

      if (/^https?:\/\//i.test(String(item.url || ""))) {
        const extResp = await fetch(item.url);
        if (extResp.ok) {
          const buf = Buffer.from(await extResp.arrayBuffer());
          if (buf.length > 0) {
            archive.append(buf, { name: entryName });
          }
        }
      }
    } catch (err) {
      console.warn(`Skipping ZIP entry ${entryName}:`, err.message);
    }
  }

  await archive.finalize();
}

module.exports = {
  streamItemsAsZip,
};
