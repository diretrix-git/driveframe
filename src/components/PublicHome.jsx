import { useEffect, useRef, useState } from "react";

export default function PublicHome() {
  const [galleries, setGalleries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);
  const sliderRef = useRef(null);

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

  function updateSplitFromClientX(clientX) {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(8, Math.min(92, Math.round(pct * 10) / 10)));
  }

  const heroImages = [
    "/static/examples/colorful-interior.webp",
    "/static/examples/modern-wooden-house.webp",
    "/static/examples/brunching-in-style.webp",
    "/static/examples/a-j-wedding.webp",
    "/static/examples/selfcare-details.webp",
    "/static/examples/jungle-escape.webp",
  ];

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a" }}>
      {/* Sticky Floating Pill Navbar */}
      <div
        style={{
          position: "sticky",
          top: 16,
          zIndex: 40,
          padding: "16px 20px 0",
        }}
      >
        <header
          style={{
            maxWidth: 1120,
            margin: "0 auto",
            background: "rgba(255, 255, 255, 0.92)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
            border: "1px solid #e2e8f0",
            borderRadius: 18,
            padding: "12px 20px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            boxShadow: "0 8px 28px rgba(15, 23, 42, 0.06)",
            flexWrap: "wrap",
          }}
        >
          <a
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              textDecoration: "none",
            }}
          >
            <img
              src="/static/logo_text.svg?v=4"
              alt="DriveFrame"
              style={{ height: 26, display: "block" }}
            />
          </a>

          <nav
            style={{
              display: "flex",
              alignItems: "center",
              gap: 20,
              flexWrap: "wrap",
            }}
          >
            <a
              href="#examples"
              style={{
                color: "#334155",
                textDecoration: "none",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              Examples
            </a>
            <a
              href="/editor?mode=login"
              style={{
                color: "#334155",
                textDecoration: "none",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              Sign In
            </a>
            <a
              href="/editor?mode=register"
              style={{
                color: "#334155",
                textDecoration: "none",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              Sign Up
            </a>
            <a
              href="/editor"
              style={{
                background: "#0f172a",
                color: "#ffffff",
                textDecoration: "none",
                fontSize: 14,
                fontWeight: 600,
                padding: "10px 18px",
                borderRadius: 10,
                whiteSpace: "nowrap",
              }}
            >
              Try the Editor!
            </a>
          </nav>
        </header>
      </div>

      {/* Hero Section */}
      <section
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          padding: "56px 20px 44px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 44,
          alignItems: "center",
        }}
      >
        <div>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: "#475569",
              textTransform: "uppercase",
              marginBottom: 14,
            }}
          >
            CLOUD STORAGE GALLERY
          </div>
          <h1
            style={{
              fontSize: "clamp(34px, 4.6vw, 52px)",
              lineHeight: 1.08,
              fontWeight: 800,
              letterSpacing: "-0.03em",
              margin: "0 0 18px",
              color: "#0f172a",
            }}
          >
            Google Drive photo galleries for client delivery
          </h1>
          <p
            style={{
              fontSize: 17,
              lineHeight: 1.6,
              color: "#475569",
              margin: "0 0 28px",
              maxWidth: 480,
            }}
          >
            Turn a Google Drive folder into a professional, branded photo &amp;
            video gallery your clients can view, like, and download.
          </p>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <a
              href="/editor"
              style={{
                background: "#0f172a",
                color: "#ffffff",
                textDecoration: "none",
                fontSize: 15,
                fontWeight: 600,
                padding: "13px 24px",
                borderRadius: 10,
              }}
            >
              Try the Editor!
            </a>
            <a
              href="#examples"
              style={{
                background: "#cbd5e1",
                color: "#0f172a",
                textDecoration: "none",
                fontSize: 15,
                fontWeight: 600,
                padding: "13px 24px",
                borderRadius: 10,
              }}
            >
              See examples
            </a>
          </div>
        </div>

        {/* Interactive Before / After Comparison Slider */}
        <div>
          <div
            ref={sliderRef}
            role="slider"
            aria-label="Compare Google Drive vs DriveFrame"
            aria-valuemin={8}
            aria-valuemax={92}
            aria-valuenow={Math.round(splitPct)}
            tabIndex={0}
            onPointerDown={(e) => {
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
              updateSplitFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!dragging) return;
              updateSplitFromClientX(e.clientX);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setSplitPct((p) => Math.max(8, p - 5));
              if (e.key === "ArrowRight") setSplitPct((p) => Math.min(92, p + 5));
            }}
            style={{
              position: "relative",
              borderRadius: 16,
              overflow: "hidden",
              border: "1px solid #e2e8f0",
              background: "#ffffff",
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.1)",
              aspectRatio: "16 / 10",
              userSelect: "none",
              touchAction: "none",
              cursor: "ew-resize",
            }}
          >
            {/* Right Layer: Google Drive + DriveFrame Masonry */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "#ffffff",
                padding: 10,
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 8,
                pointerEvents: "none",
              }}
            >
              {heroImages.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  draggable={false}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    borderRadius: 8,
                  }}
                />
              ))}
            </div>

            {/* Left Layer: Plain Google Drive Folder Mock */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "#ffffff",
                clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                pointerEvents: "none",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#334155",
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 2,
                    background: "#22c55e",
                    display: "inline-block",
                  }}
                />
                Drive · Colorful interior
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 8,
                  flex: 1,
                }}
              >
                {heroImages.map((src, i) => (
                  <div
                    key={i}
                    style={{
                      background: "#f1f5f9",
                      borderRadius: 8,
                      padding: 6,
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10,
                        color: "#475569",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      IMG_{9720 + i}.JPG
                    </div>
                    <img
                      src={src}
                      alt=""
                      draggable={false}
                      style={{
                        width: "100%",
                        flex: 1,
                        minHeight: 0,
                        objectFit: "cover",
                        borderRadius: 4,
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Divider Handle */}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${splitPct}%`,
                width: 2,
                background: "#0f172a",
                transform: "translateX(-50%)",
                pointerEvents: "none",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "50%",
                  left: "50%",
                  transform: "translate(-50%, -50%)",
                  width: 34,
                  height: 34,
                  borderRadius: "50%",
                  background: "#0f172a",
                  color: "#fff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 13,
                  fontWeight: 700,
                  boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
                }}
              >
                ‹›
              </div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-around",
              fontSize: 13,
              color: "#64748b",
              marginTop: 10,
            }}
          >
            <span>Google Drive</span>
            <span>Google Drive + DriveFrame</span>
          </div>
        </div>
      </section>

      {/* Public Galleries Section */}
      <main
        id="examples"
        style={{ maxWidth: 1120, margin: "0 auto", padding: "24px 20px 64px" }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            marginBottom: 20,
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2 style={{ margin: "0 0 4px", fontSize: 24 }}>Public Galleries</h2>
            <p style={{ margin: 0, color: "#64748b", fontSize: 14 }}>
              Open any gallery directly — no sign-in required.
            </p>
          </div>
          <a className="btn btn-primary btn-sm" href="/editor">
            + Add Gallery
          </a>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <div className="spinner" style={{ margin: "0 auto 12px" }} />
            <p style={{ margin: 0, color: "var(--muted)" }}>
              Loading public galleries…
            </p>
          </div>
        ) : error ? (
          <div className="card" style={{ textAlign: "center", padding: 40 }}>
            <p style={{ color: "#dc2626", marginBottom: 14 }}>{error}</p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={loadPublic}
            >
              Retry
            </button>
          </div>
        ) : galleries.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <h3 style={{ margin: "0 0 8px" }}>No public galleries yet</h3>
            <p style={{ color: "var(--muted)", margin: "0 0 16px" }}>
              Open the Studio Editor to create a gallery or sync a Google Drive
              folder.
            </p>
            <a className="btn btn-primary btn-sm" href="/editor">
              Open Studio Editor
            </a>
          </div>
        ) : (
          <div className="gallery-grid">
            {galleries.map((g) => (
              <article key={g.id} className="gal-card">
                <a
                  href={`/gallery/${encodeURIComponent(g.slug)}`}
                  className="gal-cover"
                  style={{ display: "block" }}
                >
                  <img
                    src={g.cover_url || "/static/examples/a-j-wedding.webp"}
                    alt={g.title}
                    loading="lazy"
                  />
                </a>
                <div className="gal-body">
                  <h3 style={{ margin: "0 0 6px" }}>{g.title}</h3>
                  <div className="gal-meta">
                    {g.items_count} items · {g.views_count} views ·{" "}
                    {g.likes_count} likes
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

      <footer
        className="gal-footer"
        style={{ padding: "24px 20px", textAlign: "center" }}
      >
        <strong>DriveFrame</strong> · <a href="/editor">Studio Editor</a> ·{" "}
        <a href="/privacy">Privacy Policy</a> ·{" "}
        <a href="/terms">Terms of Service</a>
      </footer>
    </div>
  );
}
