import { useState } from "react";
import { apiRequest } from "../api/client";
import BrandWordmark from "./BrandWordmark";

export default function AuthScreen({
  initialMode = "login",
  resetToken = "",
  pendingDrive = "",
  googleOAuth = { configured: false },
  onAuthenticated,
  onToast,
}) {
  const [mode, setMode] = useState(resetToken ? "reset" : initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [forgotResetUrl, setForgotResetUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const redirectParam = pendingDrive
    ? `?redirect=${encodeURIComponent(`/editor?drive=${pendingDrive}`)}`
    : "";

  async function handlePwFlow(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "reset") {
        const data = await apiRequest("/api/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({ token: resetToken, password }),
        });
        window.history.replaceState({}, "", "/editor");
        onAuthenticated(data.user, data.csrf_token || "");
        onToast("Password updated!");
      } else {
        const data = await apiRequest("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: email.trim() }),
        });
        setForgotResetUrl(data.local_reset_url || "");
        onToast(data.message);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const isLogin = mode === "login";
      const payload = isLogin
        ? { email: email.trim(), password }
        : { name: name.trim(), email: email.trim(), password };
      const data = await apiRequest(
        isLogin ? "/api/auth/login" : "/api/auth/register",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      onAuthenticated(data.user, data.csrf_token || "");
      onToast(isLogin ? "Signed in!" : "Account created!");
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (mode === "forgot" || mode === "reset") {
    const isReset = mode === "reset";
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-brand">
            <a href="/" className="logo-link">
              <BrandWordmark size={24} />
            </a>
          </div>
          <h1>{isReset ? "Choose a new password" : "Reset your password"}</h1>
          <p className="auth-sub">
            {isReset
              ? "Enter a new password for your studio account."
              : "We'll send a password reset link to your email."}
          </p>
          <form onSubmit={handlePwFlow}>
            {isReset ? (
              <div className="field">
                <label htmlFor="new-pw">New Password</label>
                <input
                  className="input"
                  id="new-pw"
                  type="password"
                  placeholder="Min 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus
                />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="forgot-email">Email</label>
                <input
                  className="input"
                  id="forgot-email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>
            )}
            {error && <div className="error-msg">{error}</div>}
            {forgotResetUrl && (
              <div className="info-box">
                <strong>Local Outbox Preview Link:</strong>
                <br />
                <a
                  href={forgotResetUrl}
                  style={{ color: "#2563eb", textDecoration: "underline" }}
                >
                  Click here to reset password now →
                </a>
              </div>
            )}
            <button
              className="btn btn-primary"
              style={{ width: "100%" }}
              type="submit"
              disabled={submitting}
            >
              {isReset ? "Update Password →" : "Send Reset Link →"}
            </button>
          </form>
          <div style={{ marginTop: 14, textAlign: "center" }}>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setMode("login");
                setForgotResetUrl("");
                setError("");
                window.history.replaceState({}, "", "/editor");
              }}
            >
              ← Back to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isLogin = mode === "login";

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <a href="/" className="logo-link">
            <BrandWordmark size={24} />
          </a>
        </div>
        <h1>{isLogin ? "Welcome back" : "Create your studio"}</h1>
        <p className="auth-sub">
          {isLogin
            ? "Sign in to manage & sync your photo galleries."
            : "Turn Google Drive folders into client galleries — 100% free."}
        </p>

        <a className="btn-google" href={`/api/auth/google${redirectParam}`}>
          <svg width="18" height="18" viewBox="0 0 48 48">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          <span>Continue with Google</span>
        </a>
        {!googleOAuth.configured && (
          <div className="hint" style={{ textAlign: "center", marginTop: 6, fontSize: 11, color: "var(--muted)" }}>
            Tip: Sign in below to add your Google OAuth Client ID in Integrations.
          </div>
        )}

        <div className="or-divider">or continue with email</div>

        <div className="tab-switch">
          <button
            type="button"
            className={isLogin ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={!isLogin ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleAuthSubmit}>
          {!isLogin && (
            <div className="field">
              <label htmlFor="auth-name">Studio / Full Name</label>
              <input
                className="input"
                id="auth-name"
                type="text"
                placeholder="e.g. Maya Studio"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="auth-email">Email</label>
            <input
              className="input"
              id="auth-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="auth-password">Password</label>
              {isLogin && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setMode("forgot");
                    setError("");
                  }}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <input
              className="input"
              id="auth-password"
              type="password"
              placeholder={isLogin ? "Enter password" : "Min 6 characters"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error && <div className="error-msg">{error}</div>}
          <button
            className="btn btn-primary"
            style={{ width: "100%" }}
            type="submit"
            disabled={submitting}
          >
            {isLogin ? "Sign In →" : "Create Account →"}
          </button>
        </form>

        {typeof window !== "undefined" &&
          (window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1") && (
            <div className="demo-hint">
              <span>
                Demo: <strong>demo@driveframe.local</strong> / <strong>demo1234</strong>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setMode("login");
                  setEmail("demo@driveframe.local");
                  setPassword("demo1234");
                }}
              >
                Use Demo
              </button>
            </div>
          )}
        <div
          style={{
            marginTop: 14,
            textAlign: "center",
            fontSize: 12,
            color: "var(--muted)",
          }}
        >
          <a href="/privacy" style={{ color: "inherit" }}>
            Privacy Policy
          </a>{" "}
          ·{" "}
          <a href="/terms" style={{ color: "inherit" }}>
            Terms of Service
          </a>
        </div>
      </div>
    </div>
  );
}
