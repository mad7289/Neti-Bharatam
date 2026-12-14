// Single place for site-wide settings. Loaded first (not deferred) on every page.
// To move the API to a custom domain, change only this line.
window.NB_API = "https://netibharatam-api.vmadhu430.workers.dev";

// One shared translation helper for short UI labels:
//   nbT("English", "తెలుగు", "हिंदी")
// returns the text for the page's current language and falls back to English
// when a translation is not given. nbLocale() is the matching date locale.
window.nbT = (en, te, hi) => {
  const lang = document.documentElement.lang;
  return lang === "te" && te != null ? te : lang === "hi" && hi != null ? hi : en;
};
window.nbLocale = () => window.nbT("en-IN", "te-IN", "hi-IN");

// Avoid an English-then-Telugu/Hindi flash on refresh: hide the page for a
// moment until page.js applies the saved language (with a safety timeout).
(() => {
  try {
    const saved = localStorage.getItem("netibharatam-language");
    if (saved === "te" || saved === "hi") {
      const root = document.documentElement;
      root.lang = saved;
      root.classList.add("nb-lang-pending");
      setTimeout(() => root.classList.remove("nb-lang-pending"), 1500);
    }
  } catch (error) { /* Storage can be unavailable; English is shown then. */ }
})();

// Trending ticker speed: the scroll time is based on the headline strip's real
// width, so it moves at the same comfortable reading speed on every page,
// whether it holds 12 headlines or 120. Mouse hover slows it to a third of
// that speed (smoothly, without jumping); tap or keyboard focus pauses it.
window.NBTickerFit = (track) => {
  requestAnimationFrame(() => {
    const loopWidth = track.scrollWidth / 2; // the strip holds two copies
    const pixelsPerSecond = window.matchMedia("(max-width:700px)").matches ? 28 : 35;
    track.style.setProperty("--nb-ticker-duration", Math.max(30, Math.round(loopWidth / pixelsPerSecond)) + "s");
  });
};
// Touch screens: the first tap on the moving strip pauses it (instead of opening
// a headline); the next tap opens the headline. Tapping elsewhere resumes it.
let nbTickerSwallowClick = false;
document.addEventListener("pointerdown", (event) => {
  const ticker = event.target.closest && event.target.closest(".trending-text");
  document.querySelectorAll(".trending-text.is-paused").forEach((el) => { if (el !== ticker) el.classList.remove("is-paused"); });
  if (ticker && event.pointerType !== "mouse" && !ticker.classList.contains("is-paused")) {
    ticker.classList.add("is-paused");
    nbTickerSwallowClick = true;
  }
});
document.addEventListener("click", (event) => {
  if (nbTickerSwallowClick) { nbTickerSwallowClick = false; if (event.target.closest(".trending-text")) event.preventDefault(); }
}, true);

// Mouse hover: ease the ticker down to 1/3 speed, and back up on leave.
// playbackRate keeps the current position, so the strip never jumps.
const nbTickerRamp = new WeakMap();
function nbTickerSetSpeed(host, target) {
  const animation = host.querySelector(".trending-track")?.getAnimations?.()[0];
  if (!animation) return;
  cancelAnimationFrame(nbTickerRamp.get(host));
  const from = animation.playbackRate, start = performance.now(), ms = 450;
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    animation.playbackRate = from + (target - from) * (1 - Math.pow(1 - t, 3));
    if (t < 1) nbTickerRamp.set(host, requestAnimationFrame(step));
  };
  nbTickerRamp.set(host, requestAnimationFrame(step));
}
document.addEventListener("pointerover", (event) => {
  const host = event.pointerType === "mouse" && event.target.closest && event.target.closest(".trending-text");
  if (host && !host.contains(event.relatedTarget)) nbTickerSetSpeed(host, 1 / 3);
});
document.addEventListener("pointerout", (event) => {
  const host = event.pointerType === "mouse" && event.target.closest && event.target.closest(".trending-text");
  if (host && !host.contains(event.relatedTarget)) nbTickerSetSpeed(host, 1);
});
