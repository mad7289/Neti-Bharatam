(() => {
  "use strict";
  const API = "https://netibharatam-api.vmadhu430.workers.dev";
  const categories = [
    ["nifty","Nifty"],["stocks","Stocks"],["sensex","Sensex"],["bank-nifty","Bank Nifty"],
    ["stories","Stories"],["career-guidance","Career Guidance"],["bitcoin","Bitcoin"],["gold","Gold"]
  ];
  const idKey = "nb_follow_browser_id";
  const sinceKey = "nb_follow_last_check";
  const browserId = (() => {
    try {
      let id = localStorage.getItem(idKey);
      if (!id) {
        id = crypto.randomUUID();
        localStorage.setItem(idKey, id);
      }
      return id;
    } catch { return ""; }
  })();
  if (!browserId) return;

  const style = document.createElement("style");
  style.textContent = `
    #nb-follow-launch{position:fixed;right:18px;bottom:18px;z-index:9998;border:0;border-radius:28px;padding:12px 18px;background:#123d32;color:#fff;font-weight:700;box-shadow:0 4px 16px #0003;cursor:pointer}
    #nb-follow-panel{position:fixed;right:18px;bottom:72px;z-index:9999;width:min(340px,calc(100vw - 28px));max-height:70vh;overflow:auto;background:#fff;border:1px solid #dce7e0;border-radius:14px;padding:16px;box-shadow:0 8px 30px #0003;color:#20352f;font:14px Arial,sans-serif}
    #nb-follow-panel[hidden]{display:none}
    #nb-follow-panel h3{margin:0 0 8px;color:#123d32;font-size:18px}
    #nb-follow-panel p{margin:6px 0 12px;color:#66766f;line-height:1.4}
    #nb-follow-options{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:12px 0}
    #nb-follow-options label{display:flex;align-items:center;gap:6px}
    #nb-follow-panel button{border:0;border-radius:7px;padding:9px 12px;background:#21834b;color:#fff;font-weight:700;cursor:pointer;margin:4px 5px 4px 0}
    #nb-follow-panel button.secondary{background:#eaf1ec;color:#123d32}
    #nb-follow-status{white-space:pre-wrap;margin-top:8px;color:#315f42}
    #nb-follow-notices{border-top:1px solid #dce7e0;margin-top:12px;padding-top:10px}
    #nb-follow-notices a{display:block;padding:7px 0;color:#17613b;text-decoration:none;border-bottom:1px solid #edf2ee}
    @media(max-width:480px){#nb-follow-launch{right:12px;bottom:12px}#nb-follow-panel{right:12px;bottom:66px}}
  `;
  document.head.append(style);

  const launch = document.createElement("button");
  launch.id = "nb-follow-launch";
  launch.type = "button";
  launch.textContent = "＋ Follow NetiBharatam";
  launch.setAttribute("aria-expanded","false");
  const panel = document.createElement("section");
  panel.id = "nb-follow-panel";
  panel.hidden = true;
  panel.innerHTML = `
    <h3>Follow NetiBharatam</h3>
    <p>Select the updates you want to follow. You can change these anytime.</p>
    <div id="nb-follow-options"></div>
    <button id="nb-follow-save" type="button">Save Follow Preferences</button>
    <button id="nb-follow-alerts" class="secondary" type="button">Enable Browser Alerts</button>
    <button id="nb-follow-unfollow" class="secondary" type="button">Unfollow All</button>
    <div id="nb-follow-status" role="status"></div>
    <div id="nb-follow-notices"><strong>Recent notifications</strong><div id="nb-follow-notice-list"></div></div>
  `;
  document.body.append(launch,panel);
  const options = panel.querySelector("#nb-follow-options");
  const status = panel.querySelector("#nb-follow-status");
  const noticeList = panel.querySelector("#nb-follow-notice-list");
  categories.forEach(([value,label]) => {
    const item = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox"; input.value = value; input.name = "nb-follow-category";
    const span = document.createElement("span"); span.textContent = label;
    item.append(input,span); options.append(item);
  });
  const setStatus = text => { status.textContent = text; };
  const selected = () => [...options.querySelectorAll("input:checked")].map(input => input.value);
  const updateChecks = values => options.querySelectorAll("input").forEach(input => { input.checked = values.includes(input.value); });
  const api = async (path, init={}) => {
    const response = await fetch(API + path, { ...init, headers: { "Content-Type":"application/json", ...(init.headers||{}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  };
  async function loadFollow() {
    try {
      const data = await api("/follow?browser_id="+encodeURIComponent(browserId));
      updateChecks(data.categories || []);
      launch.textContent = data.following ? "✓ Following NetiBharatam" : "＋ Follow NetiBharatam";
    } catch {}
  }
  function postUrl(item) {
    const pages = {"nifty":"nifty.html","stocks":"stocks.html","sensex":"sensex.html","bank-nifty":"bank-nifty.html","stories":"stories.html","career-guidance":"career-guidance.html","bitcoin":"bitcoin.html","gold":"gold.html"};
    return (pages[item.category] || "index.html") + "#" + encodeURIComponent(item.slug);
  }
  async function checkNotifications() {
    try {
      const since = localStorage.getItem(sinceKey) || new Date().toISOString();
      const data = await api("/notifications?browser_id="+encodeURIComponent(browserId)+"&since="+encodeURIComponent(since));
      const items = data.notifications || [];
      if (items.length) {
        items.forEach(item => {
          const link = document.createElement("a");
          link.href = postUrl(item);
          link.textContent = item.title + " · " + item.category;
          noticeList.prepend(link);
          if ("Notification" in window && Notification.permission === "granted" && document.visibilityState === "visible") {
            const notification = new Notification("New on NetiBharatam", { body:item.title, tag:"nb-post-"+item.id });
            notification.onclick = () => { window.focus(); location.href = postUrl(item); };
          }
        });
      }
      localStorage.setItem(sinceKey, new Date().toISOString());
    } catch {}
  }
  launch.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    launch.setAttribute("aria-expanded",String(!panel.hidden));
    if (!panel.hidden) { await loadFollow(); await checkNotifications(); }
  });
  panel.querySelector("#nb-follow-save").addEventListener("click", async () => {
    const values = selected();
    if (!values.length) { setStatus("Please select at least one category."); return; }
    try {
      await api("/follow",{method:"POST",body:JSON.stringify({browser_id:browserId,categories:values})});
      launch.textContent = "✓ Following NetiBharatam";
      setStatus("Your follow preferences have been saved.");
    } catch(error) { setStatus(error.message); }
  });
  panel.querySelector("#nb-follow-alerts").addEventListener("click", async () => {
    if (!("Notification" in window)) { setStatus("This browser does not support browser notifications."); return; }
    const permission = await Notification.requestPermission();
    setStatus(permission === "granted" ? "Browser alerts enabled. Keep the website open to receive alerts in this version." : "Browser notification permission was not granted.");
  });
  panel.querySelector("#nb-follow-unfollow").addEventListener("click", async () => {
    try {
      await api("/follow?browser_id="+encodeURIComponent(browserId),{method:"DELETE"});
      updateChecks([]); launch.textContent = "＋ Follow NetiBharatam";
      setStatus("You have unfollowed all categories.");
    } catch(error) { setStatus(error.message); }
  });
  loadFollow();
  checkNotifications();
  window.setInterval(() => { if (!document.hidden) checkNotifications(); }, 180000);
})();