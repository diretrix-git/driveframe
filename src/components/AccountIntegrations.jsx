import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";

export default function AccountIntegrations({ user, onUserChange, onToast }) {
  const [name, setName] = useState(user.name || "");
  const [email, setEmail] = useState(user.email || "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url || "");
  const [avatarError, setAvatarError] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [brandName, setBrandName] = useState(user.brand_name || "");
  const [brandUrl, setBrandUrl] = useState(user.brand_url || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [intg, setIntg] = useState(null);
  const [outbox, setOutbox] = useState([]);

  const [gid, setGid] = useState("");
  const [gsec, setGsec] = useState("");
  const [gkey, setGkey] = useState("");
  const [shost, setShost] = useState("");
  const [sport, setSport] = useState("587");
  const [suser, setSuser] = useState("");
  const [spass, setSpass] = useState("");
  const [sfrom, setSfrom] = useState("");

  async function loadAll() {
    try {
      const [iData, oData] = await Promise.all([
        apiRequest("/api/integrations"),
        apiRequest("/api/emails/outbox"),
      ]);
      setIntg(iData);
      setGid(iData.google.client_id || "");
      setShost(iData.smtp.host || "");
      setSport(String(iData.smtp.port || 587));
      setSuser(iData.smtp.user || "");
      setSfrom(iData.smtp.from || "");
      setOutbox(oData.emails || []);
    } catch (err) {
      onToast(err.message, true);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleProfileSave(e) {
    e.preventDefault();
    const trimmedAvatar = avatarUrl.trim();
    if (trimmedAvatar) {
      if (
        !trimmedAvatar.startsWith("/uploads/") &&
        !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(trimmedAvatar)
      ) {
        onToast("Please enter a valid http(s) avatar image URL.", true);
        return;
      }
      if (avatarError) {
        onToast("Avatar image URL could not be loaded. Check the URL or upload a file.", true);
        return;
      }
    }
    const trimmedBrandUrl = brandUrl.trim();
    if (
      trimmedBrandUrl &&
      !(trimmedBrandUrl.startsWith("/") && !trimmedBrandUrl.startsWith("//") && !trimmedBrandUrl.startsWith("/\\")) &&
      !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(trimmedBrandUrl)
    ) {
      onToast("Please enter a valid http(s) or relative brand website URL.", true);
      return;
    }
    setSavingProfile(true);
    try {
      const payload = {
        name: name.trim(),
        avatar_url: avatarUrl.trim(),
        brand_name: brandName.trim(),
        brand_url: trimmedBrandUrl,
      };
      if (!user.google_id && email.trim() !== user.email) {
        payload.email = email.trim();
        payload.current_password = currentPassword;
      }
      if (newPassword) {
        payload.new_password = newPassword;
        payload.current_password = currentPassword;
      }
      const data = await apiRequest("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      onUserChange(data.user);
      setEmail(data.user.email || "");
      setAvatarUrl(data.user.avatar_url || "");
      setCurrentPassword("");
      setNewPassword("");
      onToast("Profile saved!");
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      onToast("Please choose a PNG, JPEG, WebP, or GIF image.", true);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onToast("Avatar file must be under 4 MB.", true);
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read image file."));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest("/api/auth/avatar", {
        method: "POST",
        body: JSON.stringify({ data_url: dataUrl }),
      });
      setAvatarUrl(res.avatar_url);
      setAvatarError(false);
      onUserChange(res.user);
      onToast("Avatar uploaded!");
    } catch (err) {
      onToast(err.message, true);
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleDisconnectGoogle() {
    try {
      await apiRequest("/api/auth/google/disconnect", { method: "POST" });
      onUserChange({ ...user, google_drive_connected: false });
      onToast("Google Drive disconnected");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  async function handleIntegrationsSave(e) {
    e.preventDefault();
    try {
      const payload = {
        google_client_id: gid.trim(),
        smtp_host: shost.trim(),
        smtp_port: String(sport).trim(),
        smtp_user: suser.trim(),
        smtp_from: sfrom.trim(),
      };
      if (gsec.trim()) payload.google_client_secret = gsec.trim();
      if (gkey.trim()) payload.google_drive_api_key = gkey.trim();
      if (spass.trim()) payload.smtp_pass = spass.trim();

      await apiRequest("/api/integrations", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setGsec("");
      setGkey("");
      setSpass("");
      await loadAll();
      onToast("Integration settings encrypted & saved!");
    } catch (err) {
      onToast(err.message, true);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Account &amp; Integrations</h1>
          <p>
            All studio features are unlocked for free — configure your profile,
            Google OAuth + Drive sync, and SMTP email delivery.
          </p>
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: 18 }}>
        <form className="card" onSubmit={handleProfileSave}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
            {avatarUrl && !avatarError ? (
              <img
                src={avatarUrl}
                alt={name || "Avatar"}
                onError={() => setAvatarError(true)}
                style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--border)" }}
              />
            ) : (
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: "50%",
                  background: "var(--accent)",
                  color: "#fff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                }}
              >
                {(name || user.email || "D").slice(0, 1).toUpperCase()}
              </div>
            )}
            <h3 style={{ margin: 0 }}>Studio Profile</h3>
          </div>
          <div className="field">
            <label htmlFor="prof-name">Name</label>
            <input
              className="input"
              id="prof-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="prof-email">
              Email {user.google_id ? "(managed by Google)" : ""}
            </label>
            <input
              className="input"
              id="prof-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={Boolean(user.google_id)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="prof-avatar">Avatar Image URL or Upload</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                className="input"
                id="prof-avatar"
                type="url"
                placeholder="https://..."
                style={{ flex: "1 1 200px" }}
                value={avatarUrl}
                onChange={(e) => {
                  setAvatarUrl(e.target.value);
                  setAvatarError(false);
                }}
              />
              <label className="btn btn-sm" style={{ cursor: "pointer", whiteSpace: "nowrap" }}>
                {uploadingAvatar ? "Uploading…" : "Upload File"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  disabled={uploadingAvatar}
                  onChange={handleAvatarUpload}
                />
              </label>
            </div>
            {avatarError && avatarUrl.trim() && (
              <div style={{ color: "#b91c1c", fontSize: 12, marginTop: 4 }}>
                Could not load image from this URL — showing initials fallback.
              </div>
            )}
          </div>
          <div className="field">
            <label htmlFor="prof-brand">Default Brand Name</label>
            <input
              className="input"
              id="prof-brand"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="prof-url">Default Brand Website</label>
            <input
              className="input"
              id="prof-url"
              value={brandUrl}
              onChange={(e) => setBrandUrl(e.target.value)}
            />
          </div>
          {user.has_password && (
            <div className="field">
              <label htmlFor="prof-cur-pw">Current Password (for email/password changes)</label>
              <input
                className="input"
                id="prof-cur-pw"
                type="password"
                placeholder="Leave blank unless changing email or password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="prof-new-pw">
              {user.has_password ? "New Password (Optional)" : "Set Account Password (Optional)"}
            </label>
            <input
              className="input"
              id="prof-new-pw"
              type="password"
              placeholder="Min 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={savingProfile}>
            {savingProfile ? "Saving…" : "Save Profile"}
          </button>
        </form>

        <div className="card">
          <h3 style={{ margin: "0 0 8px" }}>
            Google Account &amp; Drive Connection
          </h3>
          <p style={{ fontSize: 13, color: "var(--muted)", margin: "0 0 14px" }}>
            {user.google_drive_connected ? (
              <>
                Connected as{" "}
                <strong>{user.google_email || user.email}</strong>. You can
                browse folders and sync directly from Google Drive without
                re-uploading.
              </>
            ) : (
              "Connect Google Drive via OAuth 2.0 so you never have to re-upload photos."
            )}
          </p>
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              marginBottom: 14,
            }}
          >
            <a className="btn btn-primary" href="/api/auth/google">
              {user.google_drive_connected
                ? "Reconnect Google Drive"
                : "Connect Google Drive →"}
            </a>
            {user.google_drive_connected && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDisconnectGoogle}
              >
                Disconnect
              </button>
            )}
          </div>
          {intg && (
            <div className="info-box" style={{ margin: 0 }}>
              <strong>
                Authorized Redirect URI for Google Cloud Console:
              </strong>
              <br />
              <code>{intg.google.redirect_uri}</code>
            </div>
          )}
        </div>
      </div>

      {!intg ? (
        <div className="card">
          <div className="spinner" />
        </div>
      ) : (
        <>
          {intg.can_manage === false ? (
            <div className="card" style={{ marginBottom: 18 }}>
              <h3 style={{ margin: "0 0 6px" }}>Server Credentials</h3>
              <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                Only the studio admin can change Google OAuth and SMTP settings.
                Google sign-in: {intg.google.configured ? "configured" : "not configured"}
                {" · "}Email delivery: {intg.smtp.configured ? "SMTP configured" : "local outbox only"}.
              </p>
            </div>
          ) : (
          <form
            className="card"
            style={{ marginBottom: 18 }}
            onSubmit={handleIntegrationsSave}
          >
            <h3 style={{ margin: "0 0 6px" }}>
              OAuth &amp; SMTP Server Credentials (Encrypted in PostgreSQL)
            </h3>
            <p
              style={{ fontSize: 13, color: "var(--muted)", margin: "0 0 16px" }}
            >
              Configure via <code>.env</code> or save directly here (encrypted
              at rest with AES-256-GCM).
            </p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="cfg-gid">Google OAuth Client ID</label>
                <input
                  className="input"
                  id="cfg-gid"
                  value={gid}
                  onChange={(e) => setGid(e.target.value)}
                  placeholder="xxx.apps.googleusercontent.com"
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-gsec">
                  Google OAuth Client Secret{" "}
                  {intg.google.has_client_secret ? "(Saved)" : ""}
                </label>
                <input
                  className="input"
                  id="cfg-gsec"
                  type="password"
                  value={gsec}
                  onChange={(e) => setGsec(e.target.value)}
                  placeholder={
                    intg.google.has_client_secret
                      ? "Leave blank to keep saved secret"
                      : "GOCSPX-..."
                  }
                />
              </div>
              <div className="field" style={{ gridColumn: "1 / -1" }}>
                <label htmlFor="cfg-gkey">
                  Optional Google Drive API Key (Public folder fallback){" "}
                  {intg.google.has_drive_api_key ? "(Saved)" : ""}
                </label>
                <input
                  className="input"
                  id="cfg-gkey"
                  type="password"
                  value={gkey}
                  onChange={(e) => setGkey(e.target.value)}
                  placeholder={
                    intg.google.has_drive_api_key
                      ? "Leave blank to keep saved API key"
                      : "AIza..."
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-shost">SMTP Host</label>
                <input
                  className="input"
                  id="cfg-shost"
                  value={shost}
                  onChange={(e) => setShost(e.target.value)}
                  placeholder="smtp.gmail.com or smtp.resend.com"
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-sport">SMTP Port</label>
                <input
                  className="input"
                  id="cfg-sport"
                  type="number"
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-suser">SMTP Username</label>
                <input
                  className="input"
                  id="cfg-suser"
                  value={suser}
                  onChange={(e) => setSuser(e.target.value)}
                  placeholder="apikey or email"
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-spass">
                  SMTP Password {intg.smtp.has_pass ? "(Saved)" : ""}
                </label>
                <input
                  className="input"
                  id="cfg-spass"
                  type="password"
                  value={spass}
                  onChange={(e) => setSpass(e.target.value)}
                  placeholder={
                    intg.smtp.has_pass
                      ? "Leave blank to keep saved password"
                      : "App password / API key"
                  }
                />
              </div>
              <div className="field" style={{ gridColumn: "1 / -1" }}>
                <label htmlFor="cfg-sfrom">From Name &amp; Address</label>
                <input
                  className="input"
                  id="cfg-sfrom"
                  value={sfrom}
                  onChange={(e) => setSfrom(e.target.value)}
                  placeholder="Maya Studio <hello@mayastudio.com>"
                />
              </div>
            </div>
            <button className="btn btn-primary" type="submit">
              Save Integration Settings
            </button>
          </form>
          )}

          <div className="card">
            <h3 style={{ margin: "0 0 10px" }}>
              Email Outbox ({outbox.length})
            </h3>
            <p
              style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px" }}
            >
              Every password reset, client gallery invite, and client favorites
              alert is logged here (and sent via SMTP when configured).
            </p>
            <div className="event-list">
              {outbox.length === 0 ? (
                <p style={{ color: "var(--muted)", margin: 0 }}>
                  No outbound emails recorded yet.
                </p>
              ) : (
                outbox.map((m) => (
                  <details
                    key={m.id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: "10px 12px",
                      background: "var(--surface-alt)",
                    }}
                  >
                    <summary
                      style={{
                        cursor: "pointer",
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      {m.subject} →{" "}
                      <span
                        style={{ color: "var(--muted)", fontWeight: 600 }}
                      >
                        {m.to_email}
                      </span>
                      <span
                        className={`badge ${
                          m.transport_status === "sent_smtp" ? "badge-green" : ""
                        }`}
                        style={{ marginLeft: 6 }}
                      >
                        {m.transport_status}
                      </span>
                    </summary>
                    <pre
                      style={{
                        whiteSpace: "pre-wrap",
                        fontSize: 12,
                        color: "var(--text)",
                        margin: "10px 0 0",
                        fontFamily: "inherit",
                      }}
                    >
                      {m.text_body}
                    </pre>
                  </details>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
