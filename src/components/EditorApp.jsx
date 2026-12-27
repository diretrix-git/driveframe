import { useEffect, useRef, useState } from "react";
import { apiRequest, getCsrfToken, setCsrfToken } from "../api/client";
import { clearCachedAuth, getCachedAuth, setCachedAuth } from "../utils/authCache";
import AuthScreen from "./AuthScreen";
import BrandWordmark from "./BrandWordmark";
import { navigate } from "../utils/nav";
import Dashboard from "./Dashboard";
import EditorWorkspace from "./EditorWorkspace";
import AccountIntegrations from "./AccountIntegrations";
import DriveBrowserModal from "./DriveBrowserModal";

export default function EditorApp() {
  const urlParams = new URLSearchParams(window.location.search);
  const pathDriveId = window.location.pathname
    .replace(/^\/editor\/?/, "")
    .replace(/\/+$/, "");

  const cachedAuth = getCachedAuth();
  if (cachedAuth?.csrf_token) setCsrfToken(cachedAuth.csrf_token);

  const [loading, setLoading] = useState(!cachedAuth?.user);
  const [user, setUser] = useState(cachedAuth?.user || null);
  const [googleOAuth, setGoogleOAuth] = useState(
    cachedAuth?.google_oauth || { configured: false }
  );
  const [view, setView] = useState(
    urlParams.get("gallery") ? "editor" : "dashboard"
  ); // 'dashboard' | 'editor' | 'account'
  const [galleries, setGalleries] = useState([]);
  const [galleriesLoading, setGalleriesLoading] = useState(Boolean(cachedAuth?.user));
  const [activeGalleryId, setActiveGalleryId] = useState(
    urlParams.get("gallery") || ""
  );
  const [pendingDrive, setPendingDrive] = useState(
    urlParams.get("drive") || pathDriveId || ""
  );
  const [resetToken, setResetToken] = useState(urlParams.get("reset_token") || "");
  const initialAuthMode =
    urlParams.get("mode") === "register" ? "register" : "login";

  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const driveCallbackRef = useRef(null);

  const [toast, setToast] = useState({ msg: "", isError: false });
  const toastTimer = useRef(null);

  function showToast(msg, isError = false) {
    setToast({ msg, isError });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(
      () => setToast({ msg: "", isError: false }),
      3000
    );
  }

  async function refreshGalleries() {
    setGalleriesLoading(true);
    try {
      const data = await apiRequest("/api/galleries");
      setGalleries(data.galleries || []);
    } finally {
      setGalleriesLoading(false);
    }
  }

  useEffect(() => {
    async function init() {
      try {
        const mePromise = apiRequest("/api/auth/me");
        const galPromise = cachedAuth?.user ? refreshGalleries() : null;
        const data = await mePromise;
        setUser(data.user);
        setCsrfToken(data.csrf_token || "");
        setGoogleOAuth(data.google_oauth || { configured: false });
        setCachedAuth(
          data.user || null,
          data.csrf_token || "",
          data.google_oauth || null
        );
        setLoading(false);

        if (urlParams.get("oauth_error")) {
          showToast(urlParams.get("oauth_error"), true);
          window.history.replaceState({}, "", window.location.pathname);
        } else if (urlParams.get("google_connected") === "1") {
          showToast("Google Drive connected!");
          window.history.replaceState({}, "", window.location.pathname);
        }

        if (data.user) {
          const qGal = urlParams.get("gallery");
          if (qGal) {
            setActiveGalleryId(qGal);
            setView("editor");
          }
          if (galPromise) {
            await galPromise;
          } else {
            refreshGalleries();
          }
        }
      } catch (err) {
        showToast(err.message, true);
        setLoading(false);
      }
    }
    init();
  }, []);

  function openDriveBrowser(callback) {
    driveCallbackRef.current = callback;
    setDriveModalOpen(true);
  }

  async function handleLogout() {
    clearCachedAuth();
    setUser(null);
    setCsrfToken("");
    setGalleries([]);
    setActiveGalleryId("");
    setView("dashboard");
    await apiRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
  }

  if (loading) {
    return (
      <div className="editor-root">
        <div className="center-loading">
          <div className="spinner" />
          <p>Loading Studio Editor…</p>
        </div>
      </div>
    );
  }

  if (!user || resetToken) {
    return (
      <div className="editor-root">
        <AuthScreen
          initialMode={initialAuthMode}
          resetToken={resetToken}
          pendingDrive={pendingDrive}
          googleOAuth={googleOAuth}
          onAuthenticated={async (nextUser, token) => {
            setResetToken("");
            setUser(nextUser);
            setCsrfToken(token);
            setCachedAuth(nextUser, token || "", googleOAuth);
            await refreshGalleries();
            setView("dashboard");
          }}
          onToast={showToast}
        />
        {toast.msg && (
          <div className={`toast ${toast.isError ? "error" : ""}`}>
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="editor-root">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="top-left">
            <a
              href="/"
              className="logo-link"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            >
              <BrandWordmark size={20} />
            </a>
            <button
              type="button"
              className={`btn btn-sm ${view === "dashboard" ? "btn-primary" : ""}`}
              onClick={async () => {
                setView("dashboard");
                await refreshGalleries();
              }}
            >
              My Galleries
            </button>
            <a
              href="/gallery/colorful-interior-by-polina-kuzovkova"
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              Demo Gallery ↗
            </a>
            <button
              type="button"
              className={`btn btn-sm ${view === "account" ? "btn-primary" : ""}`}
              onClick={() => setView("account")}
            >
              Account &amp; Integrations
            </button>
          </div>
          <div className="top-right">
            {user.google_drive_connected ? (
              <span className="badge badge-green">Google Drive Connected</span>
            ) : (
              <a href="/api/auth/google" className="btn btn-sm">
                Connect Google Drive
              </a>
            )}
            <span style={{ fontSize: 13, fontWeight: 700 }}>{user.name}</span>
            <button type="button" className="btn btn-sm" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {view === "editor" && activeGalleryId ? (
        <EditorWorkspace
          galleryId={activeGalleryId}
          onBack={async () => {
            window.history.replaceState({}, "", "/editor");
            setView("dashboard");
            await refreshGalleries();
          }}
          onOpenDriveBrowser={openDriveBrowser}
          onRefreshGalleries={refreshGalleries}
          onToast={showToast}
        />
      ) : view === "account" ? (
        <main className="container">
          <AccountIntegrations
            user={user}
            onUserChange={(nextUser) => {
              setUser(nextUser);
              setCachedAuth(nextUser, getCsrfToken(), googleOAuth);
            }}
            onToast={showToast}
          />
        </main>
      ) : (
        <main className="container">
          <Dashboard
            galleries={galleries}
            galleriesLoading={galleriesLoading}
            pendingDrive={pendingDrive}
            onClearPendingDrive={() => setPendingDrive("")}
            onOpenDriveBrowser={openDriveBrowser}
            onGalleryCreated={(id) => {
              window.history.replaceState({}, "", `/editor?gallery=${encodeURIComponent(id)}`);
              setActiveGalleryId(id);
              setView("editor");
            }}
            onOpenGallery={(id) => {
              window.history.replaceState({}, "", `/editor?gallery=${encodeURIComponent(id)}`);
              setActiveGalleryId(id);
              setView("editor");
            }}
            onRefreshGalleries={refreshGalleries}
            onToast={showToast}
          />
        </main>
      )}

      <DriveBrowserModal
        isOpen={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        onSelectFolder={(folderUrl, folderName) => {
          if (typeof driveCallbackRef.current === "function") {
            driveCallbackRef.current(folderUrl, folderName);
          }
        }}
      />

      {toast.msg && (
        <div className={`toast ${toast.isError ? "error" : ""}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
