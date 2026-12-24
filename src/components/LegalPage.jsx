export default function LegalPage({ type }) {
  const isPrivacy = type === "privacy";

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f8fafc",
        color: "#0f172a",
        padding: "48px 20px",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: 740,
          margin: "0 auto",
          background: "#fff",
          borderRadius: 16,
          padding: "36px 32px",
          boxShadow: "0 4px 24px rgba(15, 23, 42, 0.06)",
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
            style={{
              color: "#2563eb",
              textDecoration: "none",
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            ← Back to ShutterSync
          </a>
          <div style={{ display: "flex", gap: 14, fontSize: 14 }}>
            <a
              href="/privacy"
              style={{
                color: isPrivacy ? "#0f172a" : "#64748b",
                fontWeight: isPrivacy ? 700 : 500,
                textDecoration: "none",
              }}
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              style={{
                color: !isPrivacy ? "#0f172a" : "#64748b",
                fontWeight: !isPrivacy ? 700 : 500,
                textDecoration: "none",
              }}
            >
              Terms of Service
            </a>
          </div>
        </div>

        {isPrivacy ? (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>Privacy Policy</h1>
            <p style={{ color: "#64748b", margin: "0 0 24px", fontSize: 14 }}>
              Effective date: December 24, 2026
            </p>
            <h2>1. Information We Collect</h2>
            <p>
              ShutterSync collects only the information needed to operate your
              photo and video galleries: your name, email address, hashed
              password (if using email/password login), and—when you choose to
              connect Google—your Google account email and encrypted OAuth
              tokens for Google Drive access.
            </p>
            <h2>2. Google Drive &amp; Media</h2>
            <p>
              When you sync a Google Drive folder, ShutterSync stores file
              metadata (filenames, dimensions, sizes, and Drive file IDs) in our
              PostgreSQL database and temporarily caches resized image variants
              to serve galleries quickly. We never sell or share your media or
              Google data with third parties.
            </p>
            <h2>3. Cookies &amp; Visitor Data</h2>
            <p>
              We use essential <code>HttpOnly</code> session cookies for
              authentication, unlock cookies for password-protected galleries,
              and a visitor identifier cookie to remember your favorited photos
              and basic view/download counts.
            </p>
            <h2>4. Data Storage &amp; Deletion</h2>
            <p>
              Account and gallery metadata is stored on Supabase PostgreSQL and
              hosted on Railway. You can delete any gallery at any time from the
              Studio Editor, disconnect Google Drive in Account &amp;
              Integrations, or contact the studio owner to request full account
              and data deletion.
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>
              Terms of Service
            </h1>
            <p style={{ color: "#64748b", margin: "0 0 24px", fontSize: 14 }}>
              Effective date: December 24, 2026
            </p>
            <h2>1. Use of Service</h2>
            <p>
              ShutterSync is a client photo and video gallery delivery studio. By
              creating an account or viewing a gallery, you agree to use the
              service lawfully and respect the intellectual property and
              privacy rights of the photographers and content owners.
            </p>
            <h2>2. Your Content</h2>
            <p>
              You retain full ownership of all photos, videos, and files you
              upload or sync from Google Drive. You are responsible for ensuring
              you have the rights to share any content published in public,
              unlisted, or password-protected galleries.
            </p>
            <h2>3. Availability &amp; Backups</h2>
            <p>
              ShutterSync is provided &ldquo;as is&rdquo; without warranties of
              uninterrupted uptime. Keep your original photos and videos backed
              up in Google Drive or your own storage.
            </p>
            <h2>4. Prohibited Conduct</h2>
            <p>
              You may not attempt to bypass gallery privacy/password controls,
              scrape or overload the CDN, or upload unlawful or infringing
              material.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
