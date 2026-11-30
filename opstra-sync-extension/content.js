(() => {
  if (window.__nbOpstraCapturePanel) return;
  window.__nbOpstraCapturePanel = true;

  const captures = [];
  let panel;
  let output;

  function ensurePanel() {
    if (panel || !document.documentElement) return;
    panel = document.createElement("section");
    panel.id = "nb-opstra-capture-panel";
    panel.style.cssText = "position:fixed;z-index:2147483647;right:14px;bottom:14px;width:min(430px,calc(100vw - 28px));max-height:55vh;background:#101820;color:#fff;border:1px solid #d4a84f;border-radius:10px;box-shadow:0 8px 30px #0008;font:13px/1.45 Arial,sans-serif;overflow:hidden";
    panel.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#1c2a35"><strong>NetiBharatam · Opstra Capture</strong><button id="nb-opstra-close" style="background:transparent;color:white;border:0;font-size:18px;cursor:pointer">×</button></div><div style="padding:10px 12px"><div id="nb-opstra-status">Waiting for strategy data…</div><pre id="nb-opstra-output" style="white-space:pre-wrap;word-break:break-word;max-height:30vh;overflow:auto;background:#071018;padding:8px;border-radius:6px;margin:8px 0">Open a saved strategy or make an adjustment, then save it. This tool only inspects data locally; it does not publish anything.</pre><div style="display:flex;gap:8px"><button id="nb-opstra-copy" style="padding:7px 10px;cursor:pointer">Copy captured data</button><button id="nb-opstra-clear" style="padding:7px 10px;cursor:pointer">Clear</button></div><small style="display:block;margin-top:8px;color:#c9d1d9">Local diagnostic only · nothing is sent to NetiBharatam yet.</small></div>';
    document.documentElement.appendChild(panel);
    output = panel.querySelector("#nb-opstra-output");
    panel.querySelector("#nb-opstra-close").onclick = () => panel.remove();
    panel.querySelector("#nb-opstra-clear").onclick = () => {
      captures.length = 0;
      render();
    };
    panel.querySelector("#nb-opstra-copy").onclick = async () => {
      const text = JSON.stringify(captures, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        panel.querySelector("#nb-opstra-status").textContent = "Copied " + captures.length + " capture(s).";
      } catch (_) {
        panel.querySelector("#nb-opstra-status").textContent = "Clipboard blocked. Select and copy the data manually.";
      }
    };
  }

  function render() {
    ensurePanel();
    if (!panel.isConnected) return;
    panel.querySelector("#nb-opstra-status").textContent = captures.length
      ? captures.length + " possible strategy response(s) captured locally."
      : "Waiting for strategy data…";
    output.textContent = captures.length ? JSON.stringify(captures.slice(-3), null, 2).slice(0, 18000) : "Open a saved strategy or make an adjustment, then save it. This tool only inspects data locally; it does not publish anything.";
  }

  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== "NB_OPSTRA_CAPTURE") return;
    const item = event.data;
    captures.push({
      url: item.url,
      capturedAt: item.capturedAt,
      payload: item.payload
    });
    if (captures.length > 12) captures.shift();
    render();
  });

  const start = () => ensurePanel();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();