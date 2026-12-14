// Reader extras: they run only in the visitor's browser and keep their data in
// localStorage, so they make no Worker requests and no D1 reads.
(() => {
  const root = document.documentElement;
  const t = window.nbT || ((en, te, hi) => (root.lang === "te" && te) || (root.lang === "hi" && hi) || en);
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

  // ---- Dark mode ------------------------------------------------------------
  const THEME_KEY = "nb-theme";
  const tools = el("div", { className: "nb-reader-tools" });
  const themeButton = el("button", { type: "button", className: "nb-reader-tool" });
  tools.append(themeButton);
  const setTheme = dark => {
    if (dark) root.dataset.theme = "dark"; else delete root.dataset.theme;
    try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch { /* storage blocked */ }
    paintTools();
  };
  themeButton.addEventListener("click", () => setTheme(root.dataset.theme !== "dark"));

  // ---- Saved posts (bookmarks) ------------------------------------------------
  const SAVED_KEY = "nb-bookmarks", MAX_SAVED = 100;
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } };
  const saved = () => read(SAVED_KEY, []).filter(item => item && item.url && item.title);
  const isSaved = url => saved().some(item => item.url === url);
  const toggleSaved = item => {
    const list = saved(), index = list.findIndex(entry => entry.url === item.url);
    if (index >= 0) list.splice(index, 1); else list.unshift({ ...item, savedAt: Date.now() });
    write(SAVED_KEY, list.slice(0, MAX_SAVED));
    refresh();
  };
  const savedButton = el("button", { type: "button", className: "nb-reader-tool" });
  savedButton.setAttribute("aria-haspopup", "dialog");
  tools.append(savedButton);
  const panel = el("div", { className: "nb-saved-panel", role: "dialog", hidden: true });
  panel.setAttribute("aria-modal", "false");
  const renderPanel = () => {
    const list = saved();
    const heading = el("strong", { textContent: t("Saved posts", "సేవ్ చేసిన పోస్టులు", "सहेजी गई पोस्ट") });
    const close = el("button", { type: "button", className: "nb-saved-close", textContent: "×" });
    close.setAttribute("aria-label", t("Close", "మూసివేయండి", "बंद करें"));
    close.addEventListener("click", () => togglePanel(false));
    panel.replaceChildren(el("div", { className: "nb-saved-head" }, heading, close));
    panel.setAttribute("aria-label", heading.textContent);
    if (!list.length) {
      panel.append(el("p", { className: "nb-saved-empty", textContent: t("Nothing saved yet. Tap 🔖 Save under any post to keep it here.", "ఇంకా ఏదీ సేవ్ చేయలేదు. ఏ పోస్ట్ కిందైనా 🔖 సేవ్ నొక్కండి.", "अभी कुछ सहेजा नहीं गया। किसी भी पोस्ट के नीचे 🔖 सहेजें दबाएँ।") }));
      return;
    }
    const ul = el("ul");
    list.forEach(item => {
      const remove = el("button", { type: "button", textContent: "×" });
      remove.setAttribute("aria-label", t("Remove", "తొలగించండి", "हटाएँ") + ": " + item.title);
      remove.addEventListener("click", () => toggleSaved(item));
      ul.append(el("li", {}, el("a", { href: item.url, textContent: item.title }), remove));
    });
    panel.append(ul);
  };
  const togglePanel = open => {
    panel.hidden = !open;
    savedButton.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { renderPanel(); panel.querySelector("a,button")?.focus(); }
  };
  savedButton.addEventListener("click", () => togglePanel(panel.hidden));
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !panel.hidden) { togglePanel(false); savedButton.focus(); } });
  document.addEventListener("click", event => { if (!panel.hidden && !panel.contains(event.target) && !savedButton.contains(event.target)) togglePanel(false); });

  // ---- Buttons under each post ------------------------------------------------
  const actionBars = new Set();
  const paintBar = bar => {
    const { url, title } = bar.nbInfo();
    const on = isSaved(url);
    bar.saveButton.textContent = "🔖 " + (on ? t("Saved", "సేవ్ అయింది", "सहेजा गया") : t("Save", "సేవ్ చేయండి", "सहेजें"));
    bar.saveButton.setAttribute("aria-pressed", on ? "true" : "false");
    bar.whatsApp.textContent = "WhatsApp";
    bar.whatsApp.setAttribute("aria-label", t("Share on WhatsApp", "వాట్సాప్‌లో షేర్ చేయండి", "WhatsApp पर साझा करें"));
    bar.whatsApp.href = "https://wa.me/?text=" + encodeURIComponent(title + "\n" + url);
  };
  const addActions = (host, info) => {
    if (host.querySelector(":scope > .nb-reader-actions")) return;
    const saveButton = el("button", { type: "button", className: "nb-reader-chip" });
    const whatsApp = el("a", { className: "nb-reader-chip nb-reader-whatsapp", target: "_blank", rel: "noopener" });
    const bar = el("div", { className: "nb-reader-actions" }, saveButton, whatsApp);
    Object.assign(bar, { nbInfo: info, saveButton, whatsApp });
    saveButton.addEventListener("click", () => { const { url, title } = info(); toggleSaved({ url, title }); });
    host.append(bar);
    actionBars.add(bar);
    paintBar(bar);
  };
  const postInfo = article => () => ({
    url: location.origin + location.pathname + "#" + encodeURIComponent(article.id),
    title: (article.querySelector("h3,h4,h2")?.textContent || document.title).trim()
  });
  const enhancePosts = () => {
    document.querySelectorAll("#categoryPosts article[id], #niftyPosts article[id]").forEach(article => addActions(article, postInfo(article)));
    const articleTitle = document.getElementById("articleTitle"), articleBody = document.getElementById("articleBody");
    if (articleTitle && articleBody?.childElementCount) {
      addActions(articleBody.parentElement, () => ({ url: location.href.split("#")[0], title: articleTitle.textContent.trim() }));
    }
  };

  // ---- Install as an app ------------------------------------------------------
  const installButton = el("button", { type: "button", className: "nb-reader-tool", hidden: true });
  tools.append(installButton);
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); installPrompt = event; installButton.hidden = false; });
  window.addEventListener("appinstalled", () => { installPrompt = null; installButton.hidden = true; });
  installButton.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch { /* dismissed */ }
    installPrompt = null; installButton.hidden = true;
  });

  // ---- Labels, placement and start-up ------------------------------------------
  function paintTools() {
    const dark = root.dataset.theme === "dark";
    themeButton.textContent = dark ? "☀️" : "🌙";
    themeButton.title = dark ? t("Light mode", "లైట్ మోడ్", "लाइट मोड") : t("Dark mode", "డార్క్ మోడ్", "डार्क मोड");
    themeButton.setAttribute("aria-label", themeButton.title);
    themeButton.setAttribute("aria-pressed", dark ? "true" : "false");
    const count = saved().length;
    savedButton.textContent = "🔖" + (count ? " " + count : "");
    savedButton.title = t("Saved posts", "సేవ్ చేసిన పోస్టులు", "सहेजी गई पोस्ट");
    savedButton.setAttribute("aria-label", savedButton.title + (count ? " (" + count + ")" : ""));
    installButton.textContent = "📲 " + t("Install app", "యాప్ ఇన్‌స్టాల్", "ऐप इंस्टॉल करें");
  }
  function refresh() {
    paintTools();
    actionBars.forEach(bar => (bar.isConnected ? paintBar(bar) : actionBars.delete(bar)));
    if (!panel.hidden) renderPanel();
  }

  // Desktop: small floating buttons, so the header layout is untouched.
  // Phones: a row inside the header, so nothing covers the page content.
  const phone = window.matchMedia("(max-width:760px)");
  const place = () => {
    const host = phone.matches ? document.querySelector(".site-header .header-actions") : null;
    if (host) host.append(tools); else document.body.append(tools);
    tools.classList.toggle("nb-inline", !!host);
    panel.classList.toggle("nb-inline", !!host);
  };
  const start = () => {
    document.body.append(panel);
    place();
    phone.addEventListener?.("change", place);
    paintTools();
    enhancePosts();
    let queued = false;
    new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; enhancePosts(); }); })
      .observe(document.body, { childList: true, subtree: true });
    new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ["lang"] });
    window.addEventListener("storage", event => { if (event.key === SAVED_KEY) refresh(); });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  // Offline support. The service worker never touches API calls (see sw.js),
  // so Worker requests and D1 reads stay exactly the same.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
})();
