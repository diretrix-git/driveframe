const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pool, getAppSetting } = require("./db");
const { getValidGoogleAccessToken } = require("./auth");

function extractDriveFolderId(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  if (/^[a-zA-Z0-9_-]{10,}$/.test(raw) && !raw.includes("/")) {
    return raw;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return "";
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "drive.google.com" && host !== "docs.google.com") {
    return "";
  }
  const pathMatch = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (pathMatch) return pathMatch[1];
  const idParam = parsed.searchParams.get("id") || "";
  if (/^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
    return idParam;
  }
  return "";
}

async function getDriveAuthHeadersAndKey(userId, req = null) {
  const accessToken = userId
    ? await getValidGoogleAccessToken(userId, req)
    : "";
  const apiKey = await getAppSetting(
    "google_drive_api_key",
    "GOOGLE_DRIVE_API_KEY"
  );
  return {
    accessToken,
    apiKey,
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  };
}

async function listUserDriveFolders(userId, { query = "", parentId = "" } = {}, req = null) {
  const { accessToken, headers } = await getDriveAuthHeadersAndKey(userId, req);
  if (!accessToken) {
    const err = new Error(
      "Connect your Google account first to browse your Google Drive folders directly."
    );
    err.statusCode = 400;
    throw err;
  }

  const clauses = [
    "mimeType = 'application/vnd.google-apps.folder'",
    "trashed = false",
  ];
  if (parentId) {
    const rawParent = String(parentId).trim();
    if (!/^[a-zA-Z0-9_-]{10,}$/.test(rawParent)) {
      const err = new Error("Invalid parent folder ID.");
      err.statusCode = 400;
      throw err;
    }
    clauses.push(`'${rawParent}' in parents`);
  }
  if (query && query.trim()) {
    const safeQ = String(query).trim().slice(0, 120).replace(/['\\]/g, "\\$&");
    clauses.push(`name contains '${safeQ}'`);
  }

  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", clauses.join(" and "));
  url.searchParams.set(
    "fields",
    "files(id,name,modifiedTime,iconLink,webViewLink,owners(displayName))"
  );
  url.searchParams.set("orderBy", "modifiedTime desc");
  url.searchParams.set("pageSize", "50");
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("includeItemsFromAllDrives", "true");

  const resp = await fetch(url, { headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(
      data.error?.message || "Failed to list Google Drive folders."
    );
  }

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    modified_time: f.modifiedTime,
    folder_url: `https://drive.google.com/drive/folders/${f.id}`,
  }));
}

async function fetchDriveFolderFiles(folderId, userId, req = null) {
  const { accessToken, apiKey, headers } = await getDriveAuthHeadersAndKey(
    userId,
    req
  );

  if (!accessToken && !apiKey) {
    const err = new Error(
      "Connect Google Drive via OAuth (or configure GOOGLE_DRIVE_API_KEY for public folders) in Account & Integrations to sync Drive files automatically without re-uploading."
    );
    err.code = "DRIVE_AUTH_MISSING";
    err.statusCode = 400;
    throw err;
  }

  const safeFolderId = String(folderId).replace(/['\\]/g, "");

  // Fetch folder metadata (name)
  let folderName = "";
  try {
    const metaUrl = new URL(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(safeFolderId)}`
    );
    metaUrl.searchParams.set("fields", "id,name");
    metaUrl.searchParams.set("supportsAllDrives", "true");
    if (!accessToken && apiKey) metaUrl.searchParams.set("key", apiKey);
    const metaRes = await fetch(metaUrl, { headers });
    if (metaRes.ok) {
      const metaJson = await metaRes.json();
      folderName = metaJson.name || "";
    }
  } catch {
    // Non-fatal
  }

  const allFiles = [];
  let pageToken = "";

  for (let page = 0; page < 5; page++) {
    const listUrl = new URL("https://www.googleapis.com/drive/v3/files");
    listUrl.searchParams.set(
      "q",
      `'${safeFolderId}' in parents and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/')`
    );
    listUrl.searchParams.set(
      "fields",
      "nextPageToken,files(id,name,mimeType,size,imageMediaMetadata(width,height),videoMediaMetadata(width,height))"
    );
    listUrl.searchParams.set("orderBy", "name_natural");
    listUrl.searchParams.set("pageSize", "100");
    listUrl.searchParams.set("supportsAllDrives", "true");
    listUrl.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) listUrl.searchParams.set("pageToken", pageToken);
    if (!accessToken && apiKey) listUrl.searchParams.set("key", apiKey);

    const resp = await fetch(listUrl, { headers });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(
        data.error?.message ||
          "Could not read files from this Google Drive folder. Check folder permissions or reconnect Google Drive."
      );
    }

    for (const f of data.files || []) {
      const isVideo = String(f.mimeType || "").startsWith("video/");
      const width =
        Number(
          isVideo
            ? f.videoMediaMetadata?.width
            : f.imageMediaMetadata?.width
        ) || 0;
      const height =
        Number(
          isVideo
            ? f.videoMediaMetadata?.height
            : f.imageMediaMetadata?.height
        ) || 0;
      allFiles.push({
        drive_file_id: f.id,
        filename: f.name || f.id,
        mime_type: f.mimeType || (isVideo ? "video/mp4" : "image/jpeg"),
        type: isVideo ? "video" : "image",
        size_bytes: Number(f.size) || 0,
        width,
        height,
      });
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return { folderName, files: allFiles };
}

async function syncGalleryWithDriveFolder(gallery, userId, folderInput = "", req = null) {
  const folderId = extractDriveFolderId(
    folderInput || gallery.drive_folder_id || gallery.drive_folder_url
  );
  if (!folderId) {
    const err = new Error(
      "Please provide a valid Google Drive folder link or ID."
    );
    err.statusCode = 400;
    throw err;
  }

  const folderUrl = `https://drive.google.com/drive/folders/${folderId}`;
  const { folderName, files } = await fetchDriveFolderFiles(
    folderId,
    userId,
    req
  );

  // Compare with existing drive items in this gallery
  const existingRes = await pool.query(
    "SELECT * FROM gallery_items WHERE gallery_id = $1 ORDER BY sort_order ASC",
    [gallery.id]
  );
  const existingByDriveId = new Map();
  let maxOrder = -1;
  for (const row of existingRes.rows) {
    if (row.sort_order > maxOrder) maxOrder = row.sort_order;
    if (row.source === "drive" && row.drive_file_id) {
      existingByDriveId.set(row.drive_file_id, row);
    }
  }

  const seenDriveIds = new Set();
  let added = 0;
  let updated = 0;
  let firstAddedId = "";

  for (const file of files) {
    seenDriveIds.add(file.drive_file_id);
    const prev = existingByDriveId.get(file.drive_file_id);
    if (prev) {
      await pool.query(
        `UPDATE gallery_items
         SET filename = $1, mime_type = $2, size_bytes = $3,
             width = CASE WHEN $4 > 0 THEN $4 ELSE width END,
             height = CASE WHEN $5 > 0 THEN $5 ELSE height END
         WHERE id = $6`,
        [
          file.filename,
          file.mime_type,
          file.size_bytes,
          file.width,
          file.height,
          prev.id,
        ]
      );
      updated++;
    } else {
      const itemId = `item_${crypto.randomBytes(6).toString("hex")}`;
      const cleanTitle = file.filename
        .replace(/\.[^.]+$/, "")
        .replace(/[-_]+/g, " ")
        .trim();
      const cdnUrl = `/cdn/media/${itemId}`;
      maxOrder += 1;
      await pool.query(
        `INSERT INTO gallery_items (
           id, gallery_id, type, source, drive_file_id, url, filename, title,
           caption, mime_type, width, height, size_bytes, sort_order
         ) VALUES ($1,$2,$3,'drive',$4,$5,$6,$7,'',$8,$9,$10,$11,$12)`,
        [
          itemId,
          gallery.id,
          file.type,
          file.drive_file_id,
          cdnUrl,
          file.filename,
          cleanTitle || file.filename,
          file.mime_type,
          file.width,
          file.height,
          file.size_bytes,
          maxOrder,
        ]
      );
      if (!firstAddedId && file.type === "image") firstAddedId = itemId;
      added++;
    }
  }

  // Remove Drive-synced items that are no longer in the Drive folder
  let removed = 0;
  for (const [driveId, row] of existingByDriveId.entries()) {
    if (!seenDriveIds.has(driveId)) {
      await pool.query("DELETE FROM gallery_items WHERE id = $1", [row.id]);
      removed++;
    }
  }

  const nextCover =
    gallery.cover_item_id || firstAddedId || existingRes.rows[0]?.id || "";
  const nextTitle =
    gallery.title === "Untitled Gallery" && folderName
      ? folderName
      : gallery.title;

  await pool.query(
    `UPDATE galleries SET
       title = $1,
       drive_folder_id = $2,
       drive_folder_url = $3,
       drive_folder_name = $4,
       drive_last_synced_at = NOW(),
       cover_item_id = CASE WHEN cover_item_id = '' THEN $5 ELSE cover_item_id END,
       updated_at = NOW()
     WHERE id = $6`,
    [nextTitle, folderId, folderUrl, folderName, nextCover, gallery.id]
  );

  return {
    folder_id: folderId,
    folder_url: folderUrl,
    folder_name: folderName,
    total_drive_files: files.length,
    added,
    updated,
    removed,
  };
}

async function fetchDriveMediaResponse(driveFileId, ownerUserId, rangeHeader = "") {
  const { accessToken, apiKey, headers } = await getDriveAuthHeadersAndKey(
    ownerUserId
  );
  const url = new URL(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`
  );
  url.searchParams.set("alt", "media");
  url.searchParams.set("supportsAllDrives", "true");
  if (!accessToken && apiKey) {
    url.searchParams.set("key", apiKey);
  }

  const reqHeaders = { ...headers };
  if (rangeHeader) {
    reqHeaders.Range = rangeHeader;
  }

  const resp = await fetch(url, { headers: reqHeaders });
  if (!resp.ok && resp.status !== 206) {
    throw new Error(`Drive media fetch failed (${resp.status})`);
  }
  let cachedStream = null;
  return {
    status: resp.status,
    headers: resp.headers,
    get stream() {
      if (!cachedStream && resp.body) {
        cachedStream = Readable.fromWeb(resp.body);
      }
      return cachedStream;
    },
    arrayBuffer: () => resp.arrayBuffer(),
  };
}

module.exports = {
  extractDriveFolderId,
  listUserDriveFolders,
  syncGalleryWithDriveFolder,
  fetchDriveMediaResponse,
};
