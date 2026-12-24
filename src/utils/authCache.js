const AUTH_CACHE_KEY = "df_auth_cache_v1";

export function getCachedAuth() {
  try {
    const raw = sessionStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setCachedAuth(user, csrfToken = "", googleOAuth = null) {
  try {
    if (!user) {
      sessionStorage.removeItem(AUTH_CACHE_KEY);
      return;
    }
    const payload = {
      user,
      csrf_token: csrfToken || "",
      google_oauth: googleOAuth || undefined,
      ts: Date.now(),
    };
    sessionStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function clearCachedAuth() {
  try {
    sessionStorage.removeItem(AUTH_CACHE_KEY);
  } catch {
    // ignore
  }
}
