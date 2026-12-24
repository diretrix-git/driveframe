export function navigate(to) {
  if (!to) return;
  if (/^https?:\/\//i.test(to)) {
    window.location.href = to;
    return;
  }
  const [pathPart, hashPart] = to.split("#");
  const targetPath = pathPart || window.location.pathname;
  const fullUrl = hashPart ? `${targetPath}#${hashPart}` : targetPath;
  if (window.location.pathname + window.location.search + window.location.hash !== fullUrl) {
    window.history.pushState({}, "", fullUrl);
  }
  window.dispatchEvent(new CustomEvent("df:navigate", { detail: { hash: hashPart || "" } }));
  if (hashPart) {
    setTimeout(() => {
      const el = document.getElementById(hashPart);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }, 60);
  } else {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}
