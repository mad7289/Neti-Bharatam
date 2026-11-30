(() => {
  if (window.__nbOpstraCaptureBridge) return;
  window.__nbOpstraCaptureBridge = true;

  const watched = /(strategy|portfolio|position|trade|builder)/i;
  const sensitive = /(password|token|authorization|cookie|session|secret|client.?code|ucc|mobile|email|account.?number)/i;
  const useful = /(strategy|portfolio|leg|position|option|strike|expiry|symbol|underlying|instrument|side|action|buy|sell|quantity|qty|lot|premium|price|type|name|id)/i;

  function clean(value, depth = 0) {
    if (depth > 7 || value == null) return value;
    if (Array.isArray(value)) return value.slice(0, 80).map(v => clean(v, depth + 1));
    if (typeof value !== "object") return value;
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (sensitive.test(key)) continue;
      if (useful.test(key) || (val && typeof val === "object")) out[key] = clean(val, depth + 1);
    }
    return out;
  }

  function publish(url, payload) {
    try {
      if (!watched.test(url) || !payload || typeof payload !== "object") return;
      const cleaned = clean(payload);
      const serialized = JSON.stringify(cleaned);
      if (!serialized || serialized.length < 30 || serialized.length > 120000) return;
      if (!/(strategy|portfolio|leg|position|strike|expiry|option)/i.test(serialized)) return;
      window.postMessage({
        source: "NB_OPSTRA_CAPTURE",
        url: String(url).slice(0, 500),
        payload: cleaned,
        capturedAt: new Date().toISOString()
      }, location.origin);
    } catch (_) {}
  }

  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const response = await originalFetch.apply(this, args);
    try {
      const requestUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (watched.test(requestUrl)) {
        response.clone().text().then(text => {
          try { publish(requestUrl, JSON.parse(text)); } catch (_) {}
        }).catch(() => {});
      }
    } catch (_) {}
    return response;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__nbCaptureUrl = String(url || "");
    return originalOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function(...args) {
    if (watched.test(this.__nbCaptureUrl || "")) {
      this.addEventListener("load", () => {
        try {
          const parsed = this.responseType === "json" ? this.response : JSON.parse(this.responseText);
          publish(this.__nbCaptureUrl, parsed);
        } catch (_) {}
      }, { once: true });
    }
    return originalSend.apply(this, args);
  };
})();