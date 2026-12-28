const dns = require("node:dns").promises;
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const archiverPkg = require("archiver");
const { ensureSourceFileForItem, resolveLocalFilePath } = require("./cdn");
const { fetchDriveMediaResponse } = require("./drive");

const MAX_EXTERNAL_ZIP_ITEM_BYTES = 50 * 1024 * 1024; // 50 MB per external URL entry
const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;

function isPrivateOrReservedIp(ip) {
  const version = net.isIP(ip);
  if (!version) return true;
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  const norm = ip.toLowerCase();
  if (norm === "::" || norm === "::1") return true;
  if (norm.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(norm.slice(7));
  }
  if (norm.startsWith("fc") || norm.startsWith("fd")) return true; // ULA fc00::/7
  if (norm.startsWith("fe8") || norm.startsWith("fe9") || norm.startsWith("fea") || norm.startsWith("feb")) {
    return true; // link-local fe80::/10
  }
  if (norm.startsWith("ff")) return true; // multicast
  return false;
}

async function assertSafeExternalUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || ""));
  } catch {
    throw new Error("Invalid external URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new Error("Unsupported URL protocol");
  }
  if (u.username || u.password) {
    throw new Error("URLs with embedded credentials are not allowed");
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Internal hostnames are not allowed");
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Private or reserved IP addresses are not allowed");
    }
    return u;
  }
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs || addrs.length === 0) {
    throw new Error("Unable to resolve external hostname");
  }
  for (const entry of addrs) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error("External hostname resolved to a private or reserved IP");
    }
  }
  return u;
}

async function fetchSafeExternalBuffer(rawUrl, redirectsRemaining = 2) {
  const safeUrl = await assertSafeExternalUrl(rawUrl);
  const resp = await fetch(safeUrl, {
    redirect: "manual",
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });
  if (resp.status >= 300 && resp.status < 400) {
    const loc = resp.headers.get("location");
    if (!loc || redirectsRemaining <= 0) {
      throw new Error("Too many redirects");
    }
    const nextUrl = new URL(loc, safeUrl).toString();
    return fetchSafeExternalBuffer(nextUrl, redirectsRemaining - 1);
  }
  if (!resp.ok) {
    throw new Error(`External fetch failed (${resp.status})`);
  }
  const lenHeader = Number(resp.headers.get("content-length") || 0);
  if (lenHeader > MAX_EXTERNAL_ZIP_ITEM_BYTES) {
    throw new Error("External file exceeds size limit");
  }
  if (!resp.body) return Buffer.alloc(0);
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_EXTERNAL_ZIP_ITEM_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error("External file exceeds size limit");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

function createZipArchive(opts) {
  if (typeof archiverPkg.ZipArchive === "function") {
    return new archiverPkg.ZipArchive(opts);
  }
  const fn = archiverPkg.default || archiverPkg.create || archiverPkg;
  return fn("zip", opts);
}

function deduplicateFilename(rawName, usedNames) {
  let clean = path
    .basename(String(rawName || "photo.jpg"))
    .replace(/[^a-zA-Z0-9._ -]/g, "_");
  if (!clean || clean === "." || clean === "..") {
    clean = "photo.jpg";
  }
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
        const buf = await fetchSafeExternalBuffer(item.url);
        if (buf.length > 0) {
          archive.append(buf, { name: entryName });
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
  assertSafeExternalUrl,
};
