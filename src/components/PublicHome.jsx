import { useEffect, useState } from "react";

export default function PublicHome() {
  const [galleries, setGalleries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadPublic() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/public/galleries");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not load galleries.");
      setGalleries(data.galleries || []);
    } catch (err) {
      setError(err.message || "Could not load galleries.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPublic();
  }, []);

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a" }}>
      <header className="topbar">
        <a className="brand" href="/">
          <img
            src="/static/logo_text.svg?v=3"
            alt="ShutterSync"
            style={{ height: 26 }}
          />
        </a>
        <div className="topbar-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="btn btn-sm" href="/editor?mode=login">
            Sign In
          </a>
          <a className="btn btn-sm" href="/editor?mode=register">
            Sign Up
          </a>
          <a className="btn btn-primary btn-sm" href="/editor">
            + Add Gallery
          </a>
        </div>
      </header>

      <main className="main-wrap" style={{ maxWidth: 1160, margin: "0 auto", padding: "32px 20px 64px" }}>
        <div className="page-head" style={{ marginBottom: 24 }}>
          <div>
            <h1 style={{ margin: "0 0 6px" }}>Public Galleries</h1>
            <p style={{ margin: 0, color: "var(--muted)" }}>
              Browse client photo &amp; video galleries powered by Google Drive and ShutterSync CDN — no login required.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <div className="spinner" style={{ margin: "0 auto 12px" }} />
            <p style={{ margin: 0, color: "var(--muted)" }}>Loading public galleries…</p>
          </div>
        ) : error ? (
          <div className="card" style={{ textAlign: "center", padding: 40 }}>
            <p style={{ color: "#dc2626", marginBottom: 14 }}>{error}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={loadPublic}>
              Retry
            </button>
          </div>
        ) : galleries.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <h3 style={{ margin: "0 0 8px" }}>No public galleries yet</h3>
            <p style={{ color: "var(--muted)", margin: "0 0 16px" }}>
              Open the Studio Editor to create a gallery or sync a Google Drive folder.
            </p>
            <a className="btn btn-primary btn-sm" href="/editor">
              Open Studio Editor
            </a>
          </div>
        ) : (
          <div className="gallery-grid">
            {galleries.map((g) => (
              <article key={g.id} className="gal-card">
                <a href={`/gallery/${encodeURIComponent(g.slug)}`} className="gal-cover" style={{ display: "block" }}>
                  <img
                    src={g.cover_url || "/static/examples/a-j-wedding.webp"}
                    alt={g.title}
                    loading="lazy"
                  />
                </a>
                <div className="gal-body">
                  <h3 style={{ margin: "0 0 6px" }}>{g.title}</h3>
                  <div className="gal-meta">
                    {g.items_count} items · {g.views_count} views · {g.likes_count} likes
                  </div>
                  {g.brand_name && (
                    <div className="gal-meta">By {g.brand_name}</div>
                  )}
                  <div className="gal-actions" style={{ marginTop: 12 }}>
                    <a
                      className="btn btn-primary btn-sm"
                      href={`/gallery/${encodeURIComponent(g.slug)}`}
                    >
                      Open Gallery →
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <footer className="gal-footer" style={{ padding: "24px 20px", textAlign: "center" }}>
        <strong>ShutterSync</strong> · <a href="/editor">Studio Editor</a> ·{" "}
        <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>
      </footer>
    </div>
  );
}
