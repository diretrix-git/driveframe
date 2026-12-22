(() => {
  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");
  const driveModal = document.getElementById("drive-modal");
  const driveListEl = document.getElementById("drive-folders-list");

  const urlParams = new URLSearchParams(window.location.search);
  const pathDriveId = window.location.pathname
    .replace(/^\/editor\/?/, "")
    .replace(/\/+$/, "");

  const state = {
    user: null,
    csrfToken: "",
    googleOAuth: { configured: false, redirect_uri: "" },
    authMode: urlParams.get("reset_token") ? "reset" : "login", // 'login' | 'register' | 'forgot' | 'reset'
    resetToken: urlParams.get("reset_token") || "",
    forgotResultUrl: "",
    view: "dashboard", // 'dashboard' | 'editor' | 'account'
    galleries: [],
    activeGallery: null,
    activeItems: [],
    activeTab: "media", // 'media' | 'design' | 'privacy' | 'selections' | 'share' | 'analytics'
    previewViewport: "desktop", // 'desktop' | 'mobile'
    mobileShowPreview: false,
    uploadProgress: 0,
    selections: null,
    analytics: null,
    integrations: null,
    outbox: [],
    driveModalCallback: null,
    pendingDrive: urlParams.get("drive") || pathDriveId || "",
  };

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer;
  function toast(msg, isError = false) {
    toastEl.textContent = msg;
    toastEl.className = `toast ${isError ? "error" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 3000);
  }

  async function api(url, opts = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...(state.csrfToken ? { "X-CSRF-Token": state.csrfToken } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(url, {
      credentials: "same-origin",
      ...opts,
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function init() {
    try {
      const data = await api("/api/auth/me");
      state.user = data.user;
      state.csrfToken = data.csrf_token || "";
      state.googleOAuth = data.google_oauth || { configured: false, redirect_uri: "" };

      if (urlParams.get("oauth_error")) {
        toast(urlParams.get("oauth_error"), true);
      } else if (urlParams.get("google_connected") === "1") {
        toast("Google Drive connected!");
      }

      if (state.user) {
        await loadGalleries();
      }
      render();
    } catch (err) {
      app.innerHTML = `<div class="center-loading"><p style="color:#dc2626">${esc(err.message)}</p></div>`;
    }
  }

  async function loadGalleries() {
    const data = await api("/api/galleries");
    state.galleries = data.galleries || [];
  }

  async function openGalleryEditor(id, tab = "media") {
    const data = await api(`/api/galleries/${encodeURIComponent(id)}`);
    state.activeGallery = data.gallery;
    state.activeItems = data.items || [];
    state.activeTab = tab;
    state.analytics = null;
    state.selections = null;
    state.mobileShowPreview = false;
    state.view = "editor";
    render();
    if (tab === "analytics") loadAnalytics();
    if (tab === "selections") loadSelections();
  }

  async function loadAnalytics() {
    if (!state.activeGallery) return;
    try {
      state.analytics = await api(
        `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/analytics`
      );
      if (state.view === "editor" && state.activeTab === "analytics") {
        renderControlsPaneOnly();
      }
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadSelections() {
    if (!state.activeGallery) return;
    try {
      const data = await api(
        `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/selections`
      );
      state.selections = data.selections || [];
      if (state.view === "editor" && state.activeTab === "selections") {
        renderControlsPaneOnly();
      }
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadIntegrationsAndOutbox() {
    try {
      const [intg, box] = await Promise.all([
        api("/api/integrations"),
        api("/api/emails/outbox"),
      ]);
      state.integrations = intg;
      state.outbox = box.emails || [];
      if (state.view === "account") render();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function pushLivePreviewUpdate(overrides = {}) {
    const iframe = document.getElementById("live-preview-frame");
    if (!iframe || !iframe.contentWindow || !state.activeGallery) return;
    iframe.contentWindow.postMessage(
      {
        type: "PICSPOT_LIVE_PREVIEW",
        gallery: { ...state.activeGallery, ...overrides },
        items: state.activeItems,
      },
      window.location.origin
    );
  }

  function render() {
    if (!state.user || state.authMode === "reset") return renderAuth();
    const topbar = renderTopbar();
    if (state.view === "editor" && state.activeGallery) {
      app.innerHTML = `${topbar}${renderSplitWorkspace()}`;
    } else if (state.view === "account") {
      app.innerHTML = `${topbar}<main class="container">${renderAccount()}</main>`;
    } else {
      app.innerHTML = `${topbar}<main class="container">${renderDashboard()}</main>`;
    }
    bindEvents();
  }

  // Re-render only the left controls pane so the right live preview iframe never flickers!
  function renderControlsPaneOnly() {
    const pane = document.getElementById("editor-controls-pane");
    if (!pane || !state.activeGallery) {
      render();
      return;
    }
    pane.innerHTML = renderEditorControlsInner(state.activeGallery);
    bindEditorControlEvents();
    pushLivePreviewUpdate();
  }

  function renderAuth() {
    const mode = state.authMode;
    const googleSvg = `<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

    if (mode === "forgot" || mode === "reset") {
      const isReset = mode === "reset";
      app.innerHTML = `
        <div class="auth-wrap">
          <div class="auth-card">
            <div class="auth-brand"><a href="/" class="logo-link"><img src="/logo_text.svg" alt="PicSpot" /></a></div>
            <h1>${isReset ? "Choose a new password" : "Reset your password"}</h1>
            <p class="auth-sub">${isReset ? "Enter a new password for your studio account." : "We'll send a password reset link to your email."}</p>
            <form id="pw-flow-form">
              ${
                isReset
                  ? `<div class="field"><label for="new-pw">New Password</label><input class="input" id="new-pw" type="password" placeholder="Min 6 characters" required autofocus /></div>`
                  : `<div class="field"><label for="forgot-email">Email</label><input class="input" id="forgot-email" type="email" placeholder="you@example.com" required autofocus /></div>`
              }
              <div class="error-msg" id="auth-err"></div>
              ${
                state.forgotResultUrl
                  ? `<div class="info-box"><strong>Local Outbox Preview Link:</strong><br/><a href="${esc(state.forgotResultUrl)}" style="color:#2563eb;text-decoration:underline;">Click here to reset password now →</a></div>`
                  : ""
              }
              <button class="btn btn-primary" style="width:100%;" type="submit">${isReset ? "Update Password →" : "Send Reset Link →"}</button>
            </form>
            <div style="margin-top:14px;text-align:center;">
              <button type="button" class="link-btn" id="back-to-login">← Back to Sign In</button>
            </div>
          </div>
        </div>`;

      document.getElementById("back-to-login").addEventListener("click", () => {
        state.authMode = "login";
        state.forgotResultUrl = "";
        window.history.replaceState({}, "", "/editor");
        render();
      });

      document.getElementById("pw-flow-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errEl = document.getElementById("auth-err");
        errEl.textContent = "";
        try {
          if (isReset) {
            const password = document.getElementById("new-pw").value;
            const data = await api("/api/auth/reset-password", {
              method: "POST",
              body: JSON.stringify({ token: state.resetToken, password }),
            });
            state.user = data.user;
            state.csrfToken = data.csrf_token || "";
            state.authMode = "login";
            window.history.replaceState({}, "", "/editor");
            await loadGalleries();
            render();
            toast("Password updated!");
          } else {
            const email = document.getElementById("forgot-email").value.trim();
            const data = await api("/api/auth/forgot-password", {
              method: "POST",
              body: JSON.stringify({ email }),
            });
            state.forgotResultUrl = data.local_reset_url || "";
            toast(data.message);
            render();
          }
        } catch (err) {
          errEl.textContent = err.message;
        }
      });
      return;
    }

    const isLogin = mode === "login";
    const redirectParam = state.pendingDrive
      ? `?redirect=${encodeURIComponent(`/editor?drive=${state.pendingDrive}`)}`
      : "";

    app.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <div class="auth-brand">
            <a href="/" class="logo-link"><img src="/logo_text.svg" alt="PicSpot" /></a>
          </div>
          <h1>${isLogin ? "Welcome back" : "Create your studio"}</h1>
          <p class="auth-sub">${isLogin ? "Sign in to manage & sync your photo galleries." : "Turn Google Drive folders into client galleries — 100% free."}</p>

          <a class="btn-google" href="/api/auth/google${redirectParam}" id="google-oauth-btn">
            ${googleSvg}
            <span>Continue with Google</span>
          </a>
          ${
            !state.googleOAuth.configured
              ? `<div class="hint" style="text-align:center;margin-top:6px;font-size:11px;color:var(--muted);">Tip: Sign in below to add your Google OAuth Client ID in Integrations.</div>`
              : ""
          }

          <div class="or-divider">or continue with email</div>

          <div class="tab-switch">
            <button type="button" id="auth-tab-login" class="${isLogin ? "active" : ""}">Sign In</button>
            <button type="button" id="auth-tab-register" class="${!isLogin ? "active" : ""}">Create Account</button>
          </div>

          <form id="auth-form">
            ${
              isLogin
                ? ""
                : `<div class="field"><label for="auth-name">Studio / Full Name</label><input class="input" id="auth-name" type="text" placeholder="e.g. Maya Studio" required /></div>`
            }
            <div class="field">
              <label for="auth-email">Email</label>
              <input class="input" id="auth-email" type="email" placeholder="you@example.com" required />
            </div>
            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <label for="auth-password">Password</label>
                ${isLogin ? `<button type="button" class="link-btn" id="forgot-pw-btn">Forgot password?</button>` : ""}
              </div>
              <input class="input" id="auth-password" type="password" placeholder="${isLogin ? "Enter password" : "Min 6 characters"}" required />
            </div>
            <div class="error-msg" id="auth-err"></div>
            <button class="btn btn-primary" style="width:100%;" type="submit">${isLogin ? "Sign In →" : "Create Account →"}</button>
          </form>

          <div class="demo-hint">
            <span>Demo: <strong>demo@picspot.local</strong> / <strong>demo1234</strong></span>
            <button type="button" class="btn btn-sm" id="fill-demo-btn">Use Demo</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("auth-tab-login").addEventListener("click", () => {
      state.authMode = "login";
      render();
    });
    document.getElementById("auth-tab-register").addEventListener("click", () => {
      state.authMode = "register";
      render();
    });
    document.getElementById("forgot-pw-btn")?.addEventListener("click", () => {
      state.authMode = "forgot";
      state.forgotResultUrl = "";
      render();
    });
    document.getElementById("fill-demo-btn").addEventListener("click", () => {
      state.authMode = "login";
      render();
      document.getElementById("auth-email").value = "demo@picspot.local";
      document.getElementById("auth-password").value = "demo1234";
    });

    document.getElementById("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("auth-err");
      errEl.textContent = "";
      try {
        const email = document.getElementById("auth-email").value.trim();
        const password = document.getElementById("auth-password").value;
        const payload = isLogin
          ? { email, password }
          : {
              name: document.getElementById("auth-name").value.trim(),
              email,
              password,
            };
        const data = await api(
          isLogin ? "/api/auth/login" : "/api/auth/register",
          { method: "POST", body: JSON.stringify(payload) }
        );
        state.user = data.user;
        state.csrfToken = data.csrf_token || "";
        await loadGalleries();
        render();
        toast(isLogin ? "Signed in!" : "Account created!");
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  function renderTopbar() {
    const driveBadge = state.user.google_drive_connected
      ? `<span class="badge badge-green">Google Drive Connected</span>`
      : `<a href="/api/auth/google" class="btn btn-sm">Connect Google Drive</a>`;

    return `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="top-left">
            <a href="/" class="logo-link"><img src="/logo_text.svg" alt="PicSpot" /></a>
            <button type="button" class="btn btn-sm ${state.view === "dashboard" ? "btn-primary" : ""}" id="nav-dashboard">My Galleries</button>
            <a href="/gallery/colorful-interior-by-polina-kuzovkova" target="_blank" class="btn btn-sm">Demo Gallery ↗</a>
            <button type="button" class="btn btn-sm ${state.view === "account" ? "btn-primary" : ""}" id="nav-account">Account &amp; Integrations</button>
          </div>
          <div class="top-right">
            ${driveBadge}
            <span style="font-size:13px;font-weight:700;">${esc(state.user.name)}</span>
            <button type="button" class="btn btn-sm" id="logout-btn">Sign Out</button>
          </div>
        </div>
      </header>
    `;
  }

  function renderDashboard() {
    const totalViews = state.galleries.reduce((s, g) => s + (g.views_count || 0), 0);
    const totalLikes = state.galleries.reduce((s, g) => s + (g.likes_count || 0), 0);
    const totalDownloads = state.galleries.reduce((s, g) => s + (g.downloads_count || 0), 0);

    const cards = state.galleries
      .map(
        (g) => `
      <article class="gal-card">
        <div class="gal-cover">
          <img src="${esc(g.cover_url || "/picspot-demo.webp")}" alt="${esc(g.title)}" loading="lazy" />
          <span class="privacy-pill">${g.privacy === "password" ? "🔒 Password" : esc(g.privacy)}</span>
        </div>
        <div class="gal-body">
          <h3>${esc(g.title)}</h3>
          <div class="gal-meta">${g.items_count} items · ${g.views_count} views · ${g.likes_count} likes · ${g.downloads_count} downloads${g.selections_count ? ` · ★ ${g.selections_count} picks` : ""}</div>
          <div class="gal-meta">/gallery/${esc(g.slug)}</div>
          <div class="gal-actions">
            <button type="button" class="btn btn-primary btn-sm" data-edit="${esc(g.id)}">Edit Live</button>
            <a class="btn btn-sm" href="/gallery/${encodeURIComponent(g.slug)}" target="_blank">Open ↗</a>
            <button type="button" class="btn btn-danger btn-sm" data-delete="${esc(g.id)}" style="margin-left:auto;">Delete</button>
          </div>
        </div>
      </article>`
      )
      .join("");

    return `
      <div class="page-head">
        <div>
          <h1>Your Galleries</h1>
          <p>Zero-copy Google Drive sync, Sharp on-the-fly WebP/AVIF CDN, live split-pane preview, and PostgreSQL analytics.</p>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Galleries</div><div class="stat-value">${state.galleries.length}</div></div>
        <div class="stat-card"><div class="stat-label">Total Views</div><div class="stat-value">${totalViews}</div></div>
        <div class="stat-card"><div class="stat-label">Total Likes</div><div class="stat-value">${totalLikes}</div></div>
        <div class="stat-card"><div class="stat-label">Downloads</div><div class="stat-value">${totalDownloads}</div></div>
      </div>

      <form class="create-bar" id="create-gallery-form">
        <h2 class="create-bar-title">Create a New Gallery — Paste a Drive folder link, browse Drive, or upload directly</h2>
        <input class="input" id="new-title" type="text" placeholder="Gallery title (e.g. Summer Wedding)" required />
        <input class="input" id="new-drive" type="text" placeholder="Optional Google Drive folder link or ID" value="${esc(state.pendingDrive)}" />
        <button type="button" class="btn" id="browse-drive-create-btn">📁 Browse Drive</button>
        <button class="btn btn-primary" type="submit">+ Create Gallery</button>
      </form>

      ${
        state.galleries.length === 0
          ? `<div class="card" style="text-align:center;padding:44px;"><h3 style="margin:0 0 8px;">No galleries yet</h3><p style="color:var(--muted);margin:0;">Create your first gallery above to sync from Google Drive or upload files.</p></div>`
          : `<div class="gallery-grid">${cards}</div>`
      }
    `;
  }

  function renderSplitWorkspace() {
    const g = state.activeGallery;
    const previewUrl = `/gallery/${encodeURIComponent(g.slug)}?preview=1&noview=1`;
    return `
      <div class="mobile-pane-toggle">
        <button type="button" class="btn btn-sm ${!state.mobileShowPreview ? "btn-primary" : ""}" id="mob-show-edit" style="flex:1;">Edit Controls</button>
        <button type="button" class="btn btn-sm ${state.mobileShowPreview ? "btn-primary" : ""}" id="mob-show-preview" style="flex:1;">Live Preview</button>
      </div>
      <div class="editor-workspace ${state.mobileShowPreview ? "mobile-show-preview" : ""}" id="editor-workspace">
        <section class="editor-controls-pane" id="editor-controls-pane">
          ${renderEditorControlsInner(g)}
        </section>
        <section class="editor-preview-pane">
          <div class="preview-toolbar">
            <div style="display:flex;align-items:center;gap:8px;">
              <strong style="font-size:12px;">Live Preview</strong>
              <span class="badge">/gallery/${esc(g.slug)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="btn btn-sm ${state.previewViewport === "desktop" ? "btn-primary" : ""}" id="vp-desktop">Desktop</button>
              <button type="button" class="btn btn-sm ${state.previewViewport === "mobile" ? "btn-primary" : ""}" id="vp-mobile">Mobile</button>
              <button type="button" class="btn btn-sm" id="vp-refresh" title="Reload preview">↻</button>
              <a class="btn btn-sm" href="/gallery/${encodeURIComponent(g.slug)}" target="_blank">Open ↗</a>
            </div>
          </div>
          <div class="preview-stage">
            <iframe
              id="live-preview-frame"
              class="preview-frame ${state.previewViewport === "mobile" ? "viewport-mobile" : ""}"
              src="${esc(previewUrl)}"
              title="Live Gallery Preview"
            ></iframe>
          </div>
        </section>
      </div>
    `;
  }

  function renderEditorControlsInner(g) {
    const tabs = [
      { id: "media", label: `Media (${state.activeItems.length})` },
      { id: "design", label: "Design" },
      { id: "privacy", label: "Privacy" },
      { id: "selections", label: `Selections${g.selections_count ? ` (${g.selections_count})` : ""}` },
      { id: "share", label: "Drive & Email" },
      { id: "analytics", label: "Stats" },
    ];

    let panel = "";
    if (state.activeTab === "media") panel = renderMediaTab(g);
    else if (state.activeTab === "design") panel = renderDesignTab(g);
    else if (state.activeTab === "privacy") panel = renderPrivacyTab(g);
    else if (state.activeTab === "selections") panel = renderSelectionsTab(g);
    else if (state.activeTab === "share") panel = renderShareTab(g);
    else if (state.activeTab === "analytics") panel = renderAnalyticsTab();

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
        <button type="button" class="btn btn-sm" id="back-dashboard">← Galleries</button>
        ${
          g.drive_folder_id
            ? `<button type="button" class="btn btn-sm" id="quick-drive-sync-btn">↻ Sync Drive Folder</button>`
            : `<button type="button" class="btn btn-sm" id="quick-browse-drive-btn">📁 Connect Drive Folder</button>`
        }
      </div>
      <h1 style="margin:0 0 12px;font-size:21px;font-weight:800;">${esc(g.title)}</h1>

      <div class="tabs">
        ${tabs
          .map(
            (t) =>
              `<button type="button" class="${state.activeTab === t.id ? "active" : ""}" data-tab="${t.id}">${t.label}</button>`
          )
          .join("")}
      </div>

      ${panel}
    `;
  }

  function renderMediaTab(g) {
    const itemCards = state.activeItems
      .map(
        (it, idx) => `
      <div class="item-card" draggable="true" data-item-id="${esc(it.id)}" data-idx="${idx}">
        <div class="item-thumb">
          ${g.cover_item_id === it.id ? `<span class="cover-tag">COVER</span>` : ""}
          <span class="source-tag">${it.source === "drive" ? "DRIVE" : it.type === "video" ? "VIDEO" : `#${idx + 1}`}</span>
          ${
            it.type === "video"
              ? `<div style="width:100%;height:100%;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;">▶ HD VIDEO</div>`
              : `<img src="${esc(it.cdn_url ? `${it.cdn_url}?w=360` : it.url)}" alt="${esc(it.title || it.filename)}" loading="lazy" />`
          }
        </div>
        <div class="item-info">
          <input class="input" data-item-title="${esc(it.id)}" value="${esc(it.title || it.filename)}" placeholder="Title" />
          <div class="item-stats">
            <span>♥ ${it.likes_count || 0} · ↓ ${it.downloads_count || 0}</span>
            <span>Drag ⠿</span>
          </div>
          <div class="item-btns">
            <button type="button" class="btn btn-sm" data-move-item="${esc(it.id)}" data-dir="-1" title="Move Earlier" ${idx === 0 ? "disabled" : ""}>←</button>
            <button type="button" class="btn btn-sm" data-move-item="${esc(it.id)}" data-dir="1" title="Move Later" ${idx === state.activeItems.length - 1 ? "disabled" : ""}>→</button>
            <button type="button" class="btn btn-sm" data-set-cover="${esc(it.id)}" style="flex:1;">${g.cover_item_id === it.id ? "Cover" : "Set Cover"}</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-item="${esc(it.id)}">✕</button>
          </div>
        </div>
      </div>`
      )
      .join("");

    return `
      <div class="dropzone" id="dropzone">
        <h3>Drop photos or 4K videos here (or sync from Google Drive)</h3>
        <p>Streaming multipart upload up to 500MB/file · Drag cards below to reorder</p>
        <input type="file" id="file-input" multiple accept="image/*,video/mp4,video/webm,video/quicktime" style="display:none;" />
        <div style="margin-top:12px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="browse-files-btn">Upload Files</button>
          <button type="button" class="btn btn-sm" id="media-browse-drive-btn">📁 Sync from Google Drive</button>
        </div>
      </div>

      ${
        state.uploadProgress > 0
          ? `<div class="progress-wrap"><div class="progress-bar" style="width:${state.uploadProgress}%"></div></div>`
          : ""
      }

      <form class="card" id="add-url-form" style="margin-bottom:14px;padding:14px;">
        <div style="font-size:12px;font-weight:800;margin-bottom:8px;">Add YouTube / Vimeo / External Media URL</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <input class="input" id="media-url" type="url" placeholder="https://www.youtube.com/watch?v=..." required style="flex:2 1 180px;" />
          <select class="select" id="media-type" style="flex:0 0 92px;">
            <option value="video">Video</option>
            <option value="image">Image</option>
          </select>
          <button class="btn btn-primary btn-sm" type="submit">+ Add</button>
        </div>
      </form>

      ${
        state.activeItems.length === 0
          ? `<div class="card" style="text-align:center;color:var(--muted);">No media items yet. Sync a Google Drive folder or drop files above.</div>`
          : `<div class="items-grid" id="sortable-items-grid">${itemCards}</div>`
      }
    `;
  }

  function renderDesignTab(g) {
    return `
      <form class="card" id="design-form">
        <p style="margin:0 0 12px;font-size:12px;color:var(--muted);">Changes preview live on the right as you edit.</p>
        <div class="form-grid">
          <div class="field">
            <label for="g-title">Gallery Title</label>
            <input class="input" id="g-title" value="${esc(g.title)}" required />
          </div>
          <div class="field">
            <label for="g-slug">URL Slug</label>
            <input class="input" id="g-slug" value="${esc(g.slug)}" required />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="g-desc">Description</label>
            <textarea class="textarea" id="g-desc">${esc(g.description)}</textarea>
          </div>
          <div class="field">
            <label for="g-layout">Layout</label>
            <select class="select" id="g-layout">
              <option value="masonry" ${g.layout === "masonry" ? "selected" : ""}>Masonry</option>
              <option value="grid" ${g.layout === "grid" ? "selected" : ""}>Uniform Grid</option>
              <option value="justified" ${g.layout === "justified" ? "selected" : ""}>Justified Rows</option>
            </select>
          </div>
          <div class="field">
            <label for="g-theme">Theme</label>
            <select class="select" id="g-theme">
              <option value="light" ${g.theme === "light" ? "selected" : ""}>Light</option>
              <option value="dark" ${g.theme === "dark" ? "selected" : ""}>Dark</option>
            </select>
          </div>
          <div class="field">
            <label for="g-cols">Desktop Columns</label>
            <select class="select" id="g-cols">
              <option value="2" ${Number(g.columns) === 2 ? "selected" : ""}>2 Columns</option>
              <option value="3" ${Number(g.columns) === 3 ? "selected" : ""}>3 Columns</option>
              <option value="4" ${Number(g.columns) === 4 ? "selected" : ""}>4 Columns</option>
            </select>
          </div>
          <div class="field">
            <label for="g-brand-name">Brand Name</label>
            <input class="input" id="g-brand-name" value="${esc(g.brand_name)}" placeholder="Your Studio Name" />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="g-brand-url">Brand Website Link</label>
            <input class="input" id="g-brand-url" value="${esc(g.brand_url)}" placeholder="https://yourstudio.com" />
          </div>
        </div>

        <div class="toggle-row">
          <div><strong>Remove PicSpot Branding</strong><span>Show only your studio name in the gallery header &amp; footer.</span></div>
          <input type="checkbox" id="g-hide-branding" ${g.hide_branding ? "checked" : ""} />
        </div>
        <div class="toggle-row">
          <div><strong>Show Filenames</strong><span>Display original filenames under each photo for proofing.</span></div>
          <input type="checkbox" id="g-show-filenames" ${g.show_filenames ? "checked" : ""} />
        </div>

        <button class="btn btn-primary" style="width:100%;margin-top:10px;" type="submit">Save Design Settings</button>
      </form>
    `;
  }

  function renderPrivacyTab(g) {
    return `
      <form class="card" id="privacy-form">
        <div class="form-grid">
          <div class="field">
            <label for="p-privacy">Visibility</label>
            <select class="select" id="p-privacy">
              <option value="public" ${g.privacy === "public" ? "selected" : ""}>Public (Anyone with link)</option>
              <option value="unlisted" ${g.privacy === "unlisted" ? "selected" : ""}>Unlisted</option>
              <option value="password" ${g.privacy === "password" ? "selected" : ""}>Password Protected</option>
            </select>
          </div>
          <div class="field">
            <label for="p-expires">Expiration Date</label>
            <input class="input" id="p-expires" type="date" value="${esc(g.expires_at ? g.expires_at.slice(0, 10) : "")}" />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="p-password">Gallery Password ${g.has_password ? "(Set)" : ""}</label>
            <input class="input" id="p-password" type="password" placeholder="${g.has_password ? "Leave blank to keep current password" : "Enter client password"}" />
          </div>
        </div>

        <div class="toggle-row">
          <div><strong>Allow Individual Downloads</strong><span>Visitors can download full-resolution original files.</span></div>
          <input type="checkbox" id="p-downloads" ${g.allow_downloads ? "checked" : ""} />
        </div>
        <div class="toggle-row">
          <div><strong>Allow Bulk ZIP Download</strong><span>Visitors can download the entire gallery or favorites as a .zip.</span></div>
          <input type="checkbox" id="p-bulk-zip" ${g.allow_bulk_download !== false ? "checked" : ""} />
        </div>
        <div class="toggle-row">
          <div><strong>Collect Likes &amp; Favorites</strong><span>Visitors can heart photos to build a favorites list.</span></div>
          <input type="checkbox" id="p-likes" ${g.allow_likes ? "checked" : ""} />
        </div>
        <div class="toggle-row">
          <div><strong>Allow Client Selection Submissions</strong><span>Clients can submit hearted picks &amp; notes directly to you.</span></div>
          <input type="checkbox" id="p-selections" ${g.allow_client_selections !== false ? "checked" : ""} />
        </div>

        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary" style="flex:1;" type="submit">Save Privacy Settings</button>
          ${g.has_password ? `<button type="button" class="btn btn-danger" id="clear-pw-btn">Remove Password</button>` : ""}
        </div>
      </form>
    `;
  }

  function renderSelectionsTab(g) {
    if (!state.selections) {
      return `<div class="card"><div class="spinner"></div></div>`;
    }
    if (state.selections.length === 0) {
      return `
        <div class="card" style="text-align:center;padding:32px;">
          <h3 style="margin:0 0 6px;font-size:16px;">No Client Selections Yet</h3>
          <p style="margin:0;font-size:13px;color:var(--muted);">When clients heart photos and click "Send to Photographer" in your gallery, their picks, Lightroom filter lists, CSVs, and ZIPs appear here.</p>
        </div>`;
    }
    return state.selections
      .map(
        (sel) => `
      <div class="card" style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
          <div>
            <strong>${esc(sel.client_name)}</strong>
            <div style="font-size:12px;color:var(--muted);">${esc(sel.client_email)} · ${esc(new Date(sel.created_at).toLocaleString())}</div>
          </div>
          <span class="badge badge-orange">♥ ${sel.items.length} picks</span>
        </div>
        ${sel.notes ? `<div class="info-box" style="margin-bottom:10px;"><strong>Notes:</strong> ${esc(sel.notes)}</div>` : ""}
        <div class="field">
          <label>Lightroom Filename Filter</label>
          <input class="input" readonly value="${esc(sel.lightroom_filter)}" />
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button type="button" class="btn btn-sm btn-primary" data-copy-lr="${esc(sel.lightroom_filter)}">Copy Lightroom List</button>
          <button type="button" class="btn btn-sm" data-csv-sel="${esc(sel.id)}">Export CSV</button>
          <a class="btn btn-sm" href="/api/galleries/${encodeURIComponent(g.id)}/selections/${encodeURIComponent(sel.id)}/zip">↓ Download Picks ZIP</a>
        </div>
      </div>`
      )
      .join("");
  }

  function renderShareTab(g) {
    const shareUrl = `${window.location.origin}/gallery/${g.slug}`;
    return `
      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin:0 0 6px;font-size:15px;">Direct Gallery Link</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input class="input" id="share-url-input" value="${esc(shareUrl)}" readonly style="flex:1 1 200px;" />
          <button type="button" class="btn btn-primary btn-sm" id="copy-share-btn">Copy</button>
        </div>
      </div>

      <form class="card" id="drive-sync-form" style="margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <h3 style="margin:0;font-size:15px;">Google Drive Zero-Copy Sync</h3>
          <button type="button" class="btn btn-sm" id="share-browse-drive-btn">📁 Browse Folders</button>
        </div>
        <p style="color:var(--muted);font-size:12px;margin:0 0 10px;">
          Sync photos &amp; videos directly from Google Drive without re-uploading.
          ${g.drive_last_synced_at ? `<br/>Last synced: <strong>${esc(new Date(g.drive_last_synced_at).toLocaleString())}</strong>` : ""}
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input class="input" id="drive-folder-input" value="${esc(g.drive_folder_url)}" placeholder="https://drive.google.com/drive/folders/..." style="flex:1 1 200px;" />
          <button type="submit" class="btn btn-primary btn-sm">↻ Sync Now</button>
        </div>
      </form>

      <form class="card" id="email-invite-form">
        <h3 style="margin:0 0 6px;font-size:15px;">Email Gallery to Client</h3>
        <p style="color:var(--muted);font-size:12px;margin:0 0 10px;">Sends a branded HTML invitation via SMTP (and records a copy in your Email Outbox).</p>
        <div class="field"><label for="inv-to">Client Email</label><input class="input" id="inv-to" type="email" placeholder="client@example.com" required /></div>
        <div class="field"><label for="inv-msg">Personal Message (Optional)</label><textarea class="textarea" id="inv-msg" placeholder="Your photos are ready! Heart your favorites and download high-res copies."></textarea></div>
        <div class="field"><label for="inv-pw">Include Password Hint (Optional)</label><input class="input" id="inv-pw" type="text" placeholder="Only if gallery is password protected" /></div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Send Gallery Email →</button>
      </form>
    `;
  }

  function renderAnalyticsTab() {
    if (!state.analytics) {
      return `<div class="card"><div class="spinner"></div></div>`;
    }
    const { stats, top_items, recent_events } = state.analytics;
    return `
      <div class="stats-grid" style="grid-template-columns:repeat(2,1fr);margin-bottom:14px;">
        <div class="stat-card"><div class="stat-label">Views</div><div class="stat-value">${stats.views}</div></div>
        <div class="stat-card"><div class="stat-label">Unique Visitors</div><div class="stat-value">${stats.unique_visitors}</div></div>
        <div class="stat-card"><div class="stat-label">Likes</div><div class="stat-value">${stats.likes}</div></div>
        <div class="stat-card"><div class="stat-label">Downloads</div><div class="stat-value">${stats.downloads}</div></div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin:0 0 10px;font-size:15px;">Top Performing Media</h3>
        <div class="event-list">
          ${
            top_items.length === 0
              ? `<p style="color:var(--muted);margin:0;">No items yet.</p>`
              : top_items
                  .map(
                    (i) => `
                <div class="event-row">
                  <span><strong>${esc(i.title || i.filename)}</strong></span>
                  <span style="color:var(--muted);font-weight:700;">♥ ${i.likes_count} · ↓ ${i.downloads_count}</span>
                </div>`
                  )
                  .join("")
          }
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;font-size:15px;">Recent Activity</h3>
        <div class="event-list">
          ${
            recent_events.length === 0
              ? `<p style="color:var(--muted);margin:0;">No events yet.</p>`
              : recent_events
                  .slice(0, 12)
                  .map(
                    (ev) => `
                <div class="event-row">
                  <span class="badge ${ev.event_type === "like" ? "badge-orange" : ev.event_type.includes("download") || ev.event_type === "bulk_zip" ? "badge-green" : ""}">${esc(ev.event_type)}</span>
                  <span style="color:var(--muted);">${esc(new Date(ev.created_at).toLocaleString())}</span>
                </div>`
                  )
                  .join("")
          }
        </div>
      </div>
    `;
  }

  function renderAccount() {
    const u = state.user;
    const intg = state.integrations;

    return `
      <div class="page-head">
        <div>
          <h1>Account &amp; Integrations</h1>
          <p>All studio features are unlocked for free — configure your profile, Google OAuth + Drive sync, and SMTP email delivery.</p>
        </div>
      </div>

      <div class="form-grid" style="margin-bottom:18px;">
        <form class="card" id="profile-form">
          <h3 style="margin:0 0 14px;">Studio Profile</h3>
          <div class="field"><label for="prof-name">Name</label><input class="input" id="prof-name" value="${esc(u.name)}" required /></div>
          <div class="field"><label for="prof-brand">Default Brand Name</label><input class="input" id="prof-brand" value="${esc(u.brand_name)}" /></div>
          <div class="field"><label for="prof-url">Default Brand Website</label><input class="input" id="prof-url" value="${esc(u.brand_url)}" /></div>
          <button class="btn btn-primary" type="submit">Save Profile</button>
        </form>

        <div class="card">
          <h3 style="margin:0 0 8px;">Google Account &amp; Drive Connection</h3>
          <p style="font-size:13px;color:var(--muted);margin:0 0 14px;">
            ${
              u.google_drive_connected
                ? `Connected as <strong>${esc(u.google_email || u.email)}</strong>. You can browse folders and sync directly from Google Drive without re-uploading.`
                : `Connect Google Drive via OAuth 2.0 so you never have to re-upload photos.`
            }
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            <a class="btn btn-primary" href="/api/auth/google">${u.google_drive_connected ? "Reconnect Google Drive" : "Connect Google Drive →"}</a>
            ${u.google_drive_connected ? `<button type="button" class="btn btn-danger" id="disconnect-google-btn">Disconnect</button>` : ""}
          </div>
          ${
            intg
              ? `<div class="info-box" style="margin:0;">
                   <strong>Authorized Redirect URI for Google Cloud Console:</strong><br/>
                   <code>${esc(intg.google.redirect_uri)}</code>
                 </div>`
              : ""
          }
        </div>
      </div>

      ${
        !intg
          ? `<div class="card"><div class="spinner"></div></div>`
          : `
      <form class="card" id="integrations-form" style="margin-bottom:18px;">
        <h3 style="margin:0 0 6px;">OAuth &amp; SMTP Server Credentials (Encrypted in PostgreSQL)</h3>
        <p style="font-size:13px;color:var(--muted);margin:0 0 16px;">Configure via <code>.env</code> or save directly here (encrypted at rest with AES-256-GCM).</p>
        <div class="form-grid">
          <div class="field">
            <label for="cfg-gid">Google OAuth Client ID</label>
            <input class="input" id="cfg-gid" value="${esc(intg.google.client_id)}" placeholder="xxx.apps.googleusercontent.com" />
          </div>
          <div class="field">
            <label for="cfg-gsec">Google OAuth Client Secret ${intg.google.has_client_secret ? "(Saved)" : ""}</label>
            <input class="input" id="cfg-gsec" type="password" placeholder="${intg.google.has_client_secret ? "Leave blank to keep saved secret" : "GOCSPX-..."}" />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="cfg-gkey">Optional Google Drive API Key (Public folder fallback) ${intg.google.has_drive_api_key ? "(Saved)" : ""}</label>
            <input class="input" id="cfg-gkey" type="password" placeholder="${intg.google.has_drive_api_key ? "Leave blank to keep saved API key" : "AIza..."}" />
          </div>
          <div class="field">
            <label for="cfg-shost">SMTP Host</label>
            <input class="input" id="cfg-shost" value="${esc(intg.smtp.host)}" placeholder="smtp.gmail.com or smtp.resend.com" />
          </div>
          <div class="field">
            <label for="cfg-sport">SMTP Port</label>
            <input class="input" id="cfg-sport" type="number" value="${esc(intg.smtp.port)}" />
          </div>
          <div class="field">
            <label for="cfg-suser">SMTP Username</label>
            <input class="input" id="cfg-suser" value="${esc(intg.smtp.user)}" placeholder="apikey or email" />
          </div>
          <div class="field">
            <label for="cfg-spass">SMTP Password ${intg.smtp.has_pass ? "(Saved)" : ""}</label>
            <input class="input" id="cfg-spass" type="password" placeholder="${intg.smtp.has_pass ? "Leave blank to keep saved password" : "App password / API key"}" />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="cfg-sfrom">From Name &amp; Address</label>
            <input class="input" id="cfg-sfrom" value="${esc(intg.smtp.from)}" placeholder="Maya Studio <hello@mayastudio.com>" />
          </div>
        </div>
        <button class="btn btn-primary" type="submit">Save Integration Settings</button>
      </form>

      <div class="card">
        <h3 style="margin:0 0 10px;">Email Outbox (${state.outbox.length})</h3>
        <p style="font-size:12px;color:var(--muted);margin:0 0 12px;">Every password reset, client gallery invite, and client favorites alert is logged here (and sent via SMTP when configured).</p>
        <div class="event-list">
          ${
            state.outbox.length === 0
              ? `<p style="color:var(--muted);margin:0;">No outbound emails recorded yet.</p>`
              : state.outbox
                  .map(
                    (m) => `
                <details style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface-alt);">
                  <summary style="cursor:pointer;font-size:13px;font-weight:700;">
                    ${esc(m.subject)} → <span style="color:var(--muted);font-weight:600;">${esc(m.to_email)}</span>
                    <span class="badge ${m.transport_status === "sent_smtp" ? "badge-green" : ""}" style="margin-left:6px;">${esc(m.transport_status)}</span>
                  </summary>
                  <pre style="white-space:pre-wrap;font-size:12px;color:var(--text);margin:10px 0 0;font-family:inherit;">${esc(m.text_body)}</pre>
                </details>`
                  )
                  .join("")
          }
        </div>
      </div>`
      }
    `;
  }

  // ─── Native Google Drive Folder Browser Modal ──────────────────
  async function openDriveFolderModal(onSelectFolder) {
    state.driveModalCallback = onSelectFolder;
    driveModal.classList.remove("hidden");
    await fetchDriveFoldersList("");
  }

  function closeDriveFolderModal() {
    driveModal.classList.add("hidden");
    state.driveModalCallback = null;
  }

  async function fetchDriveFoldersList(query = "") {
    driveListEl.innerHTML = `<div style="padding:24px;text-align:center;"><div class="spinner" style="margin:0 auto;"></div></div>`;
    try {
      const data = await api(
        `/api/drive/folders?q=${encodeURIComponent(query)}`
      );
      if (!data.folders || data.folders.length === 0) {
        driveListEl.innerHTML = `<p style="text-align:center;color:var(--muted);font-size:13px;">No matching folders found in your Google Drive.</p>`;
        return;
      }
      driveListEl.innerHTML = data.folders
        .map(
          (f) => `
        <div class="drive-folder-row">
          <div>
            <strong style="font-size:13px;">📁 ${esc(f.name)}</strong>
            <div style="font-size:11px;color:var(--muted);">${esc(f.id)}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-pick-folder="${esc(f.folder_url)}" data-pick-name="${esc(f.name)}">Select Folder</button>
        </div>`
        )
        .join("");

      driveListEl.querySelectorAll("[data-pick-folder]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cb = state.driveModalCallback;
          closeDriveFolderModal();
          if (cb) cb(btn.dataset.pickFolder, btn.dataset.pickName);
        });
      });
    } catch (err) {
      driveListEl.innerHTML = `
        <div class="info-box">
          <p style="margin:0 0 10px;"><strong>${esc(err.message)}</strong></p>
          <a class="btn btn-primary btn-sm" href="/api/auth/google">Connect Google Drive via OAuth →</a>
        </div>`;
    }
  }

  document
    .getElementById("drive-modal-close")
    .addEventListener("click", closeDriveFolderModal);
  driveModal.addEventListener("click", (e) => {
    if (e.target === driveModal) closeDriveFolderModal();
  });
  document.getElementById("drive-search-btn").addEventListener("click", () => {
    fetchDriveFoldersList(document.getElementById("drive-search-input").value);
  });

  function bindEvents() {
    document.getElementById("nav-dashboard")?.addEventListener("click", async () => {
      state.view = "dashboard";
      await loadGalleries();
      render();
    });
    document.getElementById("nav-account")?.addEventListener("click", () => {
      state.view = "account";
      render();
      loadIntegrationsAndOutbox();
    });
    document.getElementById("logout-btn")?.addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      state.user = null;
      state.csrfToken = "";
      state.galleries = [];
      render();
    });

    // Dashboard
    document
      .getElementById("browse-drive-create-btn")
      ?.addEventListener("click", () => {
        openDriveFolderModal((folderUrl, folderName) => {
          const driveInp = document.getElementById("new-drive");
          const titleInp = document.getElementById("new-title");
          if (driveInp) driveInp.value = folderUrl;
          if (titleInp && !titleInp.value.trim()) titleInp.value = folderName;
        });
      });

    document
      .getElementById("create-gallery-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const title = document.getElementById("new-title").value.trim();
          const drive_folder_url = document
            .getElementById("new-drive")
            .value.trim();
          const data = await api("/api/galleries", {
            method: "POST",
            body: JSON.stringify({ title, drive_folder_url }),
          });
          state.pendingDrive = "";
          window.history.replaceState({}, "", "/editor");
          await loadGalleries();
          await openGalleryEditor(data.gallery.id, "media");
          if (data.drive_sync) {
            toast(`Synced ${data.drive_sync.added} file(s) from Google Drive!`);
          } else if (data.drive_warning) {
            toast(data.drive_warning, true);
          } else {
            toast("Gallery created!");
          }
        } catch (err) {
          toast(err.message, true);
        }
      });

    app.querySelectorAll("[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openGalleryEditor(btn.dataset.edit));
    });

    app.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this gallery and its uploaded files?")) return;
        try {
          await api(`/api/galleries/${encodeURIComponent(btn.dataset.delete)}`, {
            method: "DELETE",
          });
          await loadGalleries();
          render();
          toast("Gallery deleted");
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    // Split workspace preview toolbar & mobile toggle
    document.getElementById("mob-show-edit")?.addEventListener("click", () => {
      state.mobileShowPreview = false;
      document
        .getElementById("editor-workspace")
        ?.classList.remove("mobile-show-preview");
      document.getElementById("mob-show-edit")?.classList.add("btn-primary");
      document.getElementById("mob-show-preview")?.classList.remove("btn-primary");
    });
    document.getElementById("mob-show-preview")?.addEventListener("click", () => {
      state.mobileShowPreview = true;
      document
        .getElementById("editor-workspace")
        ?.classList.add("mobile-show-preview");
      document.getElementById("mob-show-preview")?.classList.add("btn-primary");
      document.getElementById("mob-show-edit")?.classList.remove("btn-primary");
      pushLivePreviewUpdate();
    });
    document.getElementById("vp-desktop")?.addEventListener("click", () => {
      state.previewViewport = "desktop";
      document
        .getElementById("live-preview-frame")
        ?.classList.remove("viewport-mobile");
      document.getElementById("vp-desktop")?.classList.add("btn-primary");
      document.getElementById("vp-mobile")?.classList.remove("btn-primary");
    });
    document.getElementById("vp-mobile")?.addEventListener("click", () => {
      state.previewViewport = "mobile";
      document
        .getElementById("live-preview-frame")
        ?.classList.add("viewport-mobile");
      document.getElementById("vp-mobile")?.classList.add("btn-primary");
      document.getElementById("vp-desktop")?.classList.remove("btn-primary");
    });
    document.getElementById("vp-refresh")?.addEventListener("click", () => {
      const iframe = document.getElementById("live-preview-frame");
      if (iframe) iframe.contentWindow.location.reload();
    });

    bindEditorControlEvents();

    // Account & Integrations
    document
      .getElementById("disconnect-google-btn")
      ?.addEventListener("click", async () => {
        try {
          await api("/api/auth/google/disconnect", { method: "POST" });
          state.user.google_drive_connected = false;
          render();
          toast("Google Drive disconnected");
        } catch (err) {
          toast(err.message, true);
        }
      });

    document
      .getElementById("profile-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const data = await api("/api/auth/profile", {
            method: "PATCH",
            body: JSON.stringify({
              name: document.getElementById("prof-name").value.trim(),
              brand_name: document.getElementById("prof-brand").value.trim(),
              brand_url: document.getElementById("prof-url").value.trim(),
            }),
          });
          state.user = data.user;
          render();
          toast("Profile saved!");
        } catch (err) {
          toast(err.message, true);
        }
      });

    document
      .getElementById("integrations-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const payload = {
            google_client_id: document.getElementById("cfg-gid").value.trim(),
            smtp_host: document.getElementById("cfg-shost").value.trim(),
            smtp_port: document.getElementById("cfg-sport").value.trim(),
            smtp_user: document.getElementById("cfg-suser").value.trim(),
            smtp_from: document.getElementById("cfg-sfrom").value.trim(),
          };
          const gsec = document.getElementById("cfg-gsec").value.trim();
          const gkey = document.getElementById("cfg-gkey").value.trim();
          const spass = document.getElementById("cfg-spass").value.trim();
          if (gsec) payload.google_client_secret = gsec;
          if (gkey) payload.google_drive_api_key = gkey;
          if (spass) payload.smtp_pass = spass;

          await api("/api/integrations", {
            method: "PATCH",
            body: JSON.stringify(payload),
          });
          await loadIntegrationsAndOutbox();
          toast("Integration settings encrypted & saved!");
        } catch (err) {
          toast(err.message, true);
        }
      });
  }

  function bindEditorControlEvents() {
    document
      .getElementById("back-dashboard")
      ?.addEventListener("click", async () => {
        state.view = "dashboard";
        await loadGalleries();
        render();
      });

    document
      .getElementById("quick-drive-sync-btn")
      ?.addEventListener("click", () => runDriveSync(""));

    const browseAndSyncHandler = () => {
      openDriveFolderModal((folderUrl) => runDriveSync(folderUrl));
    };
    document
      .getElementById("quick-browse-drive-btn")
      ?.addEventListener("click", browseAndSyncHandler);
    document
      .getElementById("media-browse-drive-btn")
      ?.addEventListener("click", browseAndSyncHandler);
    document
      .getElementById("share-browse-drive-btn")
      ?.addEventListener("click", () => {
        openDriveFolderModal((folderUrl) => {
          const inp = document.getElementById("drive-folder-input");
          if (inp) inp.value = folderUrl;
          runDriveSync(folderUrl);
        });
      });

    document.querySelectorAll("#editor-controls-pane [data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        renderControlsPaneOnly();
        if (state.activeTab === "analytics") loadAnalytics();
        if (state.activeTab === "selections") loadSelections();
      });
    });

    // Media uploads (Streaming FormData with XHR progress!)
    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("file-input");
    document
      .getElementById("browse-files-btn")
      ?.addEventListener("click", (e) => {
        e.stopPropagation();
        fileInput?.click();
      });
    dropzone?.addEventListener("click", (e) => {
      if (e.target === dropzone) fileInput?.click();
    });
    dropzone?.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
        dropzone.classList.add("dragover");
      }
    });
    dropzone?.addEventListener("dragleave", () =>
      dropzone.classList.remove("dragover")
    );
    dropzone?.addEventListener("drop", (e) => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        uploadFilesMultipart(e.dataTransfer.files);
      }
    });
    fileInput?.addEventListener("change", () => {
      if (fileInput.files?.length) uploadFilesMultipart(fileInput.files);
    });

    document
      .getElementById("add-url-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const url = document.getElementById("media-url").value.trim();
          const type = document.getElementById("media-type").value;
          const res = await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/url`,
            { method: "POST", body: JSON.stringify({ url, type }) }
          );
          state.activeItems.push(res.item);
          renderControlsPaneOnly();
          toast("Media added!");
        } catch (err) {
          toast(err.message, true);
        }
      });

    // HTML5 Drag-and-Drop Reordering + Touch Move Buttons
    let draggedIdx = null;
    document.querySelectorAll("#sortable-items-grid .item-card").forEach((card) => {
      card.addEventListener("dragstart", (e) => {
        if (e.target.tagName === "INPUT" || e.target.tagName === "BUTTON") {
          e.preventDefault();
          return;
        }
        draggedIdx = Number(card.dataset.idx);
        card.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
      });
      card.addEventListener("dragend", () => {
        draggedIdx = null;
        card.classList.remove("dragging");
        document
          .querySelectorAll(".item-card.drop-target")
          .forEach((el) => el.classList.remove("drop-target"));
      });
      card.addEventListener("dragover", (e) => {
        if (draggedIdx === null) return;
        e.preventDefault();
        card.classList.add("drop-target");
      });
      card.addEventListener("dragleave", () =>
        card.classList.remove("drop-target")
      );
      card.addEventListener("drop", async (e) => {
        if (draggedIdx === null) return;
        e.preventDefault();
        card.classList.remove("drop-target");
        const targetIdx = Number(card.dataset.idx);
        if (targetIdx === draggedIdx) return;
        await reorderItem(draggedIdx, targetIdx);
      });
    });

    document.querySelectorAll("[data-move-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = state.activeItems.findIndex(
          (i) => i.id === btn.dataset.moveItem
        );
        const nextIdx = idx + Number(btn.dataset.dir);
        if (idx >= 0 && nextIdx >= 0 && nextIdx < state.activeItems.length) {
          await reorderItem(idx, nextIdx);
        }
      });
    });

    document.querySelectorAll("[data-item-title]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const it = state.activeItems.find((i) => i.id === inp.dataset.itemTitle);
        if (it) {
          it.title = inp.value;
          pushLivePreviewUpdate();
        }
      });
      inp.addEventListener("change", async () => {
        try {
          await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/${encodeURIComponent(inp.dataset.itemTitle)}`,
            { method: "PATCH", body: JSON.stringify({ title: inp.value }) }
          );
          toast("Title saved");
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    document.querySelectorAll("[data-set-cover]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/${encodeURIComponent(btn.dataset.setCover)}`,
            { method: "PATCH", body: JSON.stringify({ set_cover: true }) }
          );
          state.activeGallery.cover_item_id = btn.dataset.setCover;
          renderControlsPaneOnly();
          toast("Cover updated!");
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    document.querySelectorAll("[data-del-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/${encodeURIComponent(btn.dataset.delItem)}`,
            { method: "DELETE" }
          );
          state.activeItems = state.activeItems.filter(
            (i) => i.id !== btn.dataset.delItem
          );
          renderControlsPaneOnly();
          toast("Item removed");
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    // Live Side-by-Side Design Form
    const designForm = document.getElementById("design-form");
    if (designForm) {
      const readDesignValues = () => ({
        title: document.getElementById("g-title").value,
        slug: document.getElementById("g-slug").value.trim(),
        description: document.getElementById("g-desc").value,
        layout: document.getElementById("g-layout").value,
        theme: document.getElementById("g-theme").value,
        columns: Number(document.getElementById("g-cols").value),
        brand_name: document.getElementById("g-brand-name").value,
        brand_url: document.getElementById("g-brand-url").value,
        hide_branding: document.getElementById("g-hide-branding").checked,
        show_filenames: document.getElementById("g-show-filenames").checked,
      });

      designForm.addEventListener("input", () => {
        pushLivePreviewUpdate(readDesignValues());
      });
      designForm.addEventListener("change", () => {
        pushLivePreviewUpdate(readDesignValues());
      });
      designForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const vals = readDesignValues();
          const prevSlug = state.activeGallery.slug;
          const data = await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}`,
            { method: "PATCH", body: JSON.stringify(vals) }
          );
          state.activeGallery = data.gallery;
          if (data.gallery.slug !== prevSlug) {
            render();
          } else {
            renderControlsPaneOnly();
          }
          toast("Design saved!");
        } catch (err) {
          toast(err.message, true);
        }
      });
    }

    // Privacy Form (also live-previews downloads/likes/bulk-zip toggles!)
    const privacyForm = document.getElementById("privacy-form");
    if (privacyForm) {
      const syncPrivacyPreview = () => {
        pushLivePreviewUpdate({
          allow_downloads: document.getElementById("p-downloads").checked,
          allow_bulk_download: document.getElementById("p-bulk-zip").checked,
          allow_likes: document.getElementById("p-likes").checked,
          allow_client_selections: document.getElementById("p-selections").checked,
        });
      };
      privacyForm.addEventListener("change", syncPrivacyPreview);
      privacyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const pw = document.getElementById("p-password").value;
          const data = await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                privacy: document.getElementById("p-privacy").value,
                expires_at: document.getElementById("p-expires").value,
                password: pw || undefined,
                allow_downloads: document.getElementById("p-downloads").checked,
                allow_bulk_download: document.getElementById("p-bulk-zip").checked,
                allow_likes: document.getElementById("p-likes").checked,
                allow_client_selections:
                  document.getElementById("p-selections").checked,
              }),
            }
          );
          state.activeGallery = data.gallery;
          renderControlsPaneOnly();
          toast("Privacy settings saved!");
        } catch (err) {
          toast(err.message, true);
        }
      });
    }

    document
      .getElementById("clear-pw-btn")
      ?.addEventListener("click", async () => {
        try {
          const data = await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}`,
            {
              method: "PATCH",
              body: JSON.stringify({ clear_password: true, privacy: "public" }),
            }
          );
          state.activeGallery = data.gallery;
          renderControlsPaneOnly();
          toast("Password removed");
        } catch (err) {
          toast(err.message, true);
        }
      });

    // Selections Export
    document.querySelectorAll("[data-copy-lr]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copyLr);
          toast("Lightroom filter list copied!");
        } catch {
          prompt("Lightroom Filename Filter:", btn.dataset.copyLr);
        }
      });
    });

    document.querySelectorAll("[data-csv-sel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sel = (state.selections || []).find(
          (s) => s.id === btn.dataset.csvSel
        );
        if (!sel) return;
        const rows = [
          ["Client Name", "Client Email", "Filename", "Title", "Notes"],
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
            r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")
          )
          .join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${state.activeGallery.slug}-${sel.client_name}-selection.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    });

    // Share & Drive & Email Invite
    document
      .getElementById("copy-share-btn")
      ?.addEventListener("click", async () => {
        const val = document.getElementById("share-url-input").value;
        try {
          await navigator.clipboard.writeText(val);
          toast("Gallery link copied!");
        } catch {
          prompt("Copy link:", val);
        }
      });

    document
      .getElementById("drive-sync-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const url = document.getElementById("drive-folder-input").value.trim();
        await runDriveSync(url);
      });

    document
      .getElementById("email-invite-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const to = document.getElementById("inv-to").value.trim();
          const message = document.getElementById("inv-msg").value.trim();
          const password_hint = document.getElementById("inv-pw").value.trim();
          const res = await api(
            `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/share-email`,
            {
              method: "POST",
              body: JSON.stringify({ to, message, password_hint }),
            }
          );
          document.getElementById("inv-to").value = "";
          toast(
            res.mail.smtp_configured
              ? `Invite emailed to ${to}!`
              : `Invite saved to Email Outbox for ${to}!`
          );
        } catch (err) {
          toast(err.message, true);
        }
      });
  }

  async function reorderItem(fromIdx, toIdx) {
    const moved = state.activeItems.splice(fromIdx, 1)[0];
    state.activeItems.splice(toIdx, 0, moved);
    renderControlsPaneOnly();
    try {
      await api(
        `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/reorder`,
        {
          method: "PUT",
          body: JSON.stringify({
            item_ids: state.activeItems.map((i) => i.id),
          }),
        }
      );
      toast("Order saved");
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function runDriveSync(folderUrl = "") {
    if (!state.activeGallery) return;
    toast("Syncing with Google Drive…");
    try {
      const res = await api(
        `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/drive-sync`,
        { method: "POST", body: JSON.stringify({ folder_url: folderUrl }) }
      );
      const fresh = await api(
        `/api/galleries/${encodeURIComponent(state.activeGallery.id)}`
      );
      state.activeGallery = fresh.gallery;
      state.activeItems = fresh.items || [];
      renderControlsPaneOnly();
      document.getElementById("live-preview-frame")?.contentWindow?.location?.reload();
      toast(
        `Drive synced: +${res.sync.added} new, ${res.sync.total_drive_files} total!`
      );
    } catch (err) {
      toast(err.message, true);
    }
  }

  function uploadFilesMultipart(fileList) {
    if (!state.activeGallery) return;
    const formData = new FormData();
    for (const file of fileList) {
      formData.append("files", file, file.name);
    }

    state.uploadProgress = 5;
    renderControlsPaneOnly();

    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/galleries/${encodeURIComponent(state.activeGallery.id)}/items/upload`
    );
    if (state.csrfToken) {
      xhr.setRequestHeader("X-CSRF-Token", state.csrfToken);
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        state.uploadProgress = Math.max(
          8,
          Math.round((e.loaded / e.total) * 100)
        );
        const bar = document.querySelector(".progress-bar");
        if (bar) bar.style.width = `${state.uploadProgress}%`;
      }
    };

    xhr.onload = async () => {
      state.uploadProgress = 0;
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 400) {
          throw new Error(data.error || "Upload failed");
        }
        const fresh = await api(
          `/api/galleries/${encodeURIComponent(state.activeGallery.id)}`
        );
        state.activeGallery = fresh.gallery;
        state.activeItems = fresh.items || [];
        renderControlsPaneOnly();
        toast(`Uploaded ${data.items.length} file(s)!`);
      } catch (err) {
        renderControlsPaneOnly();
        toast(err.message, true);
      }
    };

    xhr.onerror = () => {
      state.uploadProgress = 0;
      renderControlsPaneOnly();
      toast("Network error during upload.", true);
    };

    xhr.send(formData);
  }

  init();
})();
