import { useState } from "react";
import { apiRequest } from "../api/client";

export default function Dashboard({
  galleries,
  pendingDrive,
  onClearPendingDrive,
  onOpenDriveBrowser,
  onGalleryCreated,
  onOpenGallery,
  onRefreshGalleries,
  onToast,
}) {
  const [title, setTitle] = useState("");
  const [driveUrl, setDriveUrl] = useState(pendingDrive || "");
  const [privacy, setPrivacy] = useState("public");
  const [createPassword, setCreatePassword] = useState("");
  const [creating, setCreating] = useState(false);

  const totalViews = galleries.reduce((s, g) => s + (g.views_count || 0), 0);
  const totalLikes = galleries.reduce((s, g) => s + (g.likes_count || 0), 0);
  const totalDownloads = galleries.reduce(
    (s, g) => s + (g.downloads_count || 0),
    0
  );

  async function handleCreate(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const data = await apiRequest("/api/galleries", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          drive_folder_url: driveUrl.trim(),
          privacy,
          password: privacy === "password" ? createPassword : "",
        }),
      });
      setTitle("");
      setDriveUrl("");
      setPrivacy("public");
      setCreatePassword("");
      onClearPendingDrive();
      window.history.replaceState({}, "", "/editor");
      await onRefreshGalleries();
      onGalleryCreated(data.gallery.id);
      if (data.drive_sync) {
        onToast(`Synced ${data.drive_sync.added} file(s) from Google Drive!`);
      } else if (data.drive_warning) {
        onToast(data.drive_warning, true);
      } else {
        onToast("Gallery created!");
      }
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("Delete this gallery and its uploaded files?")) return;
    try {
      await apiRequest(`/api/galleries/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await onRefreshGalleries();
      onToast("Gallery deleted");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your Galleries</h1>
          <p>
            Zero-copy Google Drive sync, fast gallery delivery, live
            split-pane preview, and client analytics.
          </p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Galleries</div>
          <div className="stat-value">{galleries.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Views</div>
          <div className="stat-value">{totalViews}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Likes</div>
          <div className="stat-value">{totalLikes}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Downloads</div>
          <div className="stat-value">{totalDownloads}</div>
        </div>
      </div>

      <form className="create-bar" onSubmit={handleCreate}>
        <h2 className="create-bar-title">
          Create a New Gallery — Paste a Drive folder link, browse Drive, or
          upload directly
        </h2>
        <input
          className="input"
          type="text"
          placeholder="Gallery title (e.g. Summer Wedding)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <input
          className="input"
          type="text"
          placeholder="Optional Google Drive folder link or ID"
          value={driveUrl}
          onChange={(e) => setDriveUrl(e.target.value)}
        />
        <select
          className="select"
          aria-label="Gallery visibility"
          value={privacy}
          onChange={(e) => setPrivacy(e.target.value)}
        >
          <option value="public">🌐 Public</option>
          <option value="unlisted">🔗 Unlisted</option>
          <option value="private">🔒 Private (Only Me)</option>
          <option value="password">🔑 Password</option>
        </select>
        {privacy === "password" && (
          <input
            className="input"
            type="password"
            aria-label="Gallery password"
            placeholder="Set gallery password"
            value={createPassword}
            onChange={(e) => setCreatePassword(e.target.value)}
            required
          />
        )}
        <button
          type="button"
          className="btn"
          onClick={() =>
            onOpenDriveBrowser((folderUrl, folderName) => {
              setDriveUrl(folderUrl);
              if (!title.trim()) setTitle(folderName);
            })
          }
        >
          📁 Browse Drive
        </button>
        <button className="btn btn-primary" type="submit" disabled={creating}>
          {creating ? "Creating…" : "+ Create Gallery"}
        </button>
      </form>

      {galleries.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 44 }}>
          <h3 style={{ margin: "0 0 8px" }}>No galleries yet</h3>
          <p style={{ color: "var(--muted)", margin: 0 }}>
            Create your first gallery above to sync from Google Drive or upload
            files.
          </p>
        </div>
      ) : (
        <div className="gallery-grid">
          {galleries.map((g) => (
            <article key={g.id} className="gal-card">
              <div className="gal-cover">
                <img
                  src={g.cover_url || "/static/examples/driveframe-demo.webp"}
                  alt={g.title}
                  loading="lazy"
                />
                <span className="privacy-pill">
                  {g.privacy === "password"
                    ? "🔑 Password"
                    : g.privacy === "private"
                    ? "🔒 Private"
                    : g.privacy === "unlisted"
                    ? "🔗 Unlisted"
                    : "🌐 Public"}
                </span>
              </div>
              <div className="gal-body">
                <h3>{g.title}</h3>
                <div className="gal-meta">
                  {g.items_count} items · {g.views_count} views ·{" "}
                  {g.likes_count} likes · {g.downloads_count} downloads
                  {g.selections_count ? ` · ★ ${g.selections_count} picks` : ""}
                </div>
                <div className="gal-meta">/gallery/{g.slug}</div>
                <div className="gal-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenGallery(g.id)}
                  >
                    Edit Live
                  </button>
                  <a
                    className="btn btn-sm"
                    href={`/gallery/${encodeURIComponent(g.slug)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open ↗
                  </a>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: "auto" }}
                    onClick={() => handleDelete(g.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
