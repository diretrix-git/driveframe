import { useEffect, useRef, useState } from "react";
import { apiRequest, uploadMultipartWithProgress } from "../api/client";
import { formatMediaDetails } from "../utils/mediaMeta";

export default function EditorWorkspace({
  galleryId,
  onBack,
  onOpenDriveBrowser,
  onRefreshGalleries,
  onToast,
}) {
  const [gallery, setGallery] = useState(null);
  const [items, setItems] = useState([]);
  const [activeTab, setActiveTab] = useState("media");
  const [previewViewport, setPreviewViewport] = useState("desktop");
  const [mobileShowPreview, setMobileShowPreview] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [settingCoverId, setSettingCoverId] = useState("");
  const [savingDesign, setSavingDesign] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState(null);
  const [draggedIdx, setDraggedIdx] = useState(null);
  const draggedIdxRef = useRef(null);
  const [dropTargetIdx, setDropTargetIdx] = useState(null);
  const [dragFilesOver, setDragFilesOver] = useState(false);

  // Media URL form
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaTitle, setMediaTitle] = useState("");
  const [mediaType, setMediaType] = useState("video");

  // Design form state (synced to live preview on every keystroke)
  const [design, setDesign] = useState({
    title: "",
    slug: "",
    description: "",
    layout: "masonry",
    theme: "light",
    columns: 3,
    brand_name: "",
    brand_url: "",
    hide_branding: false,
    show_filenames: false,
  });

  // Privacy form state
  const [privacy, setPrivacy] = useState({
    privacy: "public",
    expires_at: "",
    password: "",
    allow_downloads: true,
    allow_bulk_download: true,
    allow_likes: true,
    allow_client_selections: true,
  });

  // Drive & Email Invite state
  const [driveInput, setDriveInput] = useState("");
  const [inviteTo, setInviteTo] = useState("");
  const [inviteMsg, setInviteMsg] = useState("");
  const [invitePw, setInvitePw] = useState("");

  // Selections & Analytics
  const [selections, setSelections] = useState(null);
  const [analytics, setAnalytics] = useState(null);

  const iframeRef = useRef(null);
  const fileInputRef = useRef(null);

  function syncFormsFromGallery(g) {
    setDesign({
      title: g.title || "",
      slug: g.slug || "",
      description: g.description || "",
      layout: g.layout || "masonry",
      theme: g.theme || "light",
      columns: Number(g.columns) || 3,
      brand_name: g.brand_name || "",
      brand_url: g.brand_url || "",
      hide_branding: Boolean(g.hide_branding),
      show_filenames: Boolean(g.show_filenames),
    });
    setPrivacy({
      privacy: g.privacy || "public",
      expires_at: g.expires_at ? g.expires_at.slice(0, 10) : "",
      password: "",
      allow_downloads: Boolean(g.allow_downloads),
      allow_bulk_download: g.allow_bulk_download !== false,
      allow_likes: Boolean(g.allow_likes),
      allow_client_selections: g.allow_client_selections !== false,
    });
    setDriveInput(g.drive_folder_url || "");
  }

  async function loadGallery() {
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(galleryId)}`
      );
      setGallery(data.gallery);
      setItems(data.items || []);
      syncFormsFromGallery(data.gallery);
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function loadSelections() {
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(galleryId)}/selections`
      );
      setSelections(data.selections || []);
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function loadAnalytics() {
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(galleryId)}/analytics`
      );
      setAnalytics(data);
    } catch (err) {
      onToast(err.message, true);
    }
  }

  useEffect(() => {
    loadGallery();
  }, [galleryId]);

  useEffect(() => {
    if (activeTab === "selections") loadSelections();
    if (activeTab === "analytics") loadAnalytics();
  }, [activeTab]);

  // Push live preview updates whenever design, privacy toggles, or items change
  function pushLivePreview(nextDesign = design, nextPrivacy = privacy, nextItems = items) {
    const win = iframeRef.current?.contentWindow;
    if (!win || !gallery) return;
    win.postMessage(
      {
        type: "PICSPOT_LIVE_PREVIEW",
        gallery: {
          ...gallery,
          ...nextDesign,
          allow_downloads: nextPrivacy.allow_downloads,
          allow_bulk_download: nextPrivacy.allow_bulk_download,
          allow_likes: nextPrivacy.allow_likes,
          allow_client_selections: nextPrivacy.allow_client_selections,
        },
        items: nextItems,
      },
      window.location.origin
    );
  }

  useEffect(() => {
    pushLivePreview(design, privacy, items);
  }, [design, privacy.allow_downloads, privacy.allow_bulk_download, privacy.allow_likes, privacy.allow_client_selections, items]);

  async function handleMultipartUpload(fileList) {
    if (!fileList || fileList.length === 0) return;
    setUploadProgress(5);
    try {
      const data = await uploadMultipartWithProgress(
        gallery.id,
        fileList,
        (pct) => setUploadProgress(pct)
      );
      setUploadProgress(0);
      await loadGallery();
      onRefreshGalleries?.();
      onToast(`Uploaded ${data.items.length} file(s)!`);
    } catch (err) {
      setUploadProgress(0);
      onToast(err.message, true);
    }
  }

  async function handleAddMediaUrl(e) {
    e.preventDefault();
    try {
      const res = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/items/url`,
        {
          method: "POST",
          body: JSON.stringify({
            url: mediaUrl.trim(),
            title: mediaTitle.trim(),
            type: mediaType,
          }),
        }
      );
      setMediaUrl("");
      setMediaTitle("");
      setItems((prev) => [...prev, res.item]);
      onRefreshGalleries?.();
      onToast("Media added!");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function reorderItem(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= items.length) {
      return;
    }
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setItems(next);
    try {
      await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/items/reorder`,
        {
          method: "PUT",
          body: JSON.stringify({ item_ids: next.map((i) => i.id) }),
        }
      );
      onToast("Order saved");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function handleItemTitleBlur(itemId, newTitle) {
    try {
      await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/items/${encodeURIComponent(itemId)}`,
        { method: "PATCH", body: JSON.stringify({ title: newTitle }) }
      );
      onToast("Title saved");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function handleSetCover(itemId) {
    setSettingCoverId(itemId);
    try {
      await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/items/${encodeURIComponent(itemId)}`,
        { method: "PATCH", body: JSON.stringify({ set_cover: true }) }
      );
      setGallery((g) => ({ ...g, cover_item_id: itemId }));
      onRefreshGalleries?.();
      onToast("Cover updated!");
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setSettingCoverId("");
    }
  }

  async function handleDeleteItem(itemId) {
    try {
      await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/items/${encodeURIComponent(itemId)}`,
        { method: "DELETE" }
      );
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setConfirmDeleteItem(null);
      onRefreshGalleries?.();
      onToast("Item removed");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function runDriveSync(folderUrl = "") {
    const targetFolder = String(folderUrl || "").trim();
    if (!targetFolder && !gallery.drive_folder_id && !gallery.drive_folder_url) {
      onToast("Please paste a Google Drive folder link or ID first.", true);
      return;
    }
    onToast("Syncing with Google Drive…");
    try {
      const res = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/drive-sync`,
        { method: "POST", body: JSON.stringify({ folder_url: folderUrl }) }
      );
      await loadGallery();
      onRefreshGalleries?.();
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.location.reload();
      }
      onToast(
        `Drive synced: +${res.sync.added} new, ${res.sync.total_drive_files} total!`
      );
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function handleSaveDesign(e) {
    e.preventDefault();
    setSavingDesign(true);
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}`,
        { method: "PATCH", body: JSON.stringify(design) }
      );
      setGallery(data.gallery);
      syncFormsFromGallery(data.gallery);
      onToast("Design saved!");
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setSavingDesign(false);
    }
  }

  async function handleSavePrivacy(e) {
    e.preventDefault();
    setSavingPrivacy(true);
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            privacy: privacy.privacy,
            expires_at: privacy.expires_at,
            password: privacy.password || undefined,
            allow_downloads: privacy.allow_downloads,
            allow_bulk_download: privacy.allow_bulk_download,
            allow_likes: privacy.allow_likes,
            allow_client_selections: privacy.allow_client_selections,
          }),
        }
      );
      setGallery(data.gallery);
      syncFormsFromGallery(data.gallery);
      onToast("Privacy settings saved!");
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function handleClearPassword() {
    try {
      const data = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ clear_password: true, privacy: "public" }),
        }
      );
      setGallery(data.gallery);
      setPrivacy((prev) => ({ ...prev, privacy: "public", password: "" }));
      onToast("Password removed");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function handleSendInvite(e) {
    e.preventDefault();
    if (sendingInvite) return;
    setSendingInvite(true);
    try {
      const res = await apiRequest(
        `/api/galleries/${encodeURIComponent(gallery.id)}/share-email`,
        {
          method: "POST",
          body: JSON.stringify({
            to: inviteTo.trim(),
            message: inviteMsg.trim(),
            password_hint: invitePw.trim(),
          }),
        }
      );
      const sentTo = inviteTo.trim();
      setInviteTo("");
      setInviteMsg("");
      setInvitePw("");
      if (res.mail.status === "sent_smtp") {
        onToast(`Invite emailed to ${sentTo}!`);
      } else if (res.mail.status === "smtp_failed_saved_locally") {
        onToast(
          `SMTP delivery failed (${res.mail.error || "check config"}). Saved to Email Outbox.`,
          true
        );
      } else {
        onToast(
          `SMTP not configured — invite saved to Email Outbox for ${sentTo}.`,
          true
        );
      }
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setSendingInvite(false);
    }
  }

  if (!gallery) {
    return (
      <div className="center-loading">
        <div className="spinner" />
        <p>Loading gallery editor…</p>
      </div>
    );
  }

  const previewUrl = `/gallery/${encodeURIComponent(gallery.slug)}?preview=1&noview=1`;
  const shareUrl = `${window.location.origin}/gallery/${gallery.slug}`;
  const tabs = [
    { id: "media", label: `Media (${items.length})` },
    { id: "design", label: "Design" },
    { id: "privacy", label: "Privacy" },
    {
      id: "selections",
      label: `Selections${gallery.selections_count ? ` (${gallery.selections_count})` : ""}`,
    },
    { id: "share", label: "Drive & Email" },
    { id: "analytics", label: "Stats" },
  ];

  return (
    <>
      <div className="mobile-pane-toggle">
        <button
          type="button"
          className={`btn btn-sm ${!mobileShowPreview ? "btn-primary" : ""}`}
          style={{ flex: 1 }}
          onClick={() => setMobileShowPreview(false)}
        >
          Edit Controls
        </button>
        <button
          type="button"
          className={`btn btn-sm ${mobileShowPreview ? "btn-primary" : ""}`}
          style={{ flex: 1 }}
          onClick={() => {
            setMobileShowPreview(true);
            pushLivePreview();
          }}
        >
          Live Preview
        </button>
      </div>

      <div
        className={`editor-workspace ${mobileShowPreview ? "mobile-show-preview" : ""}`}
      >
        <section className="editor-controls-pane">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 10,
            }}
          >
            <button type="button" className="btn btn-sm" onClick={onBack}>
              ← Galleries
            </button>
            {gallery.drive_folder_id ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => runDriveSync("")}
              >
                ↻ Sync Drive Folder
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onOpenDriveBrowser((folderUrl) => runDriveSync(folderUrl))
                }
              >
                📁 Connect Drive Folder
              </button>
            )}
          </div>

          <h1 style={{ margin: "0 0 12px", fontSize: 21, fontWeight: 800 }}>
            {design.title || gallery.title}
          </h1>

          <div className="tabs">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={activeTab === t.id ? "active" : ""}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === "media" && (
            <>
              <div
                className={`dropzone ${dragFilesOver ? "dragover" : ""}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  if (e.dataTransfer?.types?.includes("Files")) {
                    e.preventDefault();
                    setDragFilesOver(true);
                  }
                }}
                onDragLeave={() => setDragFilesOver(false)}
                onDrop={(e) => {
                  if (e.dataTransfer?.files?.length) {
                    e.preventDefault();
                    setDragFilesOver(false);
                    handleMultipartUpload(e.dataTransfer.files);
                  }
                }}
              >
                <h3>
                  Drop photos or 4K videos here (or sync from Google Drive)
                </h3>
                <p>
                  Streaming multipart upload up to 500MB/file · Drag cards below
                  to reorder
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/mp4,video/webm,video/quicktime"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleMultipartUpload(e.target.files);
                    }
                  }}
                />
                <div
                  style={{
                    marginTop: 12,
                    display: "flex",
                    justifyContent: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                  >
                    Upload Files
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDriveBrowser((folderUrl) => runDriveSync(folderUrl));
                    }}
                  >
                    📁 Browse My Google Drive
                  </button>
                </div>
                <div
                  style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    className="input"
                    type="text"
                    placeholder="Or paste any public Google Drive folder link…"
                    style={{ flex: "1 1 220px" }}
                    value={driveInput}
                    onChange={(e) => setDriveInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => runDriveSync(driveInput)}
                  >
                    Import Drive Link
                  </button>
                </div>
              </div>

              {uploadProgress > 0 && (
                <div className="progress-wrap">
                  <div
                    className="progress-bar"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}

              <form
                className="card"
                style={{ marginBottom: 14, padding: 14 }}
                onSubmit={handleAddMediaUrl}
              >
                <div
                  style={{ fontSize: 12, fontWeight: 800, marginBottom: 8 }}
                >
                  Add YouTube / Vimeo / External Media URL
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <input
                    className="input"
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    required
                    style={{ flex: "2 1 180px" }}
                  />
                  <input
                    className="input"
                    type="text"
                    placeholder="Optional title / filename"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    style={{ flex: "1 1 150px" }}
                  />
                  <select
                    className="select"
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value)}
                    style={{ flex: "0 0 92px" }}
                  >
                    <option value="video">Video</option>
                    <option value="image">Image</option>
                  </select>
                  <button className="btn btn-primary btn-sm" type="submit">
                    + Add
                  </button>
                </div>
              </form>

              {items.length === 0 ? (
                <div
                  className="card"
                  style={{ textAlign: "center", color: "var(--muted)" }}
                >
                  No media items yet. Sync a Google Drive folder or drop files
                  above.
                </div>
              ) : (
                <div className="items-grid">
                  {items.map((it, idx) => (
                    <div
                      key={it.id}
                      className={`item-card ${
                        draggedIdx === idx ? "dragging" : ""
                      } ${dropTargetIdx === idx ? "drop-target" : ""}`}
                      draggable
                      onDragStart={(e) => {
                        if (
                          e.target.tagName === "INPUT" ||
                          e.target.tagName === "BUTTON"
                        ) {
                          e.preventDefault();
                          return;
                        }
                        draggedIdxRef.current = idx;
                        setDraggedIdx(idx);
                        e.dataTransfer.effectAllowed = "move";
                        try {
                          e.dataTransfer.setData("text/plain", String(idx));
                        } catch {}
                      }}
                      onDragEnd={() => {
                        draggedIdxRef.current = null;
                        setDraggedIdx(null);
                        setDropTargetIdx(null);
                      }}
                      onDragOver={(e) => {
                        if (draggedIdxRef.current === null) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dropTargetIdx !== idx) setDropTargetIdx(idx);
                      }}
                      onDragLeave={() => setDropTargetIdx(null)}
                      onDrop={(e) => {
                        const from =
                          draggedIdxRef.current !== null
                            ? draggedIdxRef.current
                            : Number(e.dataTransfer.getData("text/plain"));
                        if (Number.isNaN(from) || from === null) return;
                        e.preventDefault();
                        draggedIdxRef.current = null;
                        setDraggedIdx(null);
                        setDropTargetIdx(null);
                        reorderItem(from, idx);
                      }}
                    >
                      <div className="item-thumb">
                        {gallery.cover_item_id === it.id && (
                          <span className="cover-tag">COVER</span>
                        )}
                        <span className="source-tag">
                          {it.source === "drive"
                            ? "DRIVE"
                            : it.type === "video"
                              ? "VIDEO"
                              : `#${idx + 1}`}
                        </span>
                        {it.type === "video" ? (
                          <div
                            style={{
                              width: "100%",
                              height: "100%",
                              background: "#0f172a",
                              color: "#fff",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontWeight: 700,
                              fontSize: 12,
                            }}
                          >
                            ▶ HD VIDEO
                          </div>
                        ) : (
                          <img
                            src={it.cdn_url ? `${it.cdn_url}?w=360${it.size_bytes ? `&v=${it.size_bytes}` : ""}` : it.url}
                            alt={it.title || it.filename}
                            loading="lazy"
                            draggable={false}
                          />
                        )}
                      </div>
                      <div className="item-info">
                        <input
                          className="input"
                          value={it.title || it.filename || ""}
                          placeholder="Title"
                          onChange={(e) => {
                            const val = e.target.value;
                            setItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id ? { ...x, title: val } : x
                              )
                            );
                          }}
                          onBlur={(e) =>
                            handleItemTitleBlur(it.id, e.target.value)
                          }
                        />
                        <div className="item-stats">
                          <span>
                            ♥ {it.likes_count || 0} · ↓{" "}
                            {it.downloads_count || 0}
                          </span>
                          <span>Drag ⠿</span>
                        </div>
                        {formatMediaDetails(it) && (
                          <div
                            className="item-stats"
                            style={{ fontSize: 11, opacity: 0.85 }}
                          >
                            <span>{formatMediaDetails(it)}</span>
                          </div>
                        )}
                        <div className="item-btns">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={idx === 0}
                            onClick={() => reorderItem(idx, idx - 1)}
                            title="Move Earlier"
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={idx === items.length - 1}
                            onClick={() => reorderItem(idx, idx + 1)}
                            title="Move Later"
                          >
                            →
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ flex: 1 }}
                            disabled={settingCoverId === it.id}
                            onClick={() => handleSetCover(it.id)}
                          >
                            {settingCoverId === it.id
                              ? "Saving…"
                              : gallery.cover_item_id === it.id
                              ? "Cover"
                              : "Set Cover"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            aria-label={`Remove ${it.title || it.filename}`}
                            onClick={() => setConfirmDeleteItem(it)}
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === "design" && (
            <form className="card" onSubmit={handleSaveDesign}>
              <p
                style={{ margin: "0 0 12px", fontSize: 12, color: "var(--muted)" }}
              >
                Changes preview live on the right as you edit.
              </p>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="g-title">Gallery Title</label>
                  <input
                    className="input"
                    id="g-title"
                    value={design.title}
                    onChange={(e) =>
                      setDesign({ ...design, title: e.target.value })
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="g-slug">URL Slug</label>
                  <input
                    className="input"
                    id="g-slug"
                    value={design.slug}
                    onChange={(e) =>
                      setDesign({ ...design, slug: e.target.value })
                    }
                    required
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="g-desc">Description</label>
                  <textarea
                    className="textarea"
                    id="g-desc"
                    value={design.description}
                    onChange={(e) =>
                      setDesign({ ...design, description: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="g-layout">Layout</label>
                  <input
                    className="input"
                    type="text"
                    placeholder="Optional title / filename"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    style={{ flex: "1 1 150px" }}
                  />
                  <select
                    className="select"
                    id="g-layout"
                    value={design.layout}
                    onChange={(e) =>
                      setDesign({ ...design, layout: e.target.value })
                    }
                  >
                    <option value="masonry">Masonry</option>
                    <option value="grid">Uniform Grid</option>
                    <option value="justified">Justified Rows</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="g-theme">Theme</label>
                  <input
                    className="input"
                    type="text"
                    placeholder="Optional title / filename"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    style={{ flex: "1 1 150px" }}
                  />
                  <select
                    className="select"
                    id="g-theme"
                    value={design.theme}
                    onChange={(e) =>
                      setDesign({ ...design, theme: e.target.value })
                    }
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="g-cols">Desktop Columns</label>
                  <input
                    className="input"
                    type="text"
                    placeholder="Optional title / filename"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    style={{ flex: "1 1 150px" }}
                  />
                  <select
                    className="select"
                    id="g-cols"
                    value={design.columns}
                    onChange={(e) =>
                      setDesign({ ...design, columns: Number(e.target.value) })
                    }
                  >
                    <option value={2}>2 Columns</option>
                    <option value={3}>3 Columns</option>
                    <option value={4}>4 Columns</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="g-brand-name">Brand Name</label>
                  <input
                    className="input"
                    id="g-brand-name"
                    value={design.brand_name}
                    placeholder="Your Studio Name"
                    onChange={(e) =>
                      setDesign({ ...design, brand_name: e.target.value })
                    }
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="g-brand-url">Brand Website Link</label>
                  <input
                    className="input"
                    id="g-brand-url"
                    value={design.brand_url}
                    placeholder="https://yourstudio.com"
                    onChange={(e) =>
                      setDesign({ ...design, brand_url: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="toggle-row">
                <div>
                  <strong>Remove DriveFrame Branding</strong>
                  <span>
                    Show only your studio name in the gallery header &amp;
                    footer.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={design.hide_branding}
                  onChange={(e) =>
                    setDesign({ ...design, hide_branding: e.target.checked })
                  }
                />
              </div>
              <div className="toggle-row">
                <div>
                  <strong>Show Filenames</strong>
                  <span>
                    Display original filenames under each photo for proofing.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={design.show_filenames}
                  onChange={(e) =>
                    setDesign({ ...design, show_filenames: e.target.checked })
                  }
                />
              </div>

              <button
                className="btn btn-primary"
                style={{ width: "100%", marginTop: 10 }}
                type="submit"
              >
                Save Design Settings
              </button>
            </form>
          )}

          {activeTab === "privacy" && (
            <form className="card" onSubmit={handleSavePrivacy}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="p-privacy">Visibility</label>
                  <input
                    className="input"
                    type="text"
                    placeholder="Optional title / filename"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    style={{ flex: "1 1 150px" }}
                  />
                  <select
                    className="select"
                    id="p-privacy"
                    value={privacy.privacy}
                    onChange={(e) =>
                      setPrivacy({ ...privacy, privacy: e.target.value })
                    }
                  >
                    <option value="public">Public (Anyone with link)</option>
                    <option value="unlisted">Unlisted (Hidden from directory)</option>
                    <option value="private">Private (Only Me)</option>
                    <option value="password">Password Protected</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="p-expires">Expiration Date</label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      className="input"
                      id="p-expires"
                      type="date"
                      value={privacy.expires_at}
                      onChange={(e) =>
                        setPrivacy({ ...privacy, expires_at: e.target.value })
                      }
                    />
                    {privacy.expires_at && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          setPrivacy({ ...privacy, expires_at: "" })
                        }
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="p-password">
                    Gallery Password {gallery.has_password ? "(Set)" : ""}
                  </label>
                  <input
                    className="input"
                    id="p-password"
                    type="password"
                    value={privacy.password}
                    placeholder={
                      gallery.has_password
                        ? "Leave blank to keep current password"
                        : "Enter client password"
                    }
                    onChange={(e) =>
                      setPrivacy({ ...privacy, password: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="toggle-row">
                <div>
                  <strong>Allow Individual Downloads</strong>
                  <span>Visitors can download full-resolution original files.</span>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.allow_downloads}
                  onChange={(e) =>
                    setPrivacy({
                      ...privacy,
                      allow_downloads: e.target.checked,
                    })
                  }
                />
              </div>
              <div className="toggle-row">
                <div>
                  <strong>Allow Bulk ZIP Download</strong>
                  <span>
                    Visitors can download the entire gallery or favorites as a
                    .zip.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.allow_bulk_download}
                  onChange={(e) =>
                    setPrivacy({
                      ...privacy,
                      allow_bulk_download: e.target.checked,
                    })
                  }
                />
              </div>
              <div className="toggle-row">
                <div>
                  <strong>Collect Likes &amp; Favorites</strong>
                  <span>
                    Visitors can heart photos to build a favorites list.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.allow_likes}
                  onChange={(e) =>
                    setPrivacy({ ...privacy, allow_likes: e.target.checked })
                  }
                />
              </div>
              <div className="toggle-row">
                <div>
                  <strong>Allow Client Selection Submissions</strong>
                  <span>
                    Clients can submit hearted picks &amp; notes directly to
                    you.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.allow_client_selections}
                  onChange={(e) =>
                    setPrivacy({
                      ...privacy,
                      allow_client_selections: e.target.checked,
                    })
                  }
                />
              </div>

              <div
                style={{
                  marginTop: 12,
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <button
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  type="submit"
                >
                  Save Privacy Settings
                </button>
                {gallery.has_password && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleClearPassword}
                  >
                    Remove Password
                  </button>
                )}
              </div>
            </form>
          )}

          {activeTab === "selections" && (
            <>
              {!selections ? (
                <div className="card">
                  <div className="spinner" />
                </div>
              ) : selections.length === 0 ? (
                <div
                  className="card"
                  style={{ textAlign: "center", padding: 32 }}
                >
                  <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>
                    No Client Selections Yet
                  </h3>
                  <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                    When clients heart photos and click "Send to Photographer"
                    in your gallery, their picks, Lightroom filter lists, CSVs,
                    and ZIPs appear here.
                  </p>
                </div>
              ) : (
                selections.map((sel) => (
                  <div
                    key={sel.id}
                    className="card"
                    style={{ marginBottom: 12 }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <div>
                        <strong>{sel.client_name}</strong>
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>
                          {sel.client_email} ·{" "}
                          {new Date(sel.created_at).toLocaleString()}
                        </div>
                      </div>
                      <span className="badge badge-orange">
                        ♥ {sel.items.length} picks
                      </span>
                    </div>
                    {sel.notes && (
                      <div className="info-box" style={{ marginBottom: 10 }}>
                        <strong>Notes:</strong> {sel.notes}
                      </div>
                    )}
                    <div className="field">
                      <label>Lightroom Filename Filter</label>
                      <input
                        className="input"
                        readOnly
                        value={sel.lightroom_filter}
                      />
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              sel.lightroom_filter
                            );
                            onToast("Lightroom filter list copied!");
                          } catch {
                            prompt(
                              "Lightroom Filename Filter:",
                              sel.lightroom_filter
                            );
                          }
                        }}
                      >
                        Copy Lightroom List
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const rows = [
                            [
                              "Client Name",
                              "Client Email",
                              "Filename",
                              "Title",
                              "Notes",
                            ],
                            ...sel.items.map((it) => [
                              sel.client_name,
                              sel.client_email,
                              it.filename,
                              it.title || "",
                              sel.notes || "",
                            ]),
                          ];
                          const csv = rows
                            .map((r) =>
                              r
                                .map(
                                  (c) => `"${String(c).replace(/"/g, '""')}"`
                                )
                                .join(",")
                            )
                            .join("\n");
                          const blob = new Blob([csv], {
                            type: "text/csv;charset=utf-8;",
                          });
                          const a = document.createElement("a");
                          a.href = URL.createObjectURL(blob);
                          a.download = `${gallery.slug}-${sel.client_name}-selection.csv`;
                          a.click();
                          URL.revokeObjectURL(a.href);
                        }}
                      >
                        Export CSV
                      </button>
                      <a
                        className="btn btn-sm"
                        href={`/api/galleries/${encodeURIComponent(gallery.id)}/selections/${encodeURIComponent(sel.id)}/zip`}
                      >
                        ↓ Download Picks ZIP
                      </a>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {activeTab === "share" && (
            <>
              <div className="card" style={{ marginBottom: 14 }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>
                  Direct Gallery Link
                </h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    className="input"
                    value={shareUrl}
                    readOnly
                    style={{ flex: "1 1 200px" }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(shareUrl);
                        onToast("Gallery link copied!");
                      } catch {
                        prompt("Copy link:", shareUrl);
                      }
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>

              <form
                className="card"
                style={{ marginBottom: 14 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  runDriveSync(driveInput.trim());
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 15 }}>
                    Google Drive Zero-Copy Sync
                  </h3>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onOpenDriveBrowser((folderUrl) => {
                        setDriveInput(folderUrl);
                        runDriveSync(folderUrl);
                      })
                    }
                  >
                    📁 Browse Folders
                  </button>
                </div>
                <p
                  style={{
                    color: "var(--muted)",
                    fontSize: 12,
                    margin: "0 0 10px",
                  }}
                >
                  Sync photos &amp; videos directly from Google Drive without
                  re-uploading.
                  {gallery.drive_last_synced_at && (
                    <>
                      <br />
                      Last synced:{" "}
                      <strong>
                        {new Date(
                          gallery.drive_last_synced_at
                        ).toLocaleString()}
                      </strong>
                    </>
                  )}
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    className="input"
                    value={driveInput}
                    onChange={(e) => setDriveInput(e.target.value)}
                    placeholder="https://drive.google.com/drive/folders/..."
                    style={{ flex: "1 1 200px" }}
                  />
                  <button type="submit" className="btn btn-primary btn-sm">
                    ↻ Sync Now
                  </button>
                </div>
              </form>

              <form className="card" onSubmit={handleSendInvite}>
                <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>
                  Email Gallery to Client
                </h3>
                <p
                  style={{
                    color: "var(--muted)",
                    fontSize: 12,
                    margin: "0 0 10px",
                  }}
                >
                  Sends a branded HTML invitation via SMTP (and records a copy
                  in your Email Outbox).
                </p>
                <div className="field">
                  <label htmlFor="inv-to">Client Email</label>
                  <input
                    className="input"
                    id="inv-to"
                    type="email"
                    placeholder="client@example.com"
                    value={inviteTo}
                    onChange={(e) => setInviteTo(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-msg">Personal Message (Optional)</label>
                  <textarea
                    className="textarea"
                    id="inv-msg"
                    placeholder="Your photos are ready! Heart your favorites and download high-res copies."
                    value={inviteMsg}
                    onChange={(e) => setInviteMsg(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-pw">
                    Include Password Hint (Optional)
                  </label>
                  <input
                    className="input"
                    id="inv-pw"
                    type="text"
                    placeholder="Only if gallery is password protected"
                    value={invitePw}
                    onChange={(e) => setInvitePw(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: "100%" }}
                >
                  Send Gallery Email →
                </button>
              </form>
            </>
          )}

          {activeTab === "analytics" && (
            <>
              {!analytics ? (
                <div className="card">
                  <div className="spinner" />
                </div>
              ) : (
                <>
                  <div
                    className="stats-grid"
                    style={{
                      gridTemplateColumns: "repeat(2,1fr)",
                      marginBottom: 14,
                    }}
                  >
                    <div className="stat-card">
                      <div className="stat-label">Views</div>
                      <div className="stat-value">
                        {analytics.stats.views}
                      </div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Unique Visitors</div>
                      <div className="stat-value">
                        {analytics.stats.unique_visitors}
                      </div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Likes</div>
                      <div className="stat-value">
                        {analytics.stats.likes}
                      </div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Downloads</div>
                      <div className="stat-value">
                        {analytics.stats.downloads}
                      </div>
                    </div>
                  </div>

                  <div className="card" style={{ marginBottom: 14 }}>
                    <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>
                      Top Performing Media
                    </h3>
                    <div className="event-list">
                      {analytics.top_items.length === 0 ? (
                        <p style={{ color: "var(--muted)", margin: 0 }}>
                          No items yet.
                        </p>
                      ) : (
                        analytics.top_items.map((i) => (
                          <div key={i.id} className="event-row">
                            <span>
                              <strong>{i.title || i.filename}</strong>
                            </span>
                            <span
                              style={{ color: "var(--muted)", fontWeight: 700 }}
                            >
                              ♥ {i.likes_count} · ↓ {i.downloads_count}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="card">
                    <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>
                      Recent Activity
                    </h3>
                    <div className="event-list">
                      {analytics.recent_events.length === 0 ? (
                        <p style={{ color: "var(--muted)", margin: 0 }}>
                          No events yet.
                        </p>
                      ) : (
                        analytics.recent_events.slice(0, 12).map((ev, idx) => (
                          <div key={idx} className="event-row">
                            <span
                              className={`badge ${
                                ev.event_type === "like"
                                  ? "badge-orange"
                                  : ev.event_type.includes("download") ||
                                      ev.event_type === "bulk_zip"
                                    ? "badge-green"
                                    : ""
                              }`}
                            >
                              {ev.event_type}
                            </span>
                            <span style={{ color: "var(--muted)" }}>
                              {new Date(ev.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </section>

        <section className="editor-preview-pane">
          <div className="preview-toolbar">
            <div className="preview-toolbar-title">
              <strong style={{ fontSize: 12, whiteSpace: "nowrap" }}>Live Preview</strong>
              <span className="badge preview-slug-badge">/gallery/{gallery.slug}</span>
            </div>
            <div className="preview-toolbar-actions">
              <button
                type="button"
                className={`btn btn-sm ${
                  previewViewport === "desktop" ? "btn-primary" : ""
                }`}
                onClick={() => setPreviewViewport("desktop")}
              >
                Desktop
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  previewViewport === "mobile" ? "btn-primary" : ""
                }`}
                onClick={() => setPreviewViewport("mobile")}
              >
                Mobile
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Reload preview"
                onClick={() => iframeRef.current?.contentWindow?.location?.reload()}
              >
                ↻
              </button>
              <a
                className="btn btn-sm"
                href={`/gallery/${encodeURIComponent(gallery.slug)}`}
                target="_blank"
                rel="noreferrer"
              >
                Open ↗
              </a>
            </div>
          </div>
          <div className="preview-stage">
            <iframe
              ref={iframeRef}
              className={`preview-frame ${
                previewViewport === "mobile" ? "viewport-mobile" : ""
              }`}
              src={previewUrl}
              title="Live Gallery Preview"
            />
          </div>
        </section>
      </div>

      {confirmDeleteItem && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteItem(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Remove Media Item?</h3>
            <p style={{ color: "var(--muted)", fontSize: 14 }}>
              Remove <strong>{confirmDeleteItem.title || confirmDeleteItem.filename}</strong> from this gallery?
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" className="btn btn-sm" onClick={() => setConfirmDeleteItem(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => handleDeleteItem(confirmDeleteItem.id)}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
