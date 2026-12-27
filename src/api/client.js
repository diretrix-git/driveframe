let csrfToken = "";

export function setCsrfToken(token) {
  csrfToken = token || "";
}

export function getCsrfToken() {
  return csrfToken;
}

export async function apiRequest(url, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
    ...(opts.headers || {}),
  };
  const res = await fetch(url, {
    credentials: "same-origin",
    ...opts,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function uploadMultipartWithProgress(galleryId, fileList, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    for (const file of fileList) {
      formData.append("files", file, file.name);
    }

    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/galleries/${encodeURIComponent(galleryId)}/items/upload`
    );
    if (csrfToken) {
      xhr.setRequestHeader("X-CSRF-Token", csrfToken);
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.max(8, Math.round((e.loaded / e.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 400) {
          reject(new Error(data.error || "Upload failed"));
          return;
        }
        resolve(data);
      } catch {
        reject(new Error("Invalid server response during upload."));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(formData);
  });
}
