import { useEffect, useState } from "react";
import { navigate } from "../utils/nav";

export default function LegalPage({ type }) {
  const [authUser, setAuthUser] = useState(null);
  const [supEmail, setSupEmail] = useState("");
  const [supSubject, setSupSubject] = useState("");
  const [supMessage, setSupMessage] = useState("");
  const [supSending, setSupSending] = useState(false);
  const [supStatus, setSupStatus] = useState("");

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setAuthUser(d.user || null))
      .catch(() => {});
  }, []);

  async function handleSupportSubmit(e) {
    e.preventDefault();
    setSupSending(true);
    setSupStatus("");
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: supEmail.trim(),
          subject: supSubject.trim(),
          message: supMessage.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not send message.");
      setSupEmail("");
      setSupSubject("");
      setSupMessage("");
      setSupStatus("Message received — thank you for reaching out!");
    } catch (err) {
      setSupStatus(err.message || "Could not send message.");
    } finally {
      setSupSending(false);
    }
  }

  const tabs = [
    { key: "pricing", label: "Free Plan", href: "/pricing" },
    { key: "domains", label: "Custom Domain", href: "/domains" },
    { key: "support", label: "Support", href: "/support" },
    { key: "privacy", label: "Privacy", href: "/privacy" },
    { key: "terms", label: "Terms", href: "/terms" },
  ];

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#faf8f5",
        color: "#1c1917",
        padding: "48px 20px",
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: 760,
          margin: "0 auto",
          background: "#fff",
          borderRadius: 18,
          border: "1px solid #e7e5e4",
          padding: "36px 32px",
          boxShadow: "0 8px 30px rgba(28, 25, 23, 0.05)",
          lineHeight: 1.65,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 24,
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
            style={{
              color: "#b45309",
              textDecoration: "none",
              fontWeight: 700,
              fontSize: 14,
            }}
          >
            ← Back to DriveFrame
          </a>
          <div style={{ display: "flex", gap: 14, fontSize: 14, flexWrap: "wrap" }}>
            {tabs.map((t) => (
              <a
                key={t.key}
                href={t.href}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(t.href);
                }}
                style={{
                  color: type === t.key ? "#1c1917" : "#78716c",
                  fontWeight: type === t.key ? 700 : 500,
                  textDecoration: "none",
                }}
              >
                {t.label}
              </a>
            ))}
          </div>
        </div>

        {type === "privacy" && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>Privacy Policy</h1>
            <p style={{ color: "#78716c", margin: "0 0 24px", fontSize: 14 }}>
              Effective date: December 24, 2026
            </p>
            <h2>1. Information We Collect</h2>
            <p>
              DriveFrame collects only the information needed to operate your
              photo and video galleries: your name, email address, hashed
              password (if using email/password login), and—when you choose to
              connect Google—your Google account email and encrypted OAuth
              tokens for Google Drive access.
            </p>
            <h2>2. Google Drive &amp; Media</h2>
            <p>
              When you sync a Google Drive folder, DriveFrame stores file
              metadata (filenames, dimensions, sizes, and Drive file IDs) and
              temporarily caches resized image variants to serve galleries
              quickly. We never sell or share your media or Google data with
              third parties.
            </p>
            <h2>3. Cookies &amp; Visitor Data</h2>
            <p>
              We use essential <code>HttpOnly</code> session cookies for
              authentication, unlock cookies for password-protected galleries,
              and a visitor cookie to remember your favorited photos.
            </p>
            <h2>4. Data Storage &amp; Deletion</h2>
            <p>
              You can delete any gallery at any time from the Studio Editor,
              disconnect Google Drive in Account &amp; Integrations, or contact
              us via the <a href="/support">Support page</a> to request full
              account deletion.
            </p>
          </>
        )}

        {type === "terms" && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>Terms of Service</h1>
            <p style={{ color: "#78716c", margin: "0 0 24px", fontSize: 14 }}>
              Effective date: December 24, 2026
            </p>
            <h2>1. Use of Service</h2>
            <p>
              DriveFrame is a client photo and video gallery delivery studio. By
              creating an account or viewing a gallery, you agree to use the
              service lawfully and respect the intellectual property and privacy
              rights of photographers and content owners.
            </p>
            <h2>2. Your Content</h2>
            <p>
              You retain full ownership of all photos, videos, and files you
              upload or sync from Google Drive. You are responsible for ensuring
              you have the rights to share any published gallery.
            </p>
            <h2>3. Availability &amp; Backups</h2>
            <p>
              DriveFrame is provided &ldquo;as is&rdquo; without warranties of
              uninterrupted uptime. Keep your original photos and videos backed
              up in Google Drive or your own storage.
            </p>
            <h2>4. Prohibited Conduct</h2>
            <p>
              You may not attempt to bypass gallery privacy or password
              controls, scrape or overload the delivery network, or upload
              unlawful or infringing material.
            </p>
          </>
        )}

        {type === "pricing" && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>
              Simple, Free-Forever Studio Plan
            </h1>
            <p style={{ color: "#78716c", margin: "0 0 24px", fontSize: 15 }}>
              All client gallery delivery features are unlocked out of the box
              with zero subscriptions, zero storage markups, and zero
              commissions.
            </p>
            <div
              style={{
                background: "#fffbeb",
                border: "1px solid #fde68a",
                borderRadius: 14,
                padding: 24,
                marginBottom: 20,
              }}
            >
              <div style={{ fontSize: 32, fontWeight: 800, color: "#1c1917" }}>
                $0 <span style={{ fontSize: 15, fontWeight: 500, color: "#78716c" }}>/ forever</span>
              </div>
              <ul style={{ marginTop: 14, paddingLeft: 20, color: "#44403c" }}>
                <li>Unlimited galleries &amp; zero-copy Google Drive folder sync</li>
                <li>Fast responsive photo &amp; HD/4K video streaming</li>
                <li>Client favorites, Lightroom selection exports &amp; bulk ZIPs</li>
                <li>Public, unlisted, private, and password-protected galleries</li>
                <li>Custom studio branding &amp; custom domain support</li>
              </ul>
              <a
                href="/editor"
                style={{
                  display: "inline-block",
                  marginTop: 12,
                  background: "#b45309",
                  color: "#fff",
                  textDecoration: "none",
                  padding: "11px 20px",
                  borderRadius: 10,
                  fontWeight: 600,
                }}
              >
                {authUser ? "Open Dashboard →" : "Open Studio Editor →"}
              </a>
            </div>
          </>
        )}

        {type === "domains" && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>
              Custom Domain Setup Guide
            </h1>
            <p style={{ color: "#78716c", margin: "0 0 24px", fontSize: 15 }}>
              Serve your client galleries from your own studio domain (for
              example, <code>galleries.yourstudio.com</code> or{" "}
              <code>driveframe.cv</code>).
            </p>
            <h2 style={{ marginTop: 22 }}>Step 1: Add DNS Records</h2>
            <p>
              In your domain registrar or Cloudflare DNS, point your domain or
              subdomain to your hosting CNAME target and add the ownership
              verification TXT record provided by your host.
            </p>
            <h2 style={{ marginTop: 22 }}>Step 2: Update Public Base URL</h2>
            <p>
              Set <code>PUBLIC_BASE_URL=https://yourdomain.com</code> in your
              hosting environment variables so share links and OAuth callbacks
              use your custom domain.
            </p>
            <h2 style={{ marginTop: 22 }}>Step 3: Add Google OAuth Redirect URI</h2>
            <p>
              In Google Cloud Console → Clients, add{" "}
              <code>https://yourdomain.com/api/auth/google/callback</code> to
              Authorized redirect URIs.
            </p>
          </>
        )}

        {type === "support" && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>
              Support &amp; Contact
            </h1>
            <p style={{ color: "#78716c", margin: "0 0 24px", fontSize: 15 }}>
              Need help setting up Google Drive sync, a custom domain, or a
              gallery? Send us a message below.
            </p>
            <form onSubmit={handleSupportSubmit} style={{ display: "grid", gap: 14 }}>
              <div>
                <label className="field-label" htmlFor="sup-email">Email Address</label>
                <input
                  id="sup-email"
                  className="input"
                  type="email"
                  placeholder="you@example.com"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label" htmlFor="sup-subject">Subject</label>
                <input
                  id="sup-subject"
                  className="input"
                  type="text"
                  placeholder="e.g. Custom domain help"
                  value={supSubject}
                  onChange={(e) => setSupSubject(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label" htmlFor="sup-message">Message</label>
                <textarea
                  id="sup-message"
                  className="input textarea"
                  placeholder="How can we help?"
                  value={supMessage}
                  onChange={(e) => setSupMessage(e.target.value)}
                  required
                />
              </div>
              {supStatus && (
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: supStatus.includes("received") ? "#15803d" : "#dc2626",
                  }}
                >
                  {supStatus}
                </div>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={supSending}
              >
                {supSending ? "Sending…" : "Send Message →"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
