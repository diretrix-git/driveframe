import { Component, useEffect, useState } from "react";
import EditorApp from "./components/EditorApp";
import GalleryViewer from "./components/GalleryViewer";
import LegalPage from "./components/LegalPage";
import PublicHome from "./components/PublicHome";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            fontFamily: "system-ui, sans-serif",
            textAlign: "center",
          }}
        >
          <div style={{ maxWidth: 420 }}>
            <h1 style={{ fontSize: 22, marginBottom: 8 }}>
              Something went wrong
            </h1>
            <p style={{ color: "#64748b", marginBottom: 20 }}>
              An unexpected error occurred while rendering this page. Reloading
              usually fixes it.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                border: "none",
                background: "#0f172a",
                color: "#fff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function OfflineBanner() {
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 9999,
        background: "#b91c1c",
        color: "#fff",
        padding: "8px 16px",
        borderRadius: 999,
        fontSize: 13,
        fontWeight: 600,
        boxShadow: "0 8px 24px rgba(0,0,0,0.2)",
      }}
    >
      You are offline — changes cannot be saved until your connection returns.
    </div>
  );
}

export default function App() {
  const [pathname, setPathname] = useState(window.location.pathname);

  useEffect(() => {
    const onNav = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onNav);
    window.addEventListener("df:navigate", onNav);
    return () => {
      window.removeEventListener("popstate", onNav);
      window.removeEventListener("df:navigate", onNav);
    };
  }, []);

  let content;
  if (pathname === "/privacy") {
    content = <LegalPage type="privacy" />;
  } else if (pathname === "/terms") {
    content = <LegalPage type="terms" />;
  } else if (pathname === "/pricing") {
    content = <LegalPage type="pricing" />;
  } else if (pathname === "/domains") {
    content = <LegalPage type="domains" />;
  } else if (pathname === "/support") {
    content = <LegalPage type="support" />;
  } else if (pathname === "/gallery" || pathname.startsWith("/gallery/")) {
    content = (
      <GalleryViewer
        slug={decodeURIComponent(
          pathname.replace(/^\/gallery\/?/, "").replace(/\/+$/, "")
        )}
      />
    );
  } else if (pathname === "/editor" || pathname.startsWith("/editor/")) {
    content = <EditorApp />;
  } else {
    content = <PublicHome />;
  }

  return (
    <ErrorBoundary>
      <OfflineBanner />
      {content}
    </ErrorBoundary>
  );
}
