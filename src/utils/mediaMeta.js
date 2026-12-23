export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getQualityLabel(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  const longSide = Math.max(w, h);
  const shortSide = Math.min(w, h);
  if (!longSide) return "";
  if (longSide >= 3840 || shortSide >= 2160) return "4K UHD";
  if (longSide >= 2560 || shortSide >= 1440) return "2K QHD";
  if (longSide >= 1920 || shortSide >= 1080) return "Full HD";
  if (longSide >= 1280 || shortSide >= 720) return "HD";
  return "SD";
}

export function formatMediaDetails(item) {
  if (!item) return "";
  const parts = [];
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if (w > 0 && h > 0) {
    parts.push(`${w} × ${h}`);
    if (item.type !== "video") {
      const mp = (w * h) / 1_000_000;
      if (mp >= 0.5) parts.push(`${mp.toFixed(1)} MP`);
    }
    const q = getQualityLabel(w, h);
    if (q) parts.push(q);
  }
  const size = formatBytes(item.size_bytes);
  if (size) parts.push(size);
  const mime = String(item.mime_type || "");
  if (mime.includes("/")) {
    const ext = mime.split("/")[1].toUpperCase().replace("QUICKTIME", "MOV");
    if (ext) parts.push(ext);
  }
  return parts.join(" · ");
}
