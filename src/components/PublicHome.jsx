import { useEffect, useRef, useState } from "react";
import BrandWordmark from "./BrandWordmark";
import { navigate } from "../utils/nav";
import { clearCachedAuth, getCachedAuth, setCachedAuth } from "../utils/authCache";

const STEPS = [
  {
    num: "01",
    title: "Paste your Google Drive link",
    desc: "Connect any Google Drive folder with photos or HD/4K videos—no re-uploading or duplicate cloud storage needed.",
  },
  {
    num: "02",
    title: "Customize layout & privacy",
    desc: "Pick Masonry, Uniform Grid, or Justified rows, choose Light or Dark theme, and set Public, Private, or Password protection.",
  },
  {
    num: "03",
    title: "Deliver to your client",
    desc: "Share one clean link. Clients browse fast WebP previews, favorite their picks, and download full-resolution ZIPs.",
  },
];

const FEATURES = [
  {
    title: "Zero-Copy Drive Sync",
    desc: "Keep your originals safely in Google Drive. Sync new edits or remove selects with a single click.",
  },
  {
    title: "Crisp, Fast Previews",
    desc: "Every photo is automatically resized and served in lightweight WebP so large shoots load smoothly on mobile.",
  },
  {
    title: "Client Favorites & Picks",
    desc: "Clients heart their favorite shots and submit album or retouching notes directly to your studio.",
  },
  {
    title: "One-Click Bulk ZIP",
    desc: "Let clients download the entire gallery or just their favorited picks as a clean ZIP archive.",
  },
  {
    title: "Private & Password Links",
    desc: "Keep client shoots private, unlisted, password-protected, or set an automatic expiration date.",
  },
  {
    title: "Your Studio Brand",
    desc: "Add your studio name, website link, and custom domain—with zero watermarks or DriveFrame branding.",
  },
];

const FAQS = [
  {
    q: "Do my clients need a Google account or DriveFrame login?",
    a: "No. Public, unlisted, and password-protected galleries open directly in any browser without signing in.",
  },
  {
    q: "Where are my original photos and videos stored?",
    a: "Your originals stay in your Google Drive. DriveFrame only caches optimized preview images so your galleries load fast.",
  },
  {
    q: "Can clients pick favorites for an album or retouching?",
    a: "Yes. Clients can tap the heart icon on any photo, filter by My Favorites, and send their selection with notes directly to you.",
  },
  {
    q: "How much does DriveFrame cost?",
    a: "All studio features are completely free—no per-gigabyte fees, no watermarks, and no commissions.",
  },
];

const HERO_IMAGES = [
  "/static/examples/colorful-interior.webp",
  "/static/examples/modern-wooden-house.webp",
  "/static/examples/brunching-in-style.webp",
  "/static/examples/a-j-wedding.webp",
  "/static/examples/selfcare-details.webp",
  "/static/examples/jungle-escape.webp",
];

export default function PublicHome() {
  const initialAuth = getCachedAuth();
  const [galleries, setGalleries] = useState([]);
  const [authUser, setAuthUser] = useState(initialAuth?.user || null);
  const [authLoading, setAuthLoading] = useState(!initialAuth);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [driveInput, setDriveInput] = useState("");
  const [driveError, setDriveError] = useState("");
  const [openFaq, setOpenFaq] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [parallaxY, setParallaxY] = useState(0);
  const [loadedCovers, setLoadedCovers] = useState({});
  const sliderRef = useRef(null);

  const sliderPhotos = [
    { src: "/static/slider/drive-1.webp", name: "IMG_9720.JPG" },
    { src: "/static/slider/drive-2.webp", name: "IMG_9721.JPG" },
    { src: "/static/slider/drive-3.webp", name: "IMG_9722.JPG" },
    { src: "/static/slider/drive-4.webp", name: "IMG_9723.JPG" },
    { src: "/static/slider/drive-5.webp", name: "IMG_9724.JPG" },
    { src: "/static/slider/drive-6.webp", name: "IMG_9726.JPG" },
  ];

  async function loadPublic() {
    setLoading(true);
    setError("");
    const authTimer = setTimeout(() => setAuthLoading(false), 650);
    const mePromise = fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((meData) => {
        clearTimeout(authTimer);
        if (meData) {
          setAuthUser(meData.user || null);
          setAvatarFailed(false);
          setCachedAuth(meData.user || null, meData.csrf_token || "", meData.google_oauth || null);
        }
        setAuthLoading(false);
      })
      .catch(() => {
        clearTimeout(authTimer);
        setAuthLoading(false);
      });

    try {
      const pubRes = await fetch("/api/public/galleries");
      const data = await pubRes.json().catch(() => ({}));
      if (!pubRes.ok) throw new Error(data.error || "Could not load galleries.");
      setGalleries(data.galleries || []);
    } catch (err) {
      setError(err.message || "Could not load galleries.");
    } finally {
      setLoading(false);
    }
    await mePromise;
  }

  async function handleSignOut() {
    const token = getCachedAuth()?.csrf_token || "";
    clearCachedAuth();
    setAuthUser(null);
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: token ? { "X-CSRF-Token": token } : {},
    }).catch(() => {});
  }

  useEffect(() => {
    loadPublic();
    const preloadUrls = [
      "/static/slider/drive-folder.webp",
      ...sliderPhotos.map((item) => item.src),
    ];
    for (const url of preloadUrls) {
      const img = new Image();
      img.src = url;
    }
    if (window.location.hash) {
      setTimeout(() => {
        const target = document.querySelector(window.location.hash);
        if (target) target.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  }, []);

  // Scroll shrink/blur nav + subtle hero parallax (max 24px via rAF, off under reduced-motion)
  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = window.scrollY || 0;
        setScrolled(y > 24);
        if (!reduced) {
          setParallaxY(Math.min(24, Math.round(y * 0.06)));
        }
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // IntersectionObserver scroll reveal (once, threshold 0.15)
  useEffect(() => {
    const els = Array.from(document.querySelectorAll(".reveal-up"));
    if (!els.length) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      (window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [galleries.length, loading]);

  function updateSplitFromClientX(clientX) {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(0, Math.min(100, Math.round(pct * 10) / 10)));
  }

  function handlePasteDriveSubmit(e) {
    e.preventDefault();
    const val = driveInput.trim();
    if (!val) {
      setDriveError("Paste a Google Drive folder link first, or click Try the Editor.");
      return;
    }
    setDriveError("");
    const match =
      val.match(/\/folders\/([a-zA-Z0-9_-]+)/) ||
      val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const id = match ? match[1] : val;
    navigate(`/editor?drive=${encodeURIComponent(id)}`);
  }

  return (
    <div style={{ minHeight: "100vh", background: "#faf8f5", color: "#1c1917" }}>
      {/* Sticky Floating Pill Navbar */}
      <div className="home-nav-wrap">
        <header className={`home-nav ${scrolled ? "is-scrolled" : ""}`}>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              textDecoration: "none",
              color: "#1c1917",
            }}
          >
            <BrandWordmark size={24} />
          </a>

          <nav className="home-nav-links">
            <a href="#features" className="home-nav-link">
              Features
            </a>
            <a href="#examples" className="home-nav-link">
              Examples
            </a>
            <a href="#faq" className="home-nav-link">
              FAQ
            </a>
            {authLoading ? (
              <span
                className="img-skeleton"
                aria-hidden="true"
                style={{ width: 150, height: 38, borderRadius: 10, display: "inline-block" }}
              />
            ) : authUser ? (
              <>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#57534e" }}>
                  {authUser.avatar_url && !avatarFailed ? (
                    <img
                      src={authUser.avatar_url}
                      alt=""
                      onError={() => setAvatarFailed(true)}
                      style={{ width: 26, height: 26, borderRadius: "50%", objectFit: "cover", border: "1px solid #e7e5e4" }}
                    />
                  ) : (
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        background: "#b45309",
                        color: "#fff",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      {(authUser.brand_name || authUser.name || authUser.email || "D").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span>{authUser.brand_name || authUser.name}</span>
                </span>
                <a
                  href="/editor"
                  className="home-nav-cta"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/editor");
                  }}
                >
                  Dashboard →
                </a>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="home-nav-link"
                  style={{
                    background: "none",
                    border: "1px solid #d6d3d1",
                    borderRadius: 10,
                    padding: "8px 14px",
                    cursor: "pointer",
                  }}
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <a
                  href="/editor?mode=login"
                  className="home-nav-link"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/editor?mode=login");
                  }}
                >
                  Sign In
                </a>
                <a
                  href="/editor"
                  className="home-nav-cta"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/editor");
                  }}
                >
                  Try the Editor →
                </a>
              </>
            )}
          </nav>
        </header>
      </div>

      {/* Hero Section */}
      <section className="home-hero">
        <div>
          <div
            className="hero-stagger"
            style={{
              "--h-idx": 0,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.09em",
              color: "#b45309",
              textTransform: "uppercase",
              marginBottom: 14,
            }}
          >
            CLIENT GALLERY DELIVERY
          </div>
          <h1
            className="hero-stagger"
            style={{
              "--h-idx": 1,
              fontSize: "clamp(36px, 4.8vw, 56px)",
              lineHeight: 1.06,
              fontWeight: 800,
              letterSpacing: "-0.03em",
              margin: "0 0 18px",
              color: "#1c1917",
            }}
          >
            Turn Google Drive folders into client-ready photo galleries
          </h1>
          <p
            className="hero-stagger"
            style={{
              "--h-idx": 2,
              fontSize: 17,
              lineHeight: 1.6,
              color: "#57534e",
              margin: "0 0 26px",
              maxWidth: 500,
            }}
          >
            Deliver weddings, portraits, and studio shoots with fast previews,
            client favorites, and one-click ZIP downloads—without leaving Google
            Drive.
          </p>

          <form
            onSubmit={handlePasteDriveSubmit}
            className="home-drive-form hero-stagger"
            style={{ "--h-idx": 3 }}
          >
            <input
              type="text"
              className="input"
              aria-label="Paste a Google Drive folder link"
              placeholder="Paste a Google Drive folder link…"
              value={driveInput}
              onChange={(e) => {
                setDriveInput(e.target.value);
                if (driveError) setDriveError("");
              }}
            />
            <button type="submit" className="home-btn-warm">
              Create Gallery →
            </button>
          </form>
          {driveError && (
            <div style={{ color: "#dc2626", fontSize: 13, fontWeight: 600, marginTop: 8 }}>
              {driveError}
            </div>
          )}

          <div
            className="hero-stagger"
            style={{
              "--h-idx": 4,
              display: "flex",
              gap: 12,
              flexWrap: "wrap",
              marginTop: 14,
            }}
          >
            <a href="/editor" className="home-btn-dark">
              {authUser ? "Open Dashboard" : "Try the Editor"}
            </a>
            <a href="#examples" className="home-btn-soft">
              See Live Galleries
            </a>
          </div>
        </div>

        {/* Interactive Before / After Comparison Slider (0% - 100%) */}
        <div
          className="hero-stagger"
          style={{
            "--h-idx": 2,
            transform: parallaxY ? `translateY(${parallaxY}px)` : undefined,
          }}
        >
          <div
            ref={sliderRef}
            role="slider"
            aria-label="Compare Google Drive vs DriveFrame"
            aria-valuemin={0}
            aria-valuemax={100}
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
              if (e.key === "ArrowLeft") setSplitPct((p) => Math.max(0, p - 5));
              if (e.key === "ArrowRight") setSplitPct((p) => Math.min(100, p + 5));
            }}
            style={{
              position: "relative",
              borderRadius: 18,
              overflow: "hidden",
              border: "1px solid #e7e5e4",
              background: "#ffffff",
              boxShadow: "0 22px 54px rgba(28, 25, 23, 0.1)",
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
              {sliderPhotos.map((item, i) => (
                <img
                  key={i}
                  src={item.src}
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

            {/* Left Layer: Actual Google Drive Folder Snapshot */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "#ffffff",
                clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                pointerEvents: "none",
              }}
            >
              <img
                src="/static/slider/drive-folder.webp"
                alt="Google Drive folder view"
                draggable={false}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "left top",
                  display: "block",
                }}
              />
            </div>

            {/* Divider Handle */}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${splitPct}%`,
                width: 2,
                background: "#1c1917",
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
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  background: "#1c1917",
                  color: "#fff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 14,
                  fontWeight: 700,
                  boxShadow: "0 4px 14px rgba(0,0,0,0.25)",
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
              color: "#78716c",
              marginTop: 10,
            }}
          >
            <span>Plain Google Drive</span>
            <span>Google Drive + DriveFrame</span>
          </div>
        </div>
      </section>

      {/* 3 Steps */}
      <section className="home-section">
        <div className="home-section-head reveal-up">
          <h2>From Drive folder to delivered gallery in 3 steps</h2>
          <p>No duplicate uploads, no complicated setup.</p>
        </div>
        <div className="home-grid-3">
          {STEPS.map((s, idx) => (
            <div
              key={s.num}
              className="home-card reveal-up"
              style={{ "--stagger": Math.min(idx, 5) }}
            >
              <div className="home-step-num">{s.num}</div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Feature Grid */}
      <section id="features" className="home-section">
        <div className="home-section-head reveal-up">
          <h2>Built for photographers &amp; creative studios</h2>
          <p>Everything your clients expect when opening a delivered shoot.</p>
        </div>
        <div className="home-grid-3">
          {FEATURES.map((f, idx) => (
            <div
              key={f.title}
              className="home-card reveal-up"
              style={{ "--stagger": Math.min(idx, 5) }}
            >
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Public Galleries Section */}
      <main id="examples" className="home-section">
        <div
          className="reveal-up"
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            marginBottom: 22,
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2 style={{ margin: "0 0 4px", fontSize: 28 }}>Live Galleries</h2>
            <p style={{ margin: 0, color: "#57534e", fontSize: 15 }}>
              Open any gallery directly — no sign-in required.
            </p>
          </div>
          <a
            className="home-btn-dark"
            href="/editor"
            style={{ padding: "10px 18px", fontSize: 14 }}
          >
            + Add Gallery
          </a>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <div className="spinner" style={{ margin: "0 auto 12px" }} />
            <p style={{ margin: 0, color: "#78716c" }}>
              Loading public galleries…
            </p>
          </div>
        ) : error ? (
          <div className="card" style={{ textAlign: "center", padding: 40 }}>
            <p style={{ color: "#dc2626", marginBottom: 14 }}>{error}</p>
            <button
              type="button"
              className="home-btn-warm"
              onClick={loadPublic}
            >
              Retry
            </button>
          </div>
        ) : galleries.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: 48 }}>
            <h3 style={{ margin: "0 0 8px" }}>No public galleries yet</h3>
            <p style={{ color: "#78716c", margin: "0 0 16px" }}>
              Open the Studio Editor to create a gallery or sync a Google Drive
              folder.
            </p>
            <a className="home-btn-warm" href="/editor">
              Open Studio Editor
            </a>
          </div>
        ) : (
          <div className="gallery-grid">
            {galleries.map((g, idx) => (
              <article
                key={g.id}
                className="gal-card reveal-up"
                style={{ "--stagger": Math.min(idx, 5) }}
              >
                <a
                  href={`/gallery/${encodeURIComponent(g.slug)}`}
                  className={`gal-cover ${!loadedCovers[g.id] ? "img-skeleton" : ""}`}
                  style={{ display: "block" }}
                >
                  <img
                    src={g.cover_url || "/static/examples/driveframe-demo.webp"}
                    alt={g.title}
                    loading="lazy"
                    className={`img-lazy ${loadedCovers[g.id] ? "is-loaded" : ""}`}
                    onLoad={() =>
                      setLoadedCovers((prev) => ({ ...prev, [g.id]: true }))
                    }
                    onError={() =>
                      setLoadedCovers((prev) => ({ ...prev, [g.id]: true }))
                    }
                  />
                </a>
                <div className="gal-body">
                  <h3 style={{ margin: "0 0 6px" }}>{g.title}</h3>
                  <div className="gal-meta">
                    {g.items_count} {g.items_count === 1 ? "item" : "items"}
                    {g.brand_name ? ` · By ${g.brand_name}` : ""}
                  </div>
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

      {/* FAQ Section */}
      <section id="faq" className="home-section">
        <div className="home-section-head reveal-up">
          <h2>Frequently asked questions</h2>
        </div>
        <div style={{ display: "grid", gap: 12, maxWidth: 780 }}>
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.q}
                className="home-card reveal-up"
                style={{ "--stagger": Math.min(idx, 5), padding: "18px 22px" }}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  style={{
                    width: "100%",
                    background: "none",
                    border: "none",
                    padding: 0,
                    textAlign: "left",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    fontSize: 16,
                    fontWeight: 700,
                    color: "#1c1917",
                    cursor: "pointer",
                  }}
                >
                  <span>{item.q}</span>
                  <span
                    className={`faq-chevron ${isOpen ? "is-open" : ""}`}
                    style={{ color: "#b45309", fontSize: 16 }}
                  >
                    ▾
                  </span>
                </button>
                <div className={`faq-answer ${isOpen ? "is-open" : ""}`}>
                  <div className="faq-answer-inner">
                    <p style={{ margin: "10px 0 0", color: "#57534e", fontSize: 15 }}>
                      {item.a}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Trust Footer */}
      <footer
        className="gal-footer"
        style={{
          padding: "32px 20px 44px",
          textAlign: "center",
          borderTop: "1px solid #e7e5e4",
          color: "#57534e",
        }}
      >
        <div style={{ marginBottom: 8 }}>
          <strong>DriveFrame</strong> — Client Photo &amp; Video Gallery Delivery
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 18,
            flexWrap: "wrap",
            fontSize: 13,
          }}
        >
          <a href="/editor" onClick={(e) => { e.preventDefault(); navigate("/editor"); }}>Studio Editor</a>
          <a href="/pricing" onClick={(e) => { e.preventDefault(); navigate("/pricing"); }}>Free Plan</a>
          <a href="/domains" onClick={(e) => { e.preventDefault(); navigate("/domains"); }}>Custom Domain</a>
          <a href="/support" onClick={(e) => { e.preventDefault(); navigate("/support"); }}>Support</a>
          <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate("/privacy"); }}>Privacy Policy</a>
          <a href="/terms" onClick={(e) => { e.preventDefault(); navigate("/terms"); }}>Terms of Service</a>
        </div>
      </footer>
    </div>
  );
}
