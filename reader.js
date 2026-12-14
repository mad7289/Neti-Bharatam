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

  // ---- Buttons under each post ------------------------------------------------
  const actionBars = new Set();
  const paintBar = bar => {
    const { url, title } = bar.nbInfo();
    bar.whatsApp.textContent = "WhatsApp";
    bar.whatsApp.setAttribute("aria-label", t("Share on WhatsApp", "వాట్సాప్‌లో షేర్ చేయండి", "WhatsApp पर साझा करें"));
    bar.whatsApp.href = "https://wa.me/?text=" + encodeURIComponent(title + "\n" + url);
  };
  const addActions = (host, info) => {
    if (host.querySelector(":scope > .nb-reader-actions")) return;
    const whatsApp = el("a", { className: "nb-reader-chip nb-reader-whatsapp", target: "_blank", rel: "noopener" });
    const bar = el("div", { className: "nb-reader-actions" }, whatsApp);
    Object.assign(bar, { nbInfo: info, whatsApp });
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

  // ---- Labels, placement and start-up ------------------------------------------
  function paintTools() {
    const dark = root.dataset.theme === "dark";
    themeButton.textContent = dark ? "☀️" : "🌙";
    themeButton.title = dark ? t("Light mode", "లైట్ మోడ్", "लाइट मोड") : t("Dark mode", "డార్క్ మోడ్", "डार्क मोड");
    themeButton.setAttribute("aria-label", themeButton.title);
    themeButton.setAttribute("aria-pressed", dark ? "true" : "false");
  }
  function refresh() {
    paintTools();
    actionBars.forEach(bar => (bar.isConnected ? paintBar(bar) : actionBars.delete(bar)));
  }

  // Desktop: small floating buttons, so the header layout is untouched.
  // Phones: a row inside the header, so nothing covers the page content.
  const phone = window.matchMedia("(max-width:760px)");
  const place = () => {
    const host = phone.matches ? document.querySelector(".site-header .header-actions") : null;
    if (host) host.append(tools); else document.body.append(tools);
    tools.classList.toggle("nb-inline", !!host);
  };
  const start = () => {
    place();
    phone.addEventListener?.("change", place);
    paintTools();
    enhancePosts();
    let queued = false;
    new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; enhancePosts(); }); })
      .observe(document.body, { childList: true, subtree: true });
    new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ["lang"] });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
