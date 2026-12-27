import { useEffect, useRef, useState } from "react";
import { formatMediaDetails } from "../utils/mediaMeta";

function toEmbedUrl(url) {
  const yt = String(url || "").match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/
  );
  if (yt) return `https://www.youtube.com/embed/${yt[1]}?autoplay=1`;
  const vimeo = String(url || "").match(/vimeo\.com\/(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1`;
  return "";
}

export default function GalleryViewer({ slug }) {
  const params = new URLSearchParams(window.location.search);
  const isPreviewMode = params.get("preview") === "1";

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [expiredData, setExpiredData] = useState(null);
  const [privateData, setPrivateData] = useState(null);
  const [lockedData, setLockedData] = useState(null);
  const [unlockPw, setUnlockPw] = useState("");
  const [unlockErr, setUnlockErr] = useState("");

  const [gallery, setGallery] = useState(null);
  const [items, setItems] = useState([]);
  const [filterMode, setFilterMode] = useState("all");
  const [mobileCols, setMobileCols] = useState(2);
  const [lightboxIdx, setLightboxIdx] = useState(-1);
  const [lbImgReady, setLbImgReady] = useState(true);
  const [loadedItems, setLoadedItems] = useState({});
  const [showSelModal, setShowSelModal] = useState(false);
  const [copyModal, setCopyModal] = useState(null);

  const [selName, setSelName] = useState("");
  const [selEmail, setSelEmail] = useState("");
  const [selNotes, setSelNotes] = useState("");
  const [selErr, setSelErr] = useState("");
  const [selSubmitting, setSelSubmitting] = useState(false);

  const [toastMsg, setToastMsg] = useState("");
  const toastTimer = useRef(null);
  const touchStartX = useRef(0);

  function showToast(msg) {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 2600);
  }

  async function loadGallery() {
    setLoading(true);
    setErrorMsg("");
    setExpiredData(null);
    setPrivateData(null);
    setLockedData(null);
    if (!slug) {
      setErrorMsg("No gallery selected.");
      setLoading(false);
      return;
    }

    const qs = isPreviewMode || params.get("noview") === "1" ? "?noview=1" : "";
    const res = await fetch(
      `/api/public/galleries/${encodeURIComponent(slug)}${qs}`
    );
    const data = await res.json().catch(() => ({}));

    if (res.status === 410 && data.expired) {
      document.title = `${data.title || "Gallery"} (Expired)`;
      setExpiredData(data);
      setLoading(false);
      return;
    }
    if (res.status === 403 && data.private) {
      document.title = data.title || "Private Gallery";
      setPrivateData(data);
      setLoading(false);
      return;
    }
    if (res.status === 403 && data.locked) {
      document.title = data.title || "Protected Gallery";
      setLockedData(data);
      setLoading(false);
      return;
    }
    if (!res.ok) {
      setErrorMsg(data.error || "We couldn't find this gallery.");
      setLoading(false);
      return;
    }

    setGallery(data.gallery);
    setItems(data.items || []);
    document.title = `${data.gallery.title}${
      data.gallery.brand_name ? " — " + data.gallery.brand_name : ""
    }`;
    setLoading(false);
  }

  useEffect(() => {
    loadGallery();
  }, [slug]);

  useEffect(() => {
    function onMessage(event) {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || msg.type !== "PICSPOT_LIVE_PREVIEW") return;
      if (msg.gallery) {
        setGallery((prev) => (prev ? { ...prev, ...msg.gallery } : msg.gallery));
      }
      if (Array.isArray(msg.items)) {
        setItems((prev) => {
          const likeMap = new Map(prev.map((i) => [i.id, i.liked]));
          return msg.items.map((i) => ({ ...i, liked: Boolean(likeMap.get(i.id)) }));
        });
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "Escape") {
        if (showSelModal) setShowSelModal(false);
        else if (lightboxIdx >= 0) setLightboxIdx(-1);
        return;
      }
      if (lightboxIdx < 0 || items.length === 0) return;
      if (e.key === "ArrowLeft") {
        setLightboxIdx((i) => (i - 1 + items.length) % items.length);
      }
      if (e.key === "ArrowRight") {
        setLightboxIdx((i) => (i + 1) % items.length);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSelModal, lightboxIdx, items.length]);

  // Preload adjacent lightbox images for instant Next/Previous switching
  useEffect(() => {
    if (lightboxIdx < 0 || items.length < 2) return;
    setLbImgReady(false);
    const neighbors = [
      (lightboxIdx + 1) % items.length,
      (lightboxIdx - 1 + items.length) % items.length,
      (lightboxIdx + 2) % items.length,
    ];
    for (const idx of neighbors) {
      const it = items[idx];
      if (!it || it.type === "video") continue;
      const base = it.cdn_url || it.url || "";
      const v = it.size_bytes ? `&v=${it.size_bytes}` : "";
      const src = base.startsWith("/cdn/media/") ? `${base}?w=1400${v}` : base;
      if (src) {
        const img = new Image();
        img.src = src;
      }
    }
  }, [lightboxIdx, items]);

  async function handleUnlock(e) {
    e.preventDefault();
    setUnlockErr("");
    const r = await fetch(
      `/api/public/galleries/${encodeURIComponent(slug)}/unlock`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: unlockPw }),
      }
    );
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setUnlockErr(d.error || "Incorrect password.");
      return;
    }
    loadGallery();
  }

  async function toggleLike(itemId, e) {
    if (e) e.stopPropagation();
    const prevItem = items.find((i) => i.id === itemId);
    const wasLiked = Boolean(prevItem?.liked);
    const optimisticDelta = wasLiked ? -1 : 1;

    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId
          ? {
              ...it,
              liked: !wasLiked,
              likes_count: Math.max(0, (it.likes_count || 0) + optimisticDelta),
            }
          : it
      )
    );
    setGallery((g) =>
      g
        ? { ...g, likes_count: Math.max(0, (g.likes_count || 0) + optimisticDelta) }
        : g
    );

    try {
      const res = await fetch(
        `/api/public/galleries/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/like`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("Like failed");
      const data = await res.json();
      setItems((prev) => {
        const next = prev.map((it) =>
          it.id === itemId
            ? { ...it, liked: data.liked, likes_count: data.likes_count }
            : it
        );
        setGallery((g) =>
          g
            ? {
                ...g,
                likes_count: next.reduce(
                  (sum, i) => sum + (Number(i.likes_count) || 0),
                  0
                ),
              }
            : g
        );
        return next;
      });
    } catch {
      setItems((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? { ...it, liked: wasLiked, likes_count: prevItem?.likes_count || 0 }
            : it
        )
      );
      setGallery((g) =>
        g
          ? { ...g, likes_count: Math.max(0, (g.likes_count || 0) - optimisticDelta) }
          : g
      );
      showToast("Could not update favorite — please try again.");
    }
  }

  async function handleSingleDownload(item, e) {
    if (e) e.stopPropagation();
    const url = `/api/public/galleries/${encodeURIComponent(slug)}/items/${encodeURIComponent(item.id)}/download`;
    showToast(`Downloading ${item.title || item.filename || "file"}…`);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = item.filename || "download";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      showToast(`Downloaded ${item.filename || "file"}!`);
    } catch {
      window.location.href = url;
    }
  }

  function csvCell(val) {
    const raw = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function exportCsv(favs) {
    const rows = [
      ["Filename", "Title", "Type"],
      ...favs.map((f) => [f.filename, f.title || "", f.type]),
    ];
    const csv = rows
      .map((r) => r.map(csvCell).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${gallery.slug}-favorites.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function submitSelection(e) {
    e.preventDefault();
    const favs = items.filter((i) => i.liked);
    setSelErr("");
    setSelSubmitting(true);
    try {
      const res = await fetch(
        `/api/public/galleries/${encodeURIComponent(slug)}/selections`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_name: selName.trim(),
            client_email: selEmail.trim(),
            notes: selNotes.trim(),
            item_ids: favs.map((f) => f.id),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send selection.");
      setShowSelModal(false);
      setSelName("");
      setSelEmail("");
      setSelNotes("");
      showToast(`Sent ${data.count} favorite(s) to photographer!`);
    } catch (err) {
      setSelErr(err.message);
    } finally {
      setSelSubmitting(false);
    }
  }

  const themeClass =
    (privateData?.theme || lockedData?.theme || gallery?.theme) === "dark"
      ? "theme-dark"
      : "theme-light";

  if (loading) {
    return (
      <div className={`gallery-root ${themeClass}`}>
        <div className="state-screen">
          <div className="spinner" />
          <p>Loading gallery…</p>
        </div>
      </div>
    );
  }

  if (expiredData) {
    return (
      <div className={`gallery-root ${themeClass}`}>
        <div className="state-screen">
          <div className="state-card">
            <h1>Gallery Expired</h1>
            <p>
              <strong>{expiredData.title}</strong> expired on{" "}
              {new Date(expiredData.expires_at).toLocaleDateString()}. Contact{" "}
              {expiredData.brand_name || "the photographer"} if you still need
              access.
            </p>
            <a className="btn btn-pill" href="/">
              Browse Public Galleries
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (privateData) {
    return (
      <div className={`gallery-root ${themeClass}`}>
        <div className="state-screen">
          <div className="state-card">
            <h1>Private Gallery</h1>
            <p>
              <strong>{privateData.title || "This gallery"}</strong> is set to
              private. Only the signed-in studio owner can view it.
            </p>
            <a className="btn btn-primary btn-pill" href="/editor">
              Sign In / Open Studio Editor
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (lockedData) {
    return (
      <div className={`gallery-root ${themeClass}`}>
        <div className="state-screen">
          <form className="state-card" onSubmit={handleUnlock}>
            {!lockedData.hide_branding && (
              <div style={{ marginBottom: 16 }}>
                <img src="/static/logo_text.svg?v=4" alt="DriveFrame" style={{ height: 26 }} />
              </div>
            )}
            <h1>{lockedData.title}</h1>
            <p>
              This gallery is password protected. Enter the password provided by{" "}
              {lockedData.brand_name || "your photographer"}.
            </p>
            <input
              className="input"
              type="password"
              placeholder="Enter gallery password"
              value={unlockPw}
              onChange={(e) => setUnlockPw(e.target.value)}
              required
              autoFocus
            />
            {unlockErr && <div className="error-msg">{unlockErr}</div>}
            <button
              className="btn btn-primary btn-pill"
              style={{ width: "100%" }}
              type="submit"
            >
              Unlock Gallery →
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (errorMsg || !gallery) {
    return (
      <div className={`gallery-root ${themeClass}`}>
        <div className="state-screen">
          <div className="state-card">
            <h1>Gallery Not Found</h1>
            <p>{errorMsg || "We couldn't find this gallery."}</p>
            <a className="btn btn-primary btn-pill" href="/">
              Browse Public Galleries
            </a>
          </div>
        </div>
      </div>
    );
  }

  const favItems = items.filter((i) => i.liked);
  const visibleItems = filterMode === "favorites" ? favItems : items;
  const canBulkZip =
    gallery.allow_downloads &&
    gallery.allow_bulk_download !== false &&
    items.length > 0;
  const activeLbItem = lightboxIdx >= 0 ? items[lightboxIdx] : null;

  return (
    <div className={`gallery-root ${themeClass}`}>
      <header className="gal-header">
        <div className="gal-header-inner">
          <div className="brand-group">
            {!gallery.hide_branding && (
              <a className="brand-logo" href="/">
                <img src="/static/logo_bg.svg?v=4" alt="DriveFrame" />
                <span>DriveFrame</span>
              </a>
            )}
            {!gallery.hide_branding && gallery.brand_name && (
              <span className="brand-divider" />
            )}
            {gallery.brand_name && (() => {
              const rawBrand = String(gallery.brand_url || "").trim();
              const safeBrand =
                rawBrand === "/examples"
                  ? "/#examples"
                  : (rawBrand.startsWith("/") && !rawBrand.startsWith("//") && !rawBrand.startsWith("/\\")) ||
                      /^https?:\/\//i.test(rawBrand)
                    ? rawBrand
                    : "/#examples";
              return (
                <a className="creator-link" href={safeBrand}>
                  {gallery.brand_name}
                </a>
              );
            })()}
          </div>
          <div className="header-actions">
            {canBulkZip && (
              <a
                className="btn btn-pill"
                href={`/api/public/galleries/${encodeURIComponent(slug)}/download-zip`}
                onClick={() => showToast("Preparing ZIP download…")}
              >
                ↓ Download All (ZIP)
              </a>
            )}
            <button
              className="btn btn-pill"
              type="button"
              onClick={async () => {
                const shareUrl = `${window.location.origin}/gallery/${encodeURIComponent(gallery.slug)}`;
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  showToast("Gallery link copied!");
                } catch {
                  setCopyModal({ title: "Share Gallery Link", text: shareUrl });
                }
              }}
            >
              Share
            </button>
          </div>
        </div>
      </header>

      <section className="gal-hero">
        <div>
          <h1 className="gal-title">{gallery.title}</h1>
          {gallery.description && (
            <p className="gal-desc">{gallery.description}</p>
          )}
        </div>
      </section>

      <div className="gal-toolbar">
        {gallery.allow_likes ? (
          <div className="filter-pills">
            <button
              type="button"
              className={`filter-pill ${filterMode === "all" ? "active" : ""}`}
              onClick={() => setFilterMode("all")}
            >
              All Media ({items.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${filterMode === "favorites" ? "active" : ""}`}
              onClick={() => setFilterMode("favorites")}
            >
              ♥ My Favorites ({favItems.length})
            </button>
          </div>
        ) : (
          <div />
        )}
        <div className="gal-stats" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div className="mobile-col-toggle" role="group" aria-label="Mobile columns">
            <button
              type="button"
              className={`filter-pill ${mobileCols === 1 ? "active" : ""}`}
              onClick={() => setMobileCols(1)}
              aria-label="1 column on mobile"
            >
              1 col
            </button>
            <button
              type="button"
              className={`filter-pill ${mobileCols === 2 ? "active" : ""}`}
              onClick={() => setMobileCols(2)}
              aria-label="2 columns on mobile"
            >
              2 cols
            </button>
          </div>
          <span>
            {items.length} {items.length === 1 ? "item" : "items"}
          </span>
          <span>·</span>
          <span>
            {gallery.views_count} {gallery.views_count === 1 ? "view" : "views"}
          </span>
          {gallery.allow_likes && (
            <>
              <span>·</span>
              <span>
                {gallery.likes_count} {gallery.likes_count === 1 ? "like" : "likes"}
              </span>
            </>
          )}
        </div>
      </div>

      <main className="gal-container" data-mobile-cols={mobileCols}>
        {visibleItems.length === 0 ? (
          <div
            className="state-card"
            style={{ margin: "36px auto", textAlign: "center" }}
          >
            <h1>
              {filterMode === "favorites" ? "No Favorites Yet" : "Empty Gallery"}
            </h1>
            <p>
              {filterMode === "favorites"
                ? "Tap the heart (♡) icon on any photo to add it to your favorites list."
                : "No photos or videos have been added yet."}
            </p>
            {filterMode === "favorites" ? (
              <button
                type="button"
                className="btn btn-primary btn-pill"
                onClick={() => setFilterMode("all")}
              >
                Show All Photos
              </button>
            ) : (
              <a className="btn btn-primary btn-pill" href="/">
                Browse Public Galleries
              </a>
            )}
          </div>
        ) : (
          <div
            className={`layout-${gallery.layout || "masonry"}`}
            style={{ "--cols": Number(gallery.columns) || 3 }}
          >
            {visibleItems.map((item) => {
              const masterIdx = items.findIndex((i) => i.id === item.id);
              const base = item.cdn_url || item.url;
              const isVideo = item.type === "video";
              const embed = isVideo ? toEmbedUrl(item.url) : "";

              return (
                <article
                  key={item.id}
                  className={`media-card ${item.liked ? "has-like" : ""}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`Open ${item.title || item.filename}`}
                  onClick={() => setLightboxIdx(masterIdx)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setLightboxIdx(masterIdx);
                    }
                  }}
                >
                  <div
                    className={`media-thumb ${
                      !isVideo && !loadedItems[item.id] ? "img-skeleton" : ""
                    }`}
                  >
                    {isVideo && <span className="video-badge">HD VIDEO</span>}
                    {isVideo ? (
                      embed ? (
                        <div
                          style={{
                            aspectRatio: "16/9",
                            background: "#0f172a",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#fff",
                            fontWeight: 700,
                            fontSize: 14,
                          }}
                        >
                          ▶ Play HD Video
                        </div>
                      ) : (
                        <video src={base} preload="metadata" muted playsInline />
                      )
                    ) : base.startsWith("/cdn/media/") ? (
                      <img
                        src={`${base}?w=640${item.size_bytes ? `&v=${item.size_bytes}` : ""}`}
                        srcSet={`${base}?w=360${item.size_bytes ? `&v=${item.size_bytes}` : ""} 360w, ${base}?w=640${item.size_bytes ? `&v=${item.size_bytes}` : ""} 640w, ${base}?w=960${item.size_bytes ? `&v=${item.size_bytes}` : ""} 960w`}
                        sizes="(max-width: 580px) 100vw, (max-width: 960px) 50vw, 33vw"
                        width={item.width || undefined}
                        height={item.height || undefined}
                        alt={item.title || item.filename}
                        loading="lazy"
                        decoding="async"
                        className={`img-lazy ${loadedItems[item.id] ? "is-loaded" : ""}`}
                        onLoad={() =>
                          setLoadedItems((prev) => ({ ...prev, [item.id]: true }))
                        }
                        onError={() =>
                          setLoadedItems((prev) => ({ ...prev, [item.id]: true }))
                        }
                      />
                    ) : (
                      <img
                        src={base}
                        alt={item.title || item.filename}
                        loading="lazy"
                        decoding="async"
                        className={`img-lazy ${loadedItems[item.id] ? "is-loaded" : ""}`}
                        onLoad={() =>
                          setLoadedItems((prev) => ({ ...prev, [item.id]: true }))
                        }
                        onError={() =>
                          setLoadedItems((prev) => ({ ...prev, [item.id]: true }))
                        }
                      />
                    )}
                    <div className="media-overlay">
                      <span className="overlay-title">
                        {item.title || item.filename}
                      </span>
                      <div className="overlay-actions">
                        {gallery.allow_likes && (
                          <button
                            className={`icon-btn ${item.liked ? "liked" : ""}`}
                            type="button"
                            aria-label="Favorite"
                            onClick={(e) => toggleLike(item.id, e)}
                          >
                            <span>{item.liked ? "♥" : "♡"}</span>
                            <span>{item.likes_count || 0}</span>
                          </button>
                        )}
                        {gallery.allow_downloads && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Download Original"
                            aria-label={`Download original ${item.title || item.filename}`}
                            onClick={(e) => handleSingleDownload(item, e)}
                          >
                            ↓
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {gallery.show_filenames && (
                    <div className="media-caption-bar">{item.filename}</div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {gallery.allow_likes && favItems.length > 0 && (
        <div className="selection-bar">
          <span className="selection-bar-count">♥ {favItems.length} selected</span>
          {gallery.allow_client_selections !== false && (
            <button
              type="button"
              className="btn btn-like btn-pill btn-sm"
              onClick={() => {
                setSelErr("");
                setShowSelModal(true);
              }}
            >
              Send to Photographer
            </button>
          )}
          <button
            type="button"
            className="btn btn-pill btn-sm"
            onClick={async () => {
              const names = favItems.map((i) => i.filename).join(", ");
              try {
                await navigator.clipboard.writeText(names);
                showToast(`Copied ${favItems.length} filename(s)!`);
              } catch {
                setCopyModal({ title: "Selected Filenames", text: names });
              }
            }}
          >
            Copy Filenames
          </button>
          {canBulkZip && (
            <a
              className="btn btn-pill btn-sm"
              href={`/api/public/galleries/${encodeURIComponent(slug)}/download-zip?ids=${encodeURIComponent(favItems.map((f) => f.id).join(","))}`}
              onClick={() => showToast("Preparing Favorites ZIP…")}
            >
              ↓ Favorites ZIP
            </a>
          )}
        </div>
      )}

      {!gallery.hide_branding && (
        <footer className="gal-footer">
          Delivered with <strong>DriveFrame</strong> ·{" "}
          <a href="/">Create your own Google Drive gallery</a> ·{" "}
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
        </footer>
      )}

      {copyModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={copyModal.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCopyModal(null);
          }}
        >
          <div className="modal-card">
            <div className="modal-head">
              <h2>{copyModal.title}</h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setCopyModal(null)}
              >
                &times;
              </button>
            </div>
            <textarea
              className="input textarea"
              readOnly
              value={copyModal.text}
              onFocus={(e) => e.target.select()}
              style={{ marginBottom: 12 }}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-primary btn-pill"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(copyModal.text);
                    showToast("Copied to clipboard!");
                    setCopyModal(null);
                  } catch {
                    showToast("Select and copy the text above.");
                  }
                }}
              >
                Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {showSelModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSelModal(false);
          }}
        >
          <form className="modal-card" onSubmit={submitSelection}>
            <div className="modal-head">
              <h2>Send Favorites to Photographer</h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={() => setShowSelModal(false)}
              >
                &times;
              </button>
            </div>
            <p className="modal-sub">
              You selected {favItems.length} item(s). Send your picks directly to{" "}
              {gallery.brand_name || "your photographer"} or export a CSV list.
            </p>
            <label className="field-label" htmlFor="sel-client-name">
              Your Name
            </label>
            <input
              id="sel-client-name"
              className="input"
              style={{ marginBottom: 12 }}
              type="text"
              placeholder="e.g. Alex & Jordan"
              value={selName}
              onChange={(e) => setSelName(e.target.value)}
              required
            />
            <label className="field-label" htmlFor="sel-client-email">
              Your Email
            </label>
            <input
              id="sel-client-email"
              className="input"
              style={{ marginBottom: 12 }}
              type="email"
              placeholder="you@example.com"
              value={selEmail}
              onChange={(e) => setSelEmail(e.target.value)}
              required
            />
            <label className="field-label" htmlFor="sel-client-notes">
              Notes (Optional)
            </label>
            <textarea
              id="sel-client-notes"
              className="input textarea"
              style={{ marginBottom: 12 }}
              placeholder="Album picks, print sizes, or retouching notes…"
              value={selNotes}
              onChange={(e) => setSelNotes(e.target.value)}
            />
            {selErr && <div className="error-msg">{selErr}</div>}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-pill"
                onClick={() => exportCsv(favItems)}
              >
                Export CSV
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-pill"
                disabled={selSubmitting}
              >
                {selSubmitting ? "Sending…" : "Send Selection →"}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeLbItem && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIdx(-1);
          }}
          onTouchStart={(e) => {
            if (e.changedTouches?.[0]) touchStartX.current = e.changedTouches[0].clientX;
          }}
          onTouchEnd={(e) => {
            if (!e.changedTouches?.[0] || items.length < 2) return;
            const dx = e.changedTouches[0].clientX - touchStartX.current;
            if (Math.abs(dx) > 48) {
              setLightboxIdx((i) =>
                dx < 0
                  ? (i + 1) % items.length
                  : (i - 1 + items.length) % items.length
              );
            }
          }}
        >
          <button
            className="lb-close"
            type="button"
            aria-label="Close"
            onClick={() => setLightboxIdx(-1)}
          >
            &times;
          </button>
          {items.length > 1 && (
            <button
              className="lb-nav lb-prev"
              type="button"
              aria-label="Previous"
              onClick={() =>
                setLightboxIdx((i) => (i - 1 + items.length) % items.length)
              }
            >
              &#8249;
            </button>
          )}
          <div className="lb-stage">
            {activeLbItem.type === "video" ? (
              toEmbedUrl(activeLbItem.url) ? (
                <iframe
                  src={toEmbedUrl(activeLbItem.url)}
                  allow="autoplay; fullscreen"
                  allowFullScreen
                  title={activeLbItem.title || activeLbItem.filename}
                />
              ) : (
                <video
                  src={activeLbItem.cdn_url || activeLbItem.url}
                  controls
                  autoPlay
                  playsInline
                />
              )
            ) : (
              <img
                key={activeLbItem.id}
                className={lbImgReady ? "lb-ready" : "lb-loading"}
                onLoad={() => setLbImgReady(true)}
                onError={() => setLbImgReady(true)}
                src={
                  (activeLbItem.cdn_url || activeLbItem.url).startsWith("/cdn/media/")
                    ? `${activeLbItem.cdn_url || activeLbItem.url}?w=1400${activeLbItem.size_bytes ? `&v=${activeLbItem.size_bytes}` : ""}`
                    : activeLbItem.cdn_url || activeLbItem.url
                }
                alt={activeLbItem.title || activeLbItem.filename}
              />
            )}
          </div>
          {items.length > 1 && (
            <button
              className="lb-nav lb-next"
              type="button"
              aria-label="Next"
              onClick={() => setLightboxIdx((i) => (i + 1) % items.length)}
            >
              &#8250;
            </button>
          )}
          <div className="lb-bar">
            <div>
              <div className="lb-title">
                {activeLbItem.title || activeLbItem.filename || ""}
              </div>
              <div className="lb-caption">{activeLbItem.caption || ""}</div>
              {formatMediaDetails(activeLbItem) && (
                <div
                  className="lb-caption"
                  style={{ opacity: 0.78, fontSize: 12, marginTop: 2 }}
                >
                  {formatMediaDetails(activeLbItem)}
                </div>
              )}
            </div>
            <div className="lb-actions">
              {gallery.allow_likes && (
                <button
                  className={`lb-btn ${activeLbItem.liked ? "liked" : ""}`}
                  type="button"
                  onClick={() => toggleLike(activeLbItem.id)}
                >
                  <span>{activeLbItem.liked ? "♥" : "♡"}</span>
                  <span>{activeLbItem.likes_count || 0}</span>
                </button>
              )}
              {gallery.allow_downloads && (
                <button
                  type="button"
                  className="lb-btn"
                  onClick={(e) => handleSingleDownload(activeLbItem, e)}
                >
                  ↓ Original
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {toastMsg && <div className="gal-toast">{toastMsg}</div>}
    </div>
  );
}
