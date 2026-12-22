(() => {
  const app = document.getElementById("app");
  const lightbox = document.getElementById("lightbox");
  const lbStage = document.getElementById("lb-stage");
  const lbTitle = document.getElementById("lb-title");
  const lbCaption = document.getElementById("lb-caption");
  const lbLike = document.getElementById("lb-like");
  const lbLikeCount = document.getElementById("lb-like-count");
  const lbDownload = document.getElementById("lb-download");
  const selModal = document.getElementById("selection-modal");
  const toastEl = document.getElementById("gal-toast");

  const params = new URLSearchParams(window.location.search);
  const isPreviewMode = params.get("preview") === "1";

  const slug = decodeURIComponent(
    window.location.pathname.replace(/^\/gallery\/?/, "").replace(/\/+$/, "")
  );

  let gallery = null;
  let items = [];
  let filterMode = "all"; // 'all' | 'favorites'
  let currentIndex = -1;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
  }

  function toEmbedUrl(url) {
    const yt = String(url || "").match(
      /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/
    );
    if (yt) return `https://www.youtube.com/embed/${yt[1]}?autoplay=1`;
    const vimeo = String(url || "").match(/vimeo\.com\/(\d+)/);
    if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1`;
    return "";
  }

  function getVisibleItems() {
    if (filterMode === "favorites") {
      return items.filter((it) => it.liked);
    }
    return items;
  }

  function getFavoritedItems() {
    return items.filter((it) => it.liked);
  }

  async function loadGallery() {
    if (!slug) {
      app.innerHTML = `<div class="state-screen"><div class="state-card"><h1>No Gallery Selected</h1><p>Explore example client galleries or create your own in the editor.</p><a class="btn btn-primary" href="/editor">Open Studio Editor</a></div></div>`;
      return;
    }

    const qs = isPreviewMode || params.get("noview") === "1" ? "?noview=1" : "";
    const res = await fetch(
      `/api/public/galleries/${encodeURIComponent(slug)}${qs}`
    );
    const data = await res.json();

    if (res.status === 410 && data.expired) {
      document.title = `${data.title || "Gallery"} (Expired)`;
      app.innerHTML = `
        <div class="state-screen">
          <div class="state-card">
            <h1>Gallery Expired</h1>
            <p><strong>${esc(data.title)}</strong> expired on ${esc(
              new Date(data.expires_at).toLocaleDateString()
            )}. Contact ${esc(data.brand_name || "the photographer")} if you still need access.</p>
            <a class="btn" href="/examples">Browse Examples</a>
          </div>
        </div>`;
      return;
    }

    if (res.status === 403 && data.locked) {
      if (data.theme === "dark") document.body.classList.add("theme-dark");
      document.title = `${data.title || "Protected Gallery"}`;
      app.innerHTML = `
        <div class="state-screen">
          <form class="state-card" id="unlock-form">
            ${
              data.hide_branding
                ? ""
                : `<div style="margin-bottom:16px;"><img src="/logo_text.svg" alt="PicSpot" style="height:26px;" /></div>`
            }
            <h1>${esc(data.title)}</h1>
            <p>This gallery is password protected. Enter the password provided by ${esc(
              data.brand_name || "your photographer"
            )}.</p>
            <input class="input" id="unlock-pw" type="password" placeholder="Enter gallery password" required autofocus />
            <div class="error-msg" id="unlock-err"></div>
            <button class="btn btn-primary" style="width:100%;" type="submit">Unlock Gallery →</button>
          </form>
        </div>`;
      document
        .getElementById("unlock-form")
        .addEventListener("submit", async (e) => {
          e.preventDefault();
          const pw = document.getElementById("unlock-pw").value;
          const errEl = document.getElementById("unlock-err");
          errEl.textContent = "";
          const r = await fetch(
            `/api/public/galleries/${encodeURIComponent(slug)}/unlock`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ password: pw }),
            }
          );
          const d = await r.json();
          if (!r.ok) {
            errEl.textContent = d.error || "Incorrect password.";
            return;
          }
          loadGallery();
        });
      return;
    }

    if (!res.ok) {
      app.innerHTML = `<div class="state-screen"><div class="state-card"><h1>Gallery Not Found</h1><p>${esc(
        data.error || "We couldn't find this gallery."
      )}</p><a class="btn btn-primary" href="/editor">Open Studio Editor</a></div></div>`;
      return;
    }

    gallery = data.gallery;
    items = data.items || [];
    document.title = `${gallery.title}${
      gallery.brand_name ? " — " + gallery.brand_name : ""
    }`;
    document.body.className =
      gallery.theme === "dark" ? "theme-dark" : "theme-light";
    render();
  }

  function buildResponsiveMedia(item) {
    const isVideo = item.type === "video";
    const base = item.cdn_url || item.url;
    if (isVideo) {
      const embed = toEmbedUrl(item.url);
      if (embed) {
        return `<div style="aspect-ratio:16/9;background:#0f172a;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:14px;">▶ Play HD Video</div>`;
      }
      return `<video src="${esc(base)}" preload="metadata" muted playsinline></video>`;
    }

    if (base.startsWith("/cdn/media/")) {
      const wAttr = item.width ? `width="${item.width}"` : "";
      const hAttr = item.height ? `height="${item.height}"` : "";
      return `<img
        src="${esc(base)}?w=640"
        srcset="${esc(base)}?w=360 360w, ${esc(base)}?w=640 640w, ${esc(base)}?w=960 960w, ${esc(base)}?w=1400 1400w"
        sizes="(max-width: 580px) 100vw, (max-width: 960px) 50vw, 33vw"
        ${wAttr} ${hAttr}
        alt="${esc(item.title || item.filename)}"
        loading="lazy"
        decoding="async"
      />`;
    }

    return `<img src="${esc(base)}" alt="${esc(item.title || item.filename)}" loading="lazy" decoding="async" />`;
  }

  function render() {
    if (!gallery) return;
    document.body.className =
      gallery.theme === "dark" ? "theme-dark" : "theme-light";

    const visibleItems = getVisibleItems();
    const favItems = getFavoritedItems();

    const brandHtml = gallery.brand_name
      ? `<a class="creator-link" href="${esc(gallery.brand_url || "#")}">${esc(
          gallery.brand_name
        )}</a>`
      : "";

    const logoHtml = gallery.hide_branding
      ? brandHtml
      : `<a class="brand-logo" href="/"><img src="/logo_bg.svg" alt="PicSpot" /><span>PicSpot</span></a>${
          brandHtml ? `<span class="brand-divider"></span>${brandHtml}` : ""
        }`;

    const canBulkZip =
      gallery.allow_downloads &&
      gallery.allow_bulk_download !== false &&
      items.length > 0;

    const itemsHtml = visibleItems
      .map((item) => {
        const masterIdx = items.findIndex((i) => i.id === item.id);
        const isVideo = item.type === "video";
        return `
          <article class="media-card ${item.liked ? "has-like" : ""}" data-idx="${masterIdx}">
            <div class="media-thumb">
              ${isVideo ? `<span class="video-badge">HD VIDEO</span>` : ""}
              ${buildResponsiveMedia(item)}
              <div class="media-overlay">
                <span class="overlay-title">${esc(item.title || item.filename)}</span>
                <div class="overlay-actions">
                  ${
                    gallery.allow_likes
                      ? `<button class="icon-btn ${item.liked ? "liked" : ""}" data-like="${esc(item.id)}" type="button" aria-label="Favorite"><span>${item.liked ? "♥" : "♡"}</span><span class="cnt">${item.likes_count || 0}</span></button>`
                      : ""
                  }
                  ${
                    gallery.allow_downloads
                      ? `<a class="icon-btn" href="/api/public/galleries/${encodeURIComponent(slug)}/items/${encodeURIComponent(item.id)}/download" data-dl="${esc(item.id)}" title="Download Original">↓</a>`
                      : ""
                  }
                </div>
              </div>
            </div>
            ${
              gallery.show_filenames
                ? `<div class="media-caption-bar">${esc(item.filename)}</div>`
                : ""
            }
          </article>
        `;
      })
      .join("");

    const selectionBarHtml =
      gallery.allow_likes && favItems.length > 0
        ? `
      <div class="selection-bar" id="selection-bar">
        <span class="selection-bar-count">♥ ${favItems.length} selected</span>
        ${
          gallery.allow_client_selections !== false
            ? `<button type="button" class="btn btn-like" id="open-sel-modal-btn">Send to Photographer</button>`
            : ""
        }
        <button type="button" class="btn" id="copy-fav-names-btn">Copy Filenames</button>
        ${
          canBulkZip
            ? `<a class="btn" href="/api/public/galleries/${encodeURIComponent(slug)}/download-zip?ids=${encodeURIComponent(favItems.map((f) => f.id).join(","))}">↓ Favorites ZIP</a>`
            : ""
        }
      </div>`
        : "";

    app.innerHTML = `
      <header class="gal-header">
        <div class="gal-header-inner">
          <div class="brand-group">${logoHtml}</div>
          <div class="header-actions">
            ${
              canBulkZip
                ? `<a class="btn" id="bulk-zip-btn" href="/api/public/galleries/${encodeURIComponent(slug)}/download-zip">↓ Download All (ZIP)</a>`
                : ""
            }
            <button class="btn" id="copy-link-btn" type="button">Share</button>
            ${
              isPreviewMode
                ? ""
                : `<a class="btn btn-primary" href="/editor">Editor</a>`
            }
          </div>
        </div>
      </header>

      <section class="gal-hero">
        <div>
          <h1 class="gal-title">${esc(gallery.title)}</h1>
          ${
            gallery.description
              ? `<p class="gal-desc">${esc(gallery.description)}</p>`
              : ""
          }
        </div>
      </section>

      <div class="gal-toolbar">
        ${
          gallery.allow_likes
            ? `<div class="filter-pills">
                <button type="button" class="filter-pill ${filterMode === "all" ? "active" : ""}" data-filter="all">All Media (${items.length})</button>
                <button type="button" class="filter-pill ${filterMode === "favorites" ? "active" : ""}" data-filter="favorites">♥ My Favorites (${favItems.length})</button>
               </div>`
            : `<div></div>`
        }
        <div class="gal-stats">
          <span>${items.length} ${items.length === 1 ? "item" : "items"}</span>
          <span>·</span>
          <span>${gallery.views_count} views</span>
          ${
            gallery.allow_likes
              ? `<span>·</span><span id="gal-total-likes">${gallery.likes_count} likes</span>`
              : ""
          }
        </div>
      </div>

      <main class="gal-container">
        ${
          visibleItems.length === 0
            ? `<div class="state-card" style="margin:36px auto;text-align:center;">
                 <h1>${filterMode === "favorites" ? "No Favorites Yet" : "Empty Gallery"}</h1>
                 <p>${
                   filterMode === "favorites"
                     ? "Tap the heart (♡) icon on any photo to add it to your favorites list."
                     : "No photos or videos have been added yet."
                 }</p>
                 ${
                   filterMode === "favorites"
                     ? `<button type="button" class="btn btn-primary" data-filter="all">Show All Photos</button>`
                     : `<a class="btn btn-primary" href="/editor">Add Media in Editor</a>`
                 }
               </div>`
            : `<div class="layout-${esc(gallery.layout)}" style="--cols:${
                Number(gallery.columns) || 3
              };">${itemsHtml}</div>`
        }
      </main>

      ${selectionBarHtml}

      ${
        gallery.hide_branding
          ? ""
          : `<footer class="gal-footer">Delivered with <strong>PicSpot</strong> · <a href="/">Create your own Google Drive gallery</a></footer>`
      }
    `;

    document.getElementById("copy-link-btn")?.addEventListener("click", async () => {
      const shareUrl = `${window.location.origin}/gallery/${encodeURIComponent(gallery.slug)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        showToast("Gallery link copied!");
      } catch {
        prompt("Copy gallery link:", shareUrl);
      }
    });

    app.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filterMode = btn.dataset.filter;
        render();
      });
    });

    app.querySelectorAll(".media-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-like]") || e.target.closest("[data-dl]")) {
          return;
        }
        openLightbox(Number(card.dataset.idx));
      });
    });

    app.querySelectorAll("[data-like]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleLike(btn.dataset.like);
      });
    });

    document
      .getElementById("open-sel-modal-btn")
      ?.addEventListener("click", openSelectionModal);

    document
      .getElementById("copy-fav-names-btn")
      ?.addEventListener("click", async () => {
        const names = getFavoritedItems()
          .map((i) => i.filename)
          .join(", ");
        try {
          await navigator.clipboard.writeText(names);
          showToast(`Copied ${getFavoritedItems().length} filename(s)!`);
        } catch {
          prompt("Selected filenames:", names);
        }
      });
  }

  async function toggleLike(itemId) {
    const res = await fetch(
      `/api/public/galleries/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/like`,
      { method: "POST" }
    );
    if (!res.ok) return;
    const data = await res.json();
    const item = items.find((i) => i.id === itemId);
    if (item) {
      item.liked = data.liked;
      item.likes_count = data.likes_count;
      gallery.likes_count = items.reduce(
        (s, i) => s + (Number(i.likes_count) || 0),
        0
      );
    }
    render();
    if (currentIndex >= 0 && items[currentIndex]?.id === itemId) {
      updateLightboxMeta(items[currentIndex]);
    }
  }

  function openSelectionModal() {
    const favs = getFavoritedItems();
    if (favs.length === 0) return;
    document.getElementById("sel-modal-sub").textContent =
      `You selected ${favs.length} item(s). Send your picks directly to ${gallery.brand_name || "your photographer"} or export a CSV list.`;
    document.getElementById("sel-err").textContent = "";
    selModal.classList.remove("hidden");
  }

  function closeSelectionModal() {
    selModal.classList.add("hidden");
  }

  document
    .getElementById("sel-modal-close")
    .addEventListener("click", closeSelectionModal);
  selModal.addEventListener("click", (e) => {
    if (e.target === selModal) closeSelectionModal();
  });

  document.getElementById("sel-export-csv").addEventListener("click", () => {
    const favs = getFavoritedItems();
    const rows = [
      ["Filename", "Title", "Type"],
      ...favs.map((f) => [f.filename, f.title || "", f.type]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${gallery.slug}-favorites.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document
    .getElementById("selection-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("sel-err");
      const submitBtn = document.getElementById("sel-submit-btn");
      errEl.textContent = "";
      submitBtn.disabled = true;
      try {
        const payload = {
          client_name: document.getElementById("sel-client-name").value.trim(),
          client_email: document.getElementById("sel-client-email").value.trim(),
          notes: document.getElementById("sel-client-notes").value.trim(),
          item_ids: getFavoritedItems().map((f) => f.id),
        };
        const res = await fetch(
          `/api/public/galleries/${encodeURIComponent(slug)}/selections`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to send selection.");
        closeSelectionModal();
        showToast(`Sent ${data.count} favorite(s) to photographer!`);
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        submitBtn.disabled = false;
      }
    });

  function updateLightboxMeta(item) {
    lbTitle.textContent = item.title || item.filename || "";
    lbCaption.textContent = item.caption || "";
    if (gallery.allow_likes) {
      lbLike.style.display = "inline-flex";
      lbLike.classList.toggle("liked", Boolean(item.liked));
      lbLike.querySelector(".heart").textContent = item.liked ? "♥" : "♡";
      lbLikeCount.textContent = String(item.likes_count || 0);
    } else {
      lbLike.style.display = "none";
    }
    if (gallery.allow_downloads) {
      lbDownload.style.display = "inline-flex";
      lbDownload.href = `/api/public/galleries/${encodeURIComponent(slug)}/items/${encodeURIComponent(item.id)}/download`;
    } else {
      lbDownload.style.display = "none";
    }
  }

  function openLightbox(idx) {
    if (idx < 0 || idx >= items.length) return;
    currentIndex = idx;
    const item = items[idx];
    const base = item.cdn_url || item.url;
    if (item.type === "video") {
      const embed = toEmbedUrl(item.url);
      lbStage.innerHTML = embed
        ? `<iframe src="${esc(embed)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`
        : `<video src="${esc(base)}" controls autoplay playsinline></video>`;
    } else {
      const hiRes = base.startsWith("/cdn/media/") ? `${base}?w=2048` : base;
      lbStage.innerHTML = `<img src="${esc(hiRes)}" alt="${esc(
        item.title || item.filename
      )}" />`;
    }
    updateLightboxMeta(item);
    lightbox.classList.remove("hidden");
  }

  function closeLightbox() {
    lightbox.classList.add("hidden");
    lbStage.innerHTML = "";
    currentIndex = -1;
  }

  document.getElementById("lb-close").addEventListener("click", closeLightbox);
  document.getElementById("lb-prev").addEventListener("click", () => {
    openLightbox((currentIndex - 1 + items.length) % items.length);
  });
  document.getElementById("lb-next").addEventListener("click", () => {
    openLightbox((currentIndex + 1) % items.length);
  });
  lbLike.addEventListener("click", () => {
    if (currentIndex >= 0 && items[currentIndex]) {
      toggleLike(items[currentIndex].id);
    }
  });
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  // Touch swipe navigation inside Lightbox
  let touchStartX = 0;
  lightbox.addEventListener(
    "touchstart",
    (e) => {
      if (e.changedTouches?.[0]) touchStartX = e.changedTouches[0].clientX;
    },
    { passive: true }
  );
  lightbox.addEventListener(
    "touchend",
    (e) => {
      if (!e.changedTouches?.[0] || items.length < 2) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 48) {
        if (dx < 0) openLightbox((currentIndex + 1) % items.length);
        else openLightbox((currentIndex - 1 + items.length) % items.length);
      }
    },
    { passive: true }
  );

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!selModal.classList.contains("hidden")) closeSelectionModal();
      else if (!lightbox.classList.contains("hidden")) closeLightbox();
      return;
    }
    if (lightbox.classList.contains("hidden")) return;
    if (e.key === "ArrowLeft")
      openLightbox((currentIndex - 1 + items.length) % items.length);
    if (e.key === "ArrowRight")
      openLightbox((currentIndex + 1) % items.length);
  });

  // Live side-by-side preview listener from /editor
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.type !== "PICSPOT_LIVE_PREVIEW") return;
    if (msg.gallery && gallery) {
      gallery = { ...gallery, ...msg.gallery };
    }
    if (Array.isArray(msg.items)) {
      const likeMap = new Map(items.map((i) => [i.id, i.liked]));
      items = msg.items.map((i) => ({
        ...i,
        liked: Boolean(likeMap.get(i.id)),
      }));
    }
    render();
  });

  loadGallery();
})();
