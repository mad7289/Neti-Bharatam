(() => {
  "use strict";
  const API = window.NB_API;
  const categories = [
    ["nifty","Nifty"],["stocks","Stocks"],["sensex","Sensex"],["bank-nifty","Bank Nifty"],
    ["stories","Stories"],["career-guidance","Career Guidance"],["bitcoin","Bitcoin"],["gold","Gold"],["crude-oil","Crude Oil"]
  ];
  const idKey = "nb_follow_browser_id";
  const sinceKey = "nb_follow_last_check_v2";
  const seenKey = "nb_follow_seen_notifications_v1";
  const recentKey = "nb_follow_recent_notifications_v1";
  const pushEnabledKey = "nb_follow_webpush_enabled_v1";
  const MAX_SEEN = 300;
  const MAX_RECENT = 30;
  let checkingNotifications = false;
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
    #nb-follow-launch{position:static;z-index:10;border:0;border-radius:28px;padding:12px 18px;background:linear-gradient(110deg,#f36b16,#f04426);color:#fff;font-weight:800;box-shadow:0 4px 12px #a94b202c;cursor:pointer;white-space:nowrap;font:inherit}
    #nb-follow-launch:hover{filter:brightness(.96);transform:translateY(-1px)}
    .header-actions #nb-follow-launch{flex:0 0 auto}
    .site-header .language-button{margin-left:0;border:0;border-radius:24px;background:#176b3d;color:#fff;padding:11px 16px}
    @media(max-width:760px){#nb-follow-launch{width:100%;min-height:44px}.site-header .language-button{align-self:center}}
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
    <small id="nb-follow-alert-state" aria-live="polite"></small>
    <button id="nb-follow-unfollow" class="secondary" type="button">Unfollow All</button>
    <div id="nb-follow-status" role="status"></div>
    <div id="nb-follow-notices"><strong>Recent notifications</strong><div id="nb-follow-notice-list"></div></div>
  `;
  const header = document.querySelector(".site-header");
  let headerActions = header && header.querySelector(".header-actions");
  if (header && !headerActions) {
    headerActions = document.createElement("div");
    headerActions.className = "header-actions";
    const nav = header.querySelector(".category-nav");
    if (nav) headerActions.append(nav);
    header.append(headerActions);
  }
  const languageButton = document.getElementById("nb-language-switcher");
  if (headerActions) {
    headerActions.append(launch);
    if (languageButton) headerActions.append(languageButton);
  } else {
    launch.style.position = "fixed";
    launch.style.right = "18px";
    launch.style.bottom = "18px";
    document.body.append(launch);
  }
  document.body.append(panel);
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
  const translations = {
    en: {follow:"🔔 Subscribe for Updates",following:"✓ Subscribed to Updates",title:"Subscribe for Updates",intro:"Choose the topics you want updates about. You can change these anytime.",save:"Save Follow Preferences",alerts:"Enable Browser Alerts",unfollow:"Unfollow All",recent:"Recent notifications",saved:"Your follow preferences have been saved.",choose:"Please select at least one category.",unsupported:"This browser does not support browser notifications.",enabled:"Browser alerts enabled. Keep the website open to receive alerts in this version.",denied:"Browser notification permission was not granted.",unfollowed:"You have unfollowed all categories.",newPost:"New on NetiBharatam"},
    te: {follow:"🔔 Updates కోసం Subscribe అవ్వండి",following:"✓ Updates కోసం Subscribe అయ్యారు",title:"Updates కోసం Subscribe అవ్వండి",intro:"మీకు కావలసిన అంశాల updates ఎంచుకోండి. ఎప్పుడైనా మార్చుకోవచ్చు.",save:"Follow Preferences Save చేయండి",alerts:"Browser Alerts Enable చేయండి",unfollow:"అన్నింటినీ Unfollow చేయండి",recent:"తాజా Notifications",saved:"మీ Follow Preferences సేవ్ అయ్యాయి.",choose:"దయచేసి కనీసం ఒక category ఎంచుకోండి.",unsupported:"ఈ browser లో notifications support లేదు.",enabled:"Browser alerts enable అయ్యాయి. ఈ version లో alerts రావాలంటే website open లో ఉండాలి.",denied:"Browser notification permission ఇవ్వలేదు.",unfollowed:"మీరు అన్ని categories ను Unfollow చేశారు.",newPost:"నేటి భారతంలో కొత్త సమాచారం"},
    hi: {follow:"🔔 अपडेट के लिए सब्सक्राइब करें",following:"✓ अपडेट के लिए सब्सक्राइब किया गया",title:"अपडेट के लिए सब्सक्राइब करें",intro:"वे विषय चुनें जिनके अपडेट आप चाहते हैं। आप इन्हें कभी भी बदल सकते हैं।",save:"फॉलो प्राथमिकताएँ सहेजें",alerts:"ब्राउज़र अलर्ट चालू करें",unfollow:"सभी को अनफॉलो करें",recent:"हाल की सूचनाएँ",saved:"आपकी फॉलो प्राथमिकताएँ सहेज दी गई हैं।",choose:"कृपया कम से कम एक श्रेणी चुनें।",unsupported:"यह ब्राउज़र सूचनाओं का समर्थन नहीं करता।",enabled:"ब्राउज़र अलर्ट चालू हैं। इस संस्करण में अलर्ट पाने के लिए वेबसाइट खुली रखें।",denied:"ब्राउज़र सूचना अनुमति नहीं मिली।",unfollowed:"आपने सभी श्रेणियों को अनफॉलो कर दिया है।",newPost:"Neti Bharatam पर नया अपडेट"}
  };
  const t = key => translations[["en","te","hi"].includes(document.documentElement.lang) ? document.documentElement.lang : "en"][key];
  const setStatus = key => { status.textContent = t(key); };
  function applyLanguage() {
    panel.querySelector("h3").textContent = t("title");
    panel.querySelector("p").textContent = t("intro");
    panel.querySelector("#nb-follow-save").textContent = t("save");
    panel.querySelector("#nb-follow-alerts").textContent = t("alerts");
    panel.querySelector("#nb-follow-unfollow").textContent = t("unfollow");
    panel.querySelector("#nb-follow-notices strong").textContent = t("recent");
    updateAlertState();
    launch.textContent = selected().length ? t("following") : t("follow");
    options.querySelectorAll("label span").forEach((span,index) => {
      const en = categories[index][1];
      const te = ["నిఫ్టీ","స్టాక్స్","సెన్సెక్స్","బ్యాంక్ నిఫ్టీ","కథలు","కెరీర్ గైడెన్స్","బిట్‌కాయిన్","బంగారం","క్రూడ్ ఆయిల్"][index];
      const hi = ["निफ्टी","शेयर","सेंसेक्स","बैंक निफ्टी","कहानियाँ","करियर मार्गदर्शन","बिटकॉइन","सोना","कच्चा तेल"][index];
      span.textContent = document.documentElement.lang === "te" ? te : document.documentElement.lang === "hi" ? hi : en;
    });
  }
  const selected = () => [...options.querySelectorAll("input:checked")].map(input => input.value);
  const updateChecks = values => options.querySelectorAll("input").forEach(input => { input.checked = values.includes(input.value); });
  const api = async (path, init={}) => {
    const response = await fetch(API + path, { ...init, headers: { "Content-Type":"application/json", ...(init.headers||{}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  };

  function applicationServerKey(value) {
    const normalized=String(value).replace(/-/g,"+").replace(/_/g,"/");
    const raw=atob(normalized+"=".repeat((4-normalized.length%4)%4));
    return Uint8Array.from(raw,char=>char.charCodeAt(0));
  }
  async function ensurePushSubscription() {
    if(!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) throw new Error("This browser does not support Web Push.");
    if(Notification.permission!=="granted") throw new Error("Allow browser notifications first.");
    const keyData=await api("/push/public-key");
    const registration=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
    await navigator.serviceWorker.ready;
    let subscription=await registration.pushManager.getSubscription();
    if(!subscription) subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationServerKey(keyData.public_key)});
    await api("/push/subscribe",{method:"POST",body:JSON.stringify({browser_id:browserId,subscription:subscription.toJSON()})});
    localStorage.setItem(pushEnabledKey,"1");
    updateAlertState();
    return subscription;
  }

  async function loadFollow() {
    try {
      const data = await api("/follow?browser_id="+encodeURIComponent(browserId));
      updateChecks(data.categories || []);
      launch.textContent = data.following ? t("following") : t("follow");
      if(data.following && "Notification" in window && Notification.permission==="granted") {
        ensurePushSubscription().catch(error=>console.warn("Web Push registration needs attention:",error));
      }
    } catch {}
  }
  function postUrl(item) {
    const pages = {"nifty":"nifty.html","stocks":"stocks.html","sensex":"sensex.html","bank-nifty":"bank-nifty.html","stories":"stories.html","career-guidance":"career-guidance.html","bitcoin":"bitcoin.html","gold":"gold.html","crude-oil":"crude-oil.html"};
    return (pages[item.category] || "index.html") + "#" + encodeURIComponent(item.slug);
  }
  function readStoredArray(key) {
    try { const value=JSON.parse(localStorage.getItem(key)||"[]"); return Array.isArray(value)?value:[]; }
    catch { return []; }
  }
  function notificationKey(item) {
    if (item?.id != null) return String(item.id);
    const slug=String(item?.slug||"").trim().toLowerCase();
    if (slug) return String(item?.category||"")+"|"+slug;
    return String(item?.category||"")+"|"+String(item?.title||"").replace(/\s+/g," ").trim().toLowerCase();
  }
  function cleanTitle(value, lang) {
    const raw=String(value||"").trim();
    const match=raw.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
    if (match) return (lang==="te" ? match[2] : match[1]).trim() || match[1].trim();
    return raw.replace(/^\[\[(?:EN|TE)\]\]/g,"").trim();
  }
  function titleFor(item, lang) {
    if (lang==="hi" && item.title_hi) return cleanTitle(item.title_hi,"hi");
    if (lang==="te" && item.title_te) return cleanTitle(item.title_te,"te");
    return cleanTitle(item.title,lang);
  }
  function renderRecent(items) {
    noticeList.replaceChildren();
    items.slice(0,MAX_RECENT).forEach(item=>{
      const link=document.createElement("a");
      link.href=postUrl(item);
      link.textContent=titleFor(item,document.documentElement.lang||"en")+" · "+String(item.category||"");
      noticeList.append(link);
    });
  }
  async function checkNotifications() {
    if (checkingNotifications) return;
    checkingNotifications=true;
    try {
      const since=localStorage.getItem(sinceKey)||new Date(Date.now()-7*24*60*60*1000).toISOString();
      const data=await api("/notifications?browser_id="+encodeURIComponent(browserId)+"&since="+encodeURIComponent(since));
      const items=Array.isArray(data.notifications)?data.notifications:[];
      const seen=readStoredArray(seenKey), seenSet=new Set(seen.map(String));
      const recent=readStoredArray(recentKey), recentSet=new Set(recent.map(notificationKey));
      const lang=document.documentElement.lang||"en", fresh=[];
      items.forEach(item=>{
        const key=notificationKey(item);
        if(!key || seenSet.has(key)) return;
        seenSet.add(key); fresh.push(item);
        if(!recentSet.has(key)){ recent.unshift(item); recentSet.add(key); }
      });
      localStorage.setItem(seenKey,JSON.stringify([...seenSet].slice(-MAX_SEEN)));
      localStorage.setItem(recentKey,JSON.stringify(recent.slice(0,MAX_RECENT)));
      renderRecent(recent);
      // Popups are delivered by the service worker Web Push event; polling only refreshes this history panel.
      localStorage.setItem(sinceKey,new Date(Date.now()-5000).toISOString());
    } catch(error) {
      console.warn("NetiBharatam notifications could not be refreshed:",error);
    } finally { checkingNotifications=false; }
  }
  launch.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    launch.setAttribute("aria-expanded",String(!panel.hidden));
    if (!panel.hidden) { await loadFollow(); await checkNotifications(); }
  });
  panel.querySelector("#nb-follow-save").addEventListener("click", async () => {
    const values = selected();
    if (!values.length) { setStatus("choose"); return; }
    try {
      await api("/follow",{method:"POST",body:JSON.stringify({browser_id:browserId,categories:values})});
      launch.textContent = t("following");
      if("Notification" in window && Notification.permission==="granted") await ensurePushSubscription();
      setStatus("saved");
    } catch(error) { setStatus(error.message); }
  });
  panel.querySelector("#nb-follow-alerts").addEventListener("click", async () => {
    if (!("Notification" in window)) { setStatus("unsupported"); return; }
    try {
      const values=selected();
      if(values.length) await api("/follow",{method:"POST",body:JSON.stringify({browser_id:browserId,categories:values})});
      const permission=Notification.permission==="default"?await Notification.requestPermission():Notification.permission;
      if(permission!=="granted"){setStatus("denied");updateAlertState();return;}
      await ensurePushSubscription();
      setStatus("enabled");
    } catch(error) { setStatus(error.message||"Could not enable Web Push alerts."); }
    updateAlertState();
  });
  panel.querySelector("#nb-follow-unfollow").addEventListener("click", async () => {
    try {
      await api("/follow?browser_id="+encodeURIComponent(browserId),{method:"DELETE"});
      await api("/push/subscribe",{method:"DELETE",body:JSON.stringify({browser_id:browserId})}).catch(()=>{});
      localStorage.removeItem(pushEnabledKey);
      updateChecks([]); launch.textContent = t("follow");
      setStatus("unfollowed");
    } catch(error) { setStatus(error.message); }
  });
  function updateAlertState() {
    const el=panel.querySelector("#nb-follow-alert-state");
    if (!el) return;
    el.textContent=!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window) ? t("unsupported") : Notification.permission==="granted" && localStorage.getItem(pushEnabledKey)==="1" ? t("enabled") : Notification.permission==="denied" ? t("denied") : "Web Push alerts are not enabled on this browser yet.";
  }
  applyLanguage();
  updateAlertState();
  new MutationObserver(applyLanguage).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  loadFollow();
  renderRecent(readStoredArray(recentKey));
  checkNotifications();
  window.setInterval(() => { if (!document.hidden) checkNotifications(); }, 180000);
})();