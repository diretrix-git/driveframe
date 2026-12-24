import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";

export default function DriveBrowserModal({ isOpen, onClose, onSelectFolder }) {
  const [query, setQuery] = useState("");
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadFolders(q = "") {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(
        `/api/drive/folders?q=${encodeURIComponent(q)}`
      );
      setFolders(data.folders || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      loadFolders("");
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-head">
          <h2 id="drive-modal-title">Browse Google Drive Folders</h2>
          <button
            type="button"
            className="modal-close"
            aria-label="Close"
            onClick={onClose}
          >
            &times;
          </button>
        </div>
        <p className="modal-sub">
          Select any folder from your Google Drive to sync photos &amp; videos
          directly with zero re-uploading.
        </p>
        <div className="drive-search-bar">
          <input
            className="input"
            type="text"
            placeholder="Search folders by name…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") loadFolders(query);
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => loadFolders(query)}
          >
            Search
          </button>
        </div>
        <div className="drive-folders-list">
          {loading ? (
            <div style={{ padding: 24, textAlign: "center" }}>
              <div className="spinner" style={{ margin: "0 auto" }} />
            </div>
          ) : error ? (
            <div className="info-box">
              <p style={{ margin: "0 0 10px" }}>
                <strong>{error}</strong>
              </p>
              <a className="btn btn-primary btn-sm" href="/api/auth/google">
                Connect Google Drive via OAuth →
              </a>
            </div>
          ) : folders.length === 0 ? (
            <p
              style={{
                textAlign: "center",
                color: "var(--muted)",
                fontSize: 13,
              }}
            >
              No matching folders found in your Google Drive.
            </p>
          ) : (
            folders.map((f) => (
              <div key={f.id} className="drive-folder-row">
                <div>
                  <strong style={{ fontSize: 13 }}>📁 {f.name}</strong>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                    {f.id}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onSelectFolder(f.folder_url, f.name);
                    onClose();
                  }}
                >
                  Select Folder
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
