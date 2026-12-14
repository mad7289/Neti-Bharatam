(function(){
"use strict";
const API=window.NB_API;
const css=`
.nb-post-browser{display:grid;grid-template-columns:minmax(220px,30%) minmax(0,1fr);gap:16px;align-items:start;margin:18px 0}
@media(min-width:1001px){.nb-post-browser{grid-template-columns:minmax(320px,27%) minmax(0,1fr);gap:24px;margin:24px 0}.nb-post-browser-list{padding:14px}.nb-post-browser-list h3{font-size:1.12rem;margin:6px 8px 12px}.nb-post-browser-item{padding:15px 14px;margin-bottom:9px;font-size:1rem;line-height:1.5}.nb-post-browser-item small{font-size:.82rem}.nb-post-browser-reader>.nifty-post,.nb-post-browser-reader>.nb-post-thread{width:100%}}
.nb-post-browser-list{position:sticky;top:12px;max-height:calc(100vh - 28px);overflow:auto;border:1px solid #dce7e0;border-radius:11px;background:#f8faf8;padding:9px}
.nb-post-browser-list h3{font-size:1rem;margin:5px 7px 10px;color:#245b3d}
.nb-post-browser-item{display:block;width:100%;text-align:left;padding:11px 10px;margin:0 0 6px;border:1px solid transparent;border-radius:8px;background:#fff;color:#26382e;cursor:pointer;font:inherit;line-height:1.4;overflow-wrap:anywhere}
.nb-post-browser-item small{display:block;margin-top:5px;color:#718078;font-size:.78rem}
.nb-post-browser-item[aria-current=true]{border-color:#5c9870;background:#edf5ef;font-weight:700}
.nb-post-browser-reader{min-width:0}
.nb-post-browser-reader>.nifty-post,.nb-post-browser-reader>.nb-post-thread{margin:0}
.nb-post-browser-empty{padding:18px;border:1px solid #dce7e0;border-radius:10px;background:#fff;color:#68776f}
@media(max-width:700px){.nb-post-browser{grid-template-columns:minmax(0,1fr);gap:12px}.nb-post-browser-list{position:static;max-height:250px}.nb-post-browser-reader{min-width:0}}
`;
const style=document.createElement("style");style.textContent=css;document.head.append(style);
function labelFor(article){
 const h=article.querySelector(".nb-original-entry h3,.nb-original-entry h4,h3,h4");
 const title=h?(h.textContent||"").trim():"Update";
 const d=article.querySelector(".post-date");
 const entryStatuses=Array.from(article.querySelectorAll(".nb-original-entry,.nb-continuation-entry")).map(entry=>String(entry.dataset.tradeStatus||"").toLowerCase()).filter(Boolean);const tradeStatus=entryStatuses.find(status=>status==="trade_closed"||status==="completed")||entryStatuses.find(status=>status==="target_hit_closed")||entryStatuses.find(status=>status==="stop_loss")||entryStatuses.find(status=>status==="active")||entryStatuses[0]||String(article.dataset.tradeStatus||"").toLowerCase();const tradeDates=tradeStatus==="target_hit_closed"?Array.from(article.querySelectorAll(".trade-date-details [data-trade-date-type]")).map(el=>(el.textContent||"").trim()):[];return {title:title||"Update",date:d?(d.textContent||"").trim():"",tradeStatus,tradeDates};
}
function enhance(root){
 if(!root||root.querySelector(":scope > .nb-post-browser"))return;
 let articles=Array.from(root.querySelectorAll("article.nb-post-thread"));
 if(!articles.length)return;
 const empty=root.querySelector(".posts-message");
 const shell=document.createElement("div");shell.className="nb-post-browser";
 const side=document.createElement("aside");side.className="nb-post-browser-list";side.setAttribute("aria-label","Post list");
 const heading=document.createElement("h3");heading.textContent=document.documentElement.lang==="te"?"పోస్టుల జాబితా":document.documentElement.lang==="hi"?"पोस्ट सूची":"Posts";side.append(heading);
 const filter=document.createElement("input");filter.type="search";filter.placeholder=document.documentElement.lang==="te"?"పోస్టుల పేర్లలో వెతకండి":document.documentElement.lang==="hi"?"पोस्ट खोजें":"Search posts";filter.setAttribute("aria-label",filter.placeholder);filter.style.cssText="box-sizing:border-box;width:100%;padding:9px 10px;margin:0 0 9px;border:1px solid #cbd9cf;border-radius:7px;font:inherit";side.append(filter);
 const reader=document.createElement("div");reader.className="nb-post-browser-reader";
 // Stories used to group older stories inside details; flatten those cards into the same selectable list.
 articles.forEach(article=>reader.append(article));
 root.replaceChildren(shell);shell.append(side,reader);
 const buttons=[];
 function select(index,updateHash){
  if(!articles.length)return;
  index=Math.max(0,Math.min(index,articles.length-1));
  articles.forEach((article,i)=>{article.hidden=i!==index;});
  buttons.forEach((button,i)=>button.setAttribute("aria-current",i===index?"true":"false"));
  if(updateHash&&articles[index].id&&location.hash!=="#"+encodeURIComponent(articles[index].id))history.pushState(null,"",location.pathname+location.search+"#"+encodeURIComponent(articles[index].id)); // pushState so Back returns to the previous post
  if(window.matchMedia("(max-width:700px)").matches)reader.scrollIntoView({behavior:"smooth",block:"start"});
 }
 articles.forEach((article,index)=>{
  const meta=labelFor(article),button=document.createElement("button");button.type="button";button.className="nb-post-browser-item";
  const titleLine=document.createElement("span");titleLine.dataset.postTitleLine="true";titleLine.style.cssText="display:flex;align-items:center;flex-wrap:wrap;gap:6px";const title=document.createElement("span");title.textContent=meta.title;titleLine.append(title);button.append(titleLine);const statusMap={active:{label:document.documentElement.lang==="hi"?"सक्रिय / जारी":document.documentElement.lang==="te"?"యాక్టివ్ / కొనసాగుతోంది":"ACTIVE / RUNNING",border:"#16834a",bg:"#e8f5ec"},target_hit_closed:{label:document.documentElement.lang==="hi"?"लक्ष्य प्राप्त • ट्रेड बंद":document.documentElement.lang==="te"?"టార్గెట్ చేరింది • ట్రేడ్ ముగిసింది":"TARGET HIT & TRADE CLOSED",border:"#d69a19",bg:"#fff4d6"},stop_loss:{label:document.documentElement.lang==="hi"?"स्टॉप लॉस":document.documentElement.lang==="te"?"స్టాప్ లాస్":"STOP LOSS",border:"#d34b4b",bg:"#fdeaea"},trade_closed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},completed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},educational_chart:{label:document.documentElement.lang==="hi"?"शैक्षिक चार्ट":document.documentElement.lang==="te"?"విద్యా చార్ట్":"EDUCATIONAL CHART",border:"#477fc4",bg:"#dceafe"},market_view:{label:document.documentElement.lang==="hi"?"बाज़ार का नज़रिया":document.documentElement.lang==="te"?"మార్కెట్ వీక్షణ":"MARKET VIEW",border:"#8060b5",bg:"#e8defa"}};const status=statusMap[meta.tradeStatus];if(status){button.style.borderColor=status.border;button.style.borderLeft="5px solid "+status.border;button.style.background=status.bg;const chip=document.createElement("span");chip.dataset.tradeStatusChip="true";chip.textContent=status.label;chip.style.cssText="display:inline-block;padding:3px 7px;border-radius:12px;background:"+status.border+";color:#fff;font-size:.68rem;font-weight:800;white-space:normal";titleLine.append(chip);}
  const date=document.createElement("small");date.textContent=meta.date;date.hidden=!meta.date;button.append(date);const tradeDates=document.createElement("span");tradeDates.dataset.tradeDatesSummary="true";tradeDates.style.cssText="display:grid;gap:3px;margin-top:5px;color:#46564c;font-size:.76rem;font-weight:500";meta.tradeDates.forEach(value=>{const line=document.createElement("small");line.textContent=value;line.style.cssText="display:block;color:#46564c;font-size:.76rem";tradeDates.append(line);});tradeDates.hidden=!meta.tradeDates.length;button.append(tradeDates);
  button.addEventListener("click",()=>select(index,true));side.append(button);buttons.push(button);
 });
 // Post timestamps may be populated just after the browser list is built.
 // Keep each sidebar date synchronized with its article instead of taking a one-time snapshot.
 const syncPostDates=()=>articles.forEach((article,index)=>{
  const meta=labelFor(article),button=buttons[index];if(!button)return;const date=button.querySelector(":scope > small");if(date){date.textContent=meta.date;date.hidden=!meta.date;}let tradeDates=button.querySelector("[data-trade-dates-summary]");if(!tradeDates){tradeDates=document.createElement("span");tradeDates.dataset.tradeDatesSummary="true";tradeDates.style.cssText="display:grid;gap:3px;margin-top:5px;color:#46564c;font-size:.76rem;font-weight:500";button.append(tradeDates);}tradeDates.replaceChildren();meta.tradeDates.forEach(value=>{const line=document.createElement("small");line.textContent=value;line.style.cssText="display:block;color:#46564c;font-size:.76rem";tradeDates.append(line);});tradeDates.hidden=!meta.tradeDates.length;const statusMap={active:{label:document.documentElement.lang==="hi"?"सक्रिय / जारी":document.documentElement.lang==="te"?"యాక్టివ్ / కొనసాగుతోంది":"ACTIVE / RUNNING",border:"#16834a",bg:"#e8f5ec"},target_hit_closed:{label:document.documentElement.lang==="hi"?"लक्ष्य प्राप्त • ट्रेड बंद":document.documentElement.lang==="te"?"టార్గెట్ చేరింది • ట్రేడ్ ముగిసింది":"TARGET HIT & TRADE CLOSED",border:"#d69a19",bg:"#fff4d6"},stop_loss:{label:document.documentElement.lang==="hi"?"स्टॉप लॉस":document.documentElement.lang==="te"?"స్టాప్ లాస్":"STOP LOSS",border:"#d34b4b",bg:"#fdeaea"},trade_closed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},completed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},educational_chart:{label:document.documentElement.lang==="hi"?"शैक्षिक चार्ट":document.documentElement.lang==="te"?"విద్యా చార్ట్":"EDUCATIONAL CHART",border:"#477fc4",bg:"#dceafe"},market_view:{label:document.documentElement.lang==="hi"?"बाज़ार का नज़रिया":document.documentElement.lang==="te"?"మార్కెట్ వీక్షణ":"MARKET VIEW",border:"#8060b5",bg:"#e8defa"}};const status=statusMap[meta.tradeStatus];let chip=button.querySelector("[data-trade-status-chip]");if(status){button.style.borderColor=status.border;button.style.borderLeft="5px solid "+status.border;button.style.background=status.bg;if(!chip){chip=document.createElement("span");chip.dataset.tradeStatusChip="true";chip.style.cssText="display:inline-block;padding:3px 7px;border-radius:12px;color:#fff;font-size:.68rem;font-weight:800;white-space:normal";const titleLine=button.querySelector("[data-post-title-line]");(titleLine||button).append(chip);}chip.textContent=status.label;chip.style.background=status.border;}else if(chip){chip.remove();button.style.borderColor="transparent";button.style.borderLeft="1px solid transparent";button.style.background="#fff";}
 });
 new MutationObserver(syncPostDates).observe(reader,{subtree:true,childList:true,characterData:true});
 syncPostDates();
 if(root.id==="categoryPosts"&&root.dataset.category==="stories"){
  const section=root.closest(".news-section");
  const info=section?Array.from(section.querySelectorAll(".nb-schedule-bulletin > .news-placeholder")):[];
  if(info.length){
   // This script can run again after posts.js rebuilds the story list on a language change.
   // Reuse one heading instead of adding another copy on every rebuild.
   let infoHeading=section.querySelector('[data-nb-schedule-heading="true"]');
   if(!infoHeading){
    infoHeading=document.createElement("h3");infoHeading.dataset.nbScheduleHeading="true";infoHeading.dataset.en="Schedule & Quiz";infoHeading.dataset.te="షెడ్యూల్ & క్విజ్";infoHeading.dataset.hi="समय-सारणी और क्विज़";infoHeading.style.cssText="margin:16px 0 9px;font-size:1.1rem;color:#245b3d";
    info[0].parentNode.insertBefore(infoHeading,info[0]);
   }
   infoHeading.textContent=infoHeading.dataset[document.documentElement.lang]||infoHeading.dataset.en;
   // Keep the schedule cards in the normal page flow, outside the scrollable story list.
   info.forEach(card=>{card.style.cssText+=";display:flex;margin:8px 0;padding:11px;background:#fff;border:1px solid #e1e9e3;border-radius:8px;font-size:.9rem";});
  }
 }
 filter.addEventListener("input",()=>{const q=filter.value.trim().toLocaleLowerCase();buttons.forEach(button=>{button.hidden=!button.textContent.toLocaleLowerCase().includes(q);});});
 let chosen=0;
 if(location.hash){const id=decodeURIComponent(location.hash.slice(1));const found=articles.findIndex(a=>a.id===id||a.querySelector("#"+CSS.escape(id)));if(found>=0)chosen=found;}
 select(chosen,false);
 window.addEventListener("popstate",()=>{const id=decodeURIComponent(location.hash.slice(1));const found=id?articles.findIndex(a=>a.id===id||a.querySelector("#"+CSS.escape(id))):0;if(found>=0)select(found,false);});
}
function watchPostRoot(root){
 if(!root)return;
 let scheduled=false;
 const run=()=>{scheduled=false;if(!root.querySelector(":scope > .nb-post-browser"))enhance(root);};
 new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(run);}).observe(root,{childList:true});
 run();
}
watchPostRoot(document.getElementById("categoryPosts"));
watchPostRoot(document.getElementById("niftyPosts"));
const newsRoot=document.getElementById("newsArchiveList");
if(newsRoot){
 let newsShell=null,newsPosts=[],newsRecords=new Map(),chooseNews=null;
 const renderNews=()=>{
  const cards=Array.from(newsRoot.querySelectorAll(".news-archive-card"));
  if(!cards.length||newsRoot.querySelector(".nb-post-browser"))return;
  newsPosts=cards.map(a=>({slug:(new URL(a.href,location.href)).searchParams.get("slug"),title:a.querySelector("strong")?.textContent||a.textContent,title_te:a.dataset.titleTe||"",title_hi:a.dataset.titleHi||"",date:a.querySelector("small")?.textContent||""}));newsPosts.forEach(post=>newsRecords.set(post.slug,post));
  newsShell=document.createElement("div");newsShell.className="nb-post-browser";
  const side=document.createElement("aside");side.className="nb-post-browser-list";
  const heading=document.createElement("h3");heading.textContent=document.documentElement.lang==="te"?"వార్తల జాబితా":document.documentElement.lang==="hi"?"समाचार सूची":"News list";side.append(heading);
  const reader=document.createElement("article");reader.className="news-reader-card nb-post-browser-reader";reader.innerHTML="<p>"+(document.documentElement.lang==="te"?"వార్తను ఎంచుకోండి":document.documentElement.lang==="hi"?"समाचार लेख चुनें":"Select a news article")+"</p>";
  const buttons=[];let selectedNewsIndex=0;
  const choose=async(index,push=false)=>{selectedNewsIndex=index;
   buttons.forEach((b,i)=>b.setAttribute("aria-current",i===index?"true":"false"));
   reader.replaceChildren();const loading=document.createElement("p");loading.textContent=document.documentElement.lang==="te"?"వార్త లోడ్ అవుతోంది…":document.documentElement.lang==="hi"?"लेख लोड हो रहा है…":"Loading article…";reader.append(loading);
   try{
    const r=await fetch(API+"/posts/"+encodeURIComponent(newsPosts[index].slug)+"?lang="+encodeURIComponent(document.documentElement.lang||"en"));const data=await r.json();if(!r.ok||!data.post)throw new Error();
    const post=data.post,followups=data.followups||[],lang=document.documentElement.lang||"en";newsRecords.set(post.slug,post);refreshNewsLabels();
    const h=document.createElement("h2");h.textContent=(lang==="hi"&&post.title_hi)||(lang==="te"&&post.title_te)||post.title||newsPosts[index].title;
    const meta=document.createElement("small");meta.textContent=(lang==="te"?"ప్రచురణ: ":"Published: ")+newsPosts[index].date;
    const body=document.createElement("div");body.className="news-reader-body";
    const addText=(source)=>String(source||"").split(/\r?\n/).filter(x=>x.trim()).forEach(line=>{const p=document.createElement("p");p.textContent=line;body.append(p);});
    addText((lang==="hi"&&post.body_hi)||(lang==="te"&&post.body_te)||post.body);
    followups.forEach(f=>{const fh=document.createElement("h3");fh.textContent=(lang==="hi"&&f.title_hi)||(lang==="te"&&f.title_te)||f.title||"Follow-up";body.append(fh);addText((lang==="hi"&&f.body_hi)||(lang==="te"&&f.body_te)||f.body);});
    reader.replaceChildren(h,meta,body);
    if(push&&location.hash!=="#"+encodeURIComponent(post.slug))history.pushState(null,"",location.pathname+location.search+"#"+encodeURIComponent(post.slug));
   }catch{reader.textContent=document.documentElement.lang==="te"?"ఈ వార్తను లోడ్ చేయలేకపోయాం.":document.documentElement.lang==="hi"?"यह समाचार लेख लोड नहीं हो सका। कृपया फिर प्रयास करें।":"This article could not be loaded. Please try again.";}
  };
  newsPosts.forEach((post,index)=>{const b=document.createElement("button");b.type="button";b.className="nb-post-browser-item";b.dataset.slug=post.slug;const t=document.createElement("span");t.textContent=post.title;const d=document.createElement("small");d.textContent=post.date;b.append(t,d);b.addEventListener("click",()=>choose(index,true));side.append(b);buttons.push(b);});
  // Archive cards already contain news titles; avoid fetching the full feed a second time.
  function refreshNewsLabels(){const lang=document.documentElement.lang||"en";buttons.forEach(b=>{const p=newsRecords.get(b.dataset.slug),t=b.querySelector("span");if(p&&t)t.textContent=(lang==="hi"&&p.title_hi)||(lang==="te"&&p.title_te)||(p.title||t.textContent);});const h=side.querySelector("h3");if(h)h.textContent=lang==="te"?"వార్తల జాబితా":lang==="hi"?"समाचार सूची":"News list";}
  newsShell.append(side,reader);newsRoot.replaceChildren(newsShell);
  let initial=0;if(location.hash){const id=decodeURIComponent(location.hash.slice(1));const found=newsPosts.findIndex(p=>p.slug===id);if(found>=0)initial=found;}chooseNews=choose;choose(initial);
 };
 window.addEventListener("popstate",()=>{if(!newsShell)return;const id=decodeURIComponent(location.hash.slice(1));const found=newsPosts.findIndex(p=>p.slug===id);if(chooseNews)chooseNews(found>=0?found:0);});
 new MutationObserver(()=>queueMicrotask(renderNews)).observe(newsRoot,{childList:true});
 new MutationObserver(()=>{if(newsShell){refreshNewsLabels();choose(selectedNewsIndex);}}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
 new MutationObserver(()=>{if(!newsShell)renderNews();}).observe(newsRoot,{childList:true});
}
})();