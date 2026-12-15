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
    new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ["lang"] });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
