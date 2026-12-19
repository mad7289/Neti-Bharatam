(function(){
"use strict";
const API=window.NB_API;
const css=`
.nb-post-browser{display:grid;grid-template-columns:minmax(220px,30%) minmax(0,1fr);gap:16px;align-items:start;margin:18px 0}
@media(min-width:1001px){
 .nb-post-browser{grid-template-columns:minmax(270px,31%) minmax(0,1fr);gap:22px;margin:24px 0}
 .nb-post-browser-list{display:flex;flex-direction:column;position:sticky;top:14px;height:calc(100vh - 28px);max-height:calc(100vh - 28px);min-height:420px;overflow:hidden;padding:12px}
 .nb-post-browser-list h3{flex:0 0 auto;font-size:1.12rem;margin:4px 8px 12px}
 .nb-post-browser-items{display:flex;flex:1 1 auto;flex-direction:column;gap:8px;min-height:0;overflow-y:auto;padding:1px 4px 2px 1px}
 .nb-post-browser-item{display:grid;grid-template-columns:82px minmax(0,1fr);align-items:center;gap:10px;flex:0 0 auto;padding:8px;margin:0;font-size:.92rem;line-height:1.35}
 .nb-post-browser-item small{font-size:.76rem}
 .nb-post-browser-thumb{display:block;width:82px;aspect-ratio:4/3;overflow:hidden;border-radius:6px;background:linear-gradient(135deg,#e6eee4,#f5e8d7);color:#245b3d;font-weight:800;font-size:1.05rem;letter-spacing:.04em;display:grid;place-items:center}
 .nb-post-browser-thumb img{display:block;width:100%;height:100%;object-fit:cover}
 .nb-post-browser-item-copy{display:block;min-width:0}
 .nb-post-browser-item-copy [data-post-title-line]{align-items:flex-start}
 .nb-post-browser-item-copy [data-post-title-line]>span:first-child{overflow-wrap:anywhere}
 .nb-post-browser-pagination{display:flex;flex:0 0 auto;align-items:center;justify-content:center;gap:5px;padding:10px 0 0}
 .nb-post-browser-pagination button{min-width:30px;height:30px;padding:4px 7px;border:1px solid #d5e1d8;border-radius:6px;background:#fff;color:#245b3d;font:inherit;font-size:.8rem;cursor:pointer}
 .nb-post-browser-pagination button[aria-current=true]{background:#245b3d;border-color:#245b3d;color:#fff;font-weight:800}
 .nb-post-browser-pagination button:disabled{opacity:.4;cursor:not-allowed}
 .nb-post-browser-reader>.nifty-post,.nb-post-browser-reader>.nb-post-thread{width:100%}
}
.nb-post-browser-items{min-width:0}
.nb-post-browser-thumb{display:none}
.nb-post-browser-pagination{display:none}
.nb-post-browser-list{position:sticky;top:12px;max-height:calc(100vh - 28px);overflow:auto;border:1px solid #dce7e0;border-radius:11px;background:#f8faf8;padding:9px}
.nb-post-browser-list h3{font-size:1rem;margin:5px 7px 10px;color:#245b3d}
.nb-post-browser-item{display:block;width:100%;text-align:left;padding:11px 10px;margin:0 0 6px;border:1px solid transparent;border-radius:8px;background:#fff;color:#26382e;cursor:pointer;font:inherit;line-height:1.4;overflow-wrap:anywhere}
.nb-post-browser-item small{display:block;margin-top:5px;color:#718078;font-size:.78rem}
.nb-post-browser-item[aria-current=true]{border-color:#5c9870;background:#edf5ef;font-weight:700}
.nb-post-browser-performance{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:1px;min-width:88px;padding-left:8px;text-align:right;white-space:nowrap;line-height:1.2}
.nb-post-browser-item-copy>.nb-post-browser-performance{margin:6px 0 0;padding-left:0;align-items:flex-start;text-align:left;white-space:normal;min-width:0}
.nb-post-browser-performance-label{font-size:.66rem;font-weight:700;letter-spacing:.02em;color:#53665b}
.nb-post-browser-performance-value{font-size:.92rem;font-weight:900;color:#168044;font-variant-numeric:tabular-nums}
.nb-post-browser-performance-value.is-negative{color:#c0393b}.nb-post-browser-performance-secondary{font-size:.74rem;font-weight:800;color:#33483a;font-variant-numeric:tabular-nums}.nb-post-browser-performance-detail{font-size:.66rem;color:#66766c;font-weight:600;white-space:normal}
@media(max-width:700px){.nb-post-browser-performance{min-width:76px;padding-left:4px}.nb-post-browser-performance-value{font-size:.84rem}.nb-post-browser-performance-label{font-size:.6rem}}
.nb-post-browser-reader{min-width:0}
.nb-post-browser-reader>.nifty-post,.nb-post-browser-reader>.nb-post-thread{margin:0}
.nb-post-browser-empty{padding:18px;border:1px solid #dce7e0;border-radius:10px;background:#fff;color:#68776f}
@media(max-width:700px){.nb-post-browser{grid-template-columns:minmax(0,1fr);gap:12px}.nb-post-browser-list{position:static;max-height:250px}.nb-post-browser-reader{min-width:0}}
/* News archive desktop reader: use the available viewport width and keep
   the list independently scrollable without squeezing the article column. */
.news-archive{box-sizing:border-box;width:min(1500px,100%);max-width:1500px;margin-left:auto;margin-right:auto}
.news-archive .nb-post-browser{box-sizing:border-box;width:100%;grid-template-columns:minmax(260px,30%) minmax(0,1fr);gap:20px;align-items:start}
.news-archive .nb-post-browser-list{box-sizing:border-box;min-width:0;max-height:calc(100vh - 28px);height:calc(100vh - 28px);min-height:360px;display:flex;flex-direction:column;overflow:hidden}
.news-archive .nb-post-browser-news-items{display:flex;flex:1 1 auto;flex-direction:column;gap:7px;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:1px 4px 2px 1px}
.news-archive .nb-post-browser-news-items .nb-post-browser-item{flex:0 0 auto;margin:0}
.news-archive .nb-post-browser-reader{box-sizing:border-box;min-width:0;width:100%;padding:clamp(20px,2.5vw,34px)}
.news-archive .nb-post-browser-reader h2{max-width:none;width:100%;margin:0 0 12px;font-size:clamp(22px,2.1vw,30px);line-height:1.35;overflow-wrap:anywhere}
.news-archive .nb-post-browser-reader>small{display:block;margin:0 0 20px;color:var(--muted);font-size:13px}
.news-archive .nb-post-browser-reader .news-reader-body{max-width:none;width:100%;font-size:16px;line-height:1.8;overflow-wrap:anywhere}
@media(max-width:1000px){
 .news-archive .nb-post-browser{grid-template-columns:minmax(0,1fr);gap:14px}
 .news-archive .nb-post-browser-list{position:static;height:auto;min-height:0;max-height:280px}
 .news-archive .nb-post-browser-reader{width:100%}
}
@media(max-width:600px){
 .news-archive .nb-post-browser-reader{padding:18px}
 .news-archive .nb-post-browser-reader h2{font-size:23px}
}
`;


const style=document.createElement("style");style.textContent=css;document.head.append(style);
function labelFor(article,category){
 const h=article.querySelector(".nb-original-entry h3,.nb-original-entry h4,h3,h4");
 const title=h?(h.textContent||"").trim():"Update";
 const d=article.querySelector(".post-date");
 const entries=Array.from(article.querySelectorAll(".nb-original-entry,.nb-continuation-entry"));
 // The thread renderer orders entries newest-first. Use the newest status, not a status-priority guess.
 const tradeStatus=String(entries.find(entry=>entry.dataset.tradeStatus)?.dataset.tradeStatus||article.dataset.tradeStatus||"").toLowerCase();
 const allowedStatuses=["active","trade_closed","completed","target_hit_closed"];
 const latestValueEntry=entries.find(entry=>entry.dataset.tradeDisplayValue!==undefined&&entry.dataset.tradeDisplayValue!=="");
 const rawValue=latestValueEntry?Number(latestValueEntry.dataset.tradeDisplayValue):NaN;const rootEntry=article.querySelector(".nb-original-entry");const stockValue=(key)=>rootEntry?.dataset[key]!==undefined&&rootEntry.dataset[key]!==""?Number(rootEntry.dataset[key]):NaN;const stockEntryPrice=stockValue("stockEntryPrice"),stockCurrentPrice=stockValue("stockCurrentPrice");const savedPoints=stockValue("stockPoints"),savedPnl=stockValue("stockPnlAmount"),savedPercent=stockValue("stockChangePercent");const stockPoints=Number.isFinite(savedPoints)?savedPoints:(Number.isFinite(stockEntryPrice)&&stockEntryPrice>0&&Number.isFinite(stockCurrentPrice)&&stockCurrentPrice>0?Number((stockCurrentPrice-stockEntryPrice).toFixed(4)):NaN);const stockPnlAmount=Number.isFinite(savedPnl)?savedPnl:(Number.isFinite(stockPoints)?Number((stockPoints*50).toFixed(2)):NaN);const stockChangePercent=Number.isFinite(savedPercent)?savedPercent:(Number.isFinite(stockPoints)&&Number.isFinite(stockEntryPrice)&&stockEntryPrice>0?Number(((stockPoints/stockEntryPrice)*100).toFixed(2)):NaN);const showStockPerformance=category==="stocks"&&["active","trade_closed","completed","target_hit_closed","stop_loss","early_exit"].includes(tradeStatus)&&Number.isFinite(stockPoints)&&Number.isFinite(stockPnlAmount);
 const showPerformance=category==="stocks"?showStockPerformance:(allowedStatuses.includes(tradeStatus)&&Number.isFinite(rawValue)&&["nifty","sensex","bank-nifty","bitcoin","gold","crude-oil"].includes(category));
 const tradeDates=tradeStatus==="target_hit_closed"?Array.from(article.querySelectorAll(".trade-date-details [data-trade-date-type]")).map(el=>(el.textContent||"").trim()):[];
 return {title:title||"Update",date:d?(d.textContent||"").trim():"",tradeStatus,tradeDates,performanceValue:showPerformance?(category==="stocks"&&showStockPerformance?stockPoints:rawValue):null,performanceKind:category==="stocks"?"points":"total",stockPnlAmount:showStockPerformance?stockPnlAmount:null,stockChangePercent:showStockPerformance?stockChangePercent:null,stockEntryPrice:Number.isFinite(stockEntryPrice)?stockEntryPrice:null,stockCurrentPrice:Number.isFinite(stockCurrentPrice)?stockCurrentPrice:null};
}
function formatPerformance(meta){
 if(meta.performanceValue===null||meta.performanceValue===undefined||!Number.isFinite(Number(meta.performanceValue)))return null;
 const value=Number(meta.performanceValue),negative=value<0,sign=value>0?"+":value<0?"−":"";
 const formatted=Math.abs(value).toLocaleString("en-IN",{maximumFractionDigits:2});
 const te=document.documentElement.lang==="te",hi=document.documentElement.lang==="hi";const label=meta.performanceKind==="points"?(te?"ఎంట్రీ నుండి పాయింట్లు":hi?"एंट्री से अंक":"POINTS FROM ENTRY"):(te?"మొత్తం P&L":hi?"कुल P&L":"TOTAL P&L");const result={label,value:meta.performanceKind==="points"?sign+formatted+" Points":sign+"₹"+formatted,negative};if(meta.performanceKind==="points"&&Number.isFinite(meta.stockPnlAmount)){const pnl=Number(meta.stockPnlAmount),pnlSign=pnl>0?"+":pnl<0?"−":"";result.secondary="P&L "+pnlSign+"₹"+Math.abs(pnl).toLocaleString("en-IN",{maximumFractionDigits:2});result.percent=(meta.stockChangePercent>0?"+":meta.stockChangePercent<0?"−":"")+Math.abs(meta.stockChangePercent).toFixed(2)+"%";if(Number.isFinite(meta.stockEntryPrice)&&Number.isFinite(meta.stockCurrentPrice))result.detail="Entry ₹"+meta.stockEntryPrice.toLocaleString("en-IN",{maximumFractionDigits:2})+" • Current ₹"+meta.stockCurrentPrice.toLocaleString("en-IN",{maximumFractionDigits:2});}return result;
}
function fillPerformanceMetric(metric,performance){metric.replaceChildren();const label=document.createElement("small");label.className="nb-post-browser-performance-label";label.textContent=performance.label;const value=document.createElement("strong");value.className="nb-post-browser-performance-value"+(performance.negative?" is-negative":"");value.textContent=performance.value;metric.append(label,value);if(performance.secondary){const secondary=document.createElement("span");secondary.className="nb-post-browser-performance-secondary";secondary.textContent=performance.secondary+"  •  "+performance.percent;metric.append(secondary);}if(performance.detail){const detail=document.createElement("span");detail.className="nb-post-browser-performance-detail";detail.textContent=performance.detail;metric.append(detail);}}
function enhance(root){
 if(!root||root.querySelector(":scope > .nb-post-browser"))return;
 let articles=Array.from(root.querySelectorAll("article.nb-post-thread"));
 if(!articles.length)return;
 const empty=root.querySelector(".posts-message");
 const shell=document.createElement("div");shell.className="nb-post-browser";
 const side=document.createElement("aside");side.className="nb-post-browser-list";side.setAttribute("aria-label","Post list");
 const heading=document.createElement("h3");heading.textContent=document.documentElement.lang==="te"?"పోస్టుల జాబితా":document.documentElement.lang==="hi"?"पोस्ट सूची":"Posts";side.append(heading);
 const filter=document.createElement("input");filter.type="search";filter.placeholder=document.documentElement.lang==="te"?"పోస్టుల పేర్లలో వెతకండి":document.documentElement.lang==="hi"?"पोस्ट खोजें":"Search posts";filter.setAttribute("aria-label",filter.placeholder);filter.style.cssText="box-sizing:border-box;width:100%;padding:9px 10px;margin:0 0 9px;border:1px solid #cbd9cf;border-radius:7px;font:inherit";side.append(filter);
 const itemsWrap=document.createElement("div");itemsWrap.className="nb-post-browser-items";side.append(itemsWrap);
 const pagination=document.createElement("nav");pagination.className="nb-post-browser-pagination";pagination.setAttribute("aria-label","Post pages");side.append(pagination);
 const reader=document.createElement("div");reader.className="nb-post-browser-reader";
 // Stories used to group older stories inside details; flatten those cards into the same selectable list.
 articles.forEach(article=>reader.append(article));
 root.replaceChildren(shell);shell.append(side,reader);
 const buttons=[];
 const pageSize=7;let currentPage=0;let selectedIndex=0;
 const isDesktop=()=>window.matchMedia("(min-width:1001px)").matches;
 const filteredIndexes=()=>buttons.map((button,index)=>({button,index})).filter(item=>!filter.value.trim()||item.button.textContent.toLocaleLowerCase().includes(filter.value.trim().toLocaleLowerCase())).map(item=>item.index);
 function renderPagination(){
  const matches=filteredIndexes(),totalPages=Math.max(1,Math.ceil(matches.length/pageSize));
  currentPage=Math.max(0,Math.min(currentPage,totalPages-1));
  if(!isDesktop()){buttons.forEach((button,index)=>{button.hidden=!matches.includes(index);});pagination.hidden=true;pagination.replaceChildren();return;}
  const start=currentPage*pageSize,shown=new Set(matches.slice(start,start+pageSize));
  buttons.forEach((button,index)=>{button.hidden=!shown.has(index);});
  pagination.replaceChildren();pagination.hidden=matches.length<=pageSize;
  if(pagination.hidden)return;
  const makePageButton=(label,page,aria)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.setAttribute("aria-label",aria);b.setAttribute("aria-current",String(page===currentPage));b.disabled=page===currentPage;b.addEventListener("click",()=>goToPage(page));return b;};
  const prev=document.createElement("button");prev.type="button";prev.textContent=document.documentElement.lang==="te"?"‹ ముందు":document.documentElement.lang==="hi"?"‹ पिछला":"‹ Prev";prev.disabled=currentPage===0;prev.setAttribute("aria-label","Previous page");prev.addEventListener("click",()=>goToPage(currentPage-1));pagination.append(prev);
  for(let page=0;page<totalPages;page++){pagination.append(makePageButton(String(page+1),page,"Page "+(page+1)));}
  const next=document.createElement("button");next.type="button";next.textContent=document.documentElement.lang==="te"?"తర్వాత ›":document.documentElement.lang==="hi"?"अगला ›":"Next ›";next.disabled=currentPage===totalPages-1;next.setAttribute("aria-label","Next page");next.addEventListener("click",()=>goToPage(currentPage+1));pagination.append(next);
 }
 function goToPage(page){
  const matches=filteredIndexes(),totalPages=Math.max(1,Math.ceil(matches.length/pageSize));
  currentPage=Math.max(0,Math.min(Number(page)||0,totalPages-1));
  const pageItems=matches.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  if(pageItems.length&&!pageItems.includes(selectedIndex))select(pageItems[0],true);else renderPagination();
 }
 function select(index,updateHash){
  if(!articles.length)return;
  index=Math.max(0,Math.min(index,articles.length-1));selectedIndex=index;
  if(isDesktop()){const position=filteredIndexes().indexOf(index);if(position>=0)currentPage=Math.floor(position/pageSize);}
  articles.forEach((article,i)=>{article.hidden=i!==index;});
  buttons.forEach((button,i)=>button.setAttribute("aria-current",i===index?"true":"false"));
  renderPagination();
  if(updateHash&&articles[index].id&&location.hash!=="#"+encodeURIComponent(articles[index].id))history.pushState(null,"",location.pathname+location.search+"#"+encodeURIComponent(articles[index].id)); // pushState so Back returns to the previous post
  if(window.matchMedia("(max-width:700px)").matches)reader.scrollIntoView({behavior:"smooth",block:"start"});
 }
 articles.forEach((article,index)=>{
  const category=root.dataset.category||location.pathname.split("/").pop().replace(/\.html?$/,"");const meta=labelFor(article,category),button=document.createElement("button");button.type="button";button.className="nb-post-browser-item";
  const thumb=document.createElement("span");thumb.className="nb-post-browser-thumb";thumb.setAttribute("aria-hidden","true");
  const sourceImage=article.querySelector(".nb-original-entry .post-body img,.post-body img,img");
  if(sourceImage&&(sourceImage.currentSrc||sourceImage.src)){const image=document.createElement("img");image.src=sourceImage.currentSrc||sourceImage.src;image.alt="";image.loading="lazy";image.decoding="async";thumb.append(image);}else{thumb.textContent=meta.title.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join("").toUpperCase()||"NB";}
  button.append(thumb);
  const copy=document.createElement("span");copy.className="nb-post-browser-item-copy";
  const titleLine=document.createElement("span");titleLine.dataset.postTitleLine="true";titleLine.style.cssText="display:flex;align-items:center;flex-wrap:wrap;gap:6px";const title=document.createElement("span");title.textContent=meta.title;titleLine.append(title);copy.append(titleLine);const statusMap={active:{label:document.documentElement.lang==="hi"?"सक्रिय / जारी":document.documentElement.lang==="te"?"యాక్టివ్ / కొనసాగుతోంది":"ACTIVE / RUNNING",border:"#16834a",bg:"#e8f5ec"},target_hit_closed:{label:document.documentElement.lang==="hi"?"लक्ष्य प्राप्त • ट्रेड बंद":document.documentElement.lang==="te"?"టార్గెట్ చేరింది • ట్రేడ్ ముగిసింది":"TARGET HIT & TRADE CLOSED",border:"#d69a19",bg:"#fff4d6"},stop_loss:{label:document.documentElement.lang==="hi"?"स्टॉप लॉस":document.documentElement.lang==="te"?"స్టాప్ లాస్":"STOP LOSS",border:"#d34b4b",bg:"#fdeaea"},trade_closed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},completed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},educational_chart:{label:document.documentElement.lang==="hi"?"शैक्षिक चार्ट":document.documentElement.lang==="te"?"విద్యా చార్ట్":"EDUCATIONAL CHART",border:"#477fc4",bg:"#dceafe"},market_view:{label:document.documentElement.lang==="hi"?"बाज़ार का नज़रिया":document.documentElement.lang==="te"?"మార్కెట్ వీక్షణ":"MARKET VIEW",border:"#8060b5",bg:"#e8defa"}};const status=statusMap[meta.tradeStatus];if(status){button.style.borderColor=status.border;button.style.borderLeft="5px solid "+status.border;button.style.background=status.bg;const chip=document.createElement("span");chip.dataset.tradeStatusChip="true";chip.textContent=status.label;chip.style.cssText="display:inline-block;padding:3px 7px;border-radius:12px;background:"+status.border+";color:#fff;font-size:.68rem;font-weight:800;white-space:normal";titleLine.append(chip);}const performance=formatPerformance(meta);if(performance){const metric=document.createElement("span");metric.className="nb-post-browser-performance";metric.dataset.tradePerformance="true";fillPerformanceMetric(metric,performance);copy.append(metric);}
  const date=document.createElement("small");date.dataset.postDate="true";date.textContent=meta.date;date.hidden=!meta.date;copy.append(date);const tradeDates=document.createElement("span");tradeDates.dataset.tradeDatesSummary="true";tradeDates.style.cssText="display:grid;gap:3px;margin-top:5px;color:#46564c;font-size:.76rem;font-weight:500";meta.tradeDates.forEach(value=>{const line=document.createElement("small");line.textContent=value;line.style.cssText="display:block;color:#46564c;font-size:.76rem";tradeDates.append(line);});tradeDates.hidden=!meta.tradeDates.length;copy.append(tradeDates);button.append(copy);
  button.addEventListener("click",()=>select(index,true));itemsWrap.append(button);buttons.push(button);
 });
 // Post timestamps may be populated just after the browser list is built.
 // Keep each sidebar date synchronized with its article instead of taking a one-time snapshot.
 const syncPostDates=()=>articles.forEach((article,index)=>{
  const category=root.dataset.category||location.pathname.split("/").pop().replace(/\.html?$/,"");const meta=labelFor(article,category),button=buttons[index];if(!button)return;const date=button.querySelector("[data-post-date]");if(date){date.textContent=meta.date;date.hidden=!meta.date;}let tradeDates=button.querySelector("[data-trade-dates-summary]");if(!tradeDates){tradeDates=document.createElement("span");tradeDates.dataset.tradeDatesSummary="true";tradeDates.style.cssText="display:grid;gap:3px;margin-top:5px;color:#46564c;font-size:.76rem;font-weight:500";(button.querySelector(".nb-post-browser-item-copy")||button).append(tradeDates);}tradeDates.replaceChildren();meta.tradeDates.forEach(value=>{const line=document.createElement("small");line.textContent=value;line.style.cssText="display:block;color:#46564c;font-size:.76rem";tradeDates.append(line);});tradeDates.hidden=!meta.tradeDates.length;let metric=button.querySelector("[data-trade-performance]");const performance=formatPerformance(meta);if(performance){if(!metric){metric=document.createElement("span");metric.className="nb-post-browser-performance";metric.dataset.tradePerformance="true";}const copy=button.querySelector(".nb-post-browser-item-copy");if(copy&&metric.parentElement!==copy)copy.append(metric);fillPerformanceMetric(metric,performance);}else if(metric)metric.remove();const statusMap={active:{label:document.documentElement.lang==="hi"?"सक्रिय / जारी":document.documentElement.lang==="te"?"యాక్టివ్ / కొనసాగుతోంది":"ACTIVE / RUNNING",border:"#16834a",bg:"#e8f5ec"},target_hit_closed:{label:document.documentElement.lang==="hi"?"लक्ष्य प्राप्त • ट्रेड बंद":document.documentElement.lang==="te"?"టార్గెట్ చేరింది • ట్రేడ్ ముగిసింది":"TARGET HIT & TRADE CLOSED",border:"#d69a19",bg:"#fff4d6"},stop_loss:{label:document.documentElement.lang==="hi"?"स्टॉप लॉस":document.documentElement.lang==="te"?"స్టాప్ లాస్":"STOP LOSS",border:"#d34b4b",bg:"#fdeaea"},trade_closed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},completed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",border:"#737d86",bg:"#e1e4e8"},educational_chart:{label:document.documentElement.lang==="hi"?"शैक्षिक चार्ट":document.documentElement.lang==="te"?"విద్యా చార్ట్":"EDUCATIONAL CHART",border:"#477fc4",bg:"#dceafe"},market_view:{label:document.documentElement.lang==="hi"?"बाज़ार का नज़रिया":document.documentElement.lang==="te"?"మార్కెట్ వీక్షణ":"MARKET VIEW",border:"#8060b5",bg:"#e8defa"}};const status=statusMap[meta.tradeStatus];let chip=button.querySelector("[data-trade-status-chip]");if(status){button.style.borderColor=status.border;button.style.borderLeft="5px solid "+status.border;button.style.background=status.bg;if(!chip){chip=document.createElement("span");chip.dataset.tradeStatusChip="true";chip.style.cssText="display:inline-block;padding:3px 7px;border-radius:12px;color:#fff;font-size:.68rem;font-weight:800;white-space:normal";const titleLine=button.querySelector("[data-post-title-line]");(titleLine||button).append(chip);}chip.textContent=status.label;chip.style.background=status.border;}else if(chip){chip.remove();button.style.borderColor="transparent";button.style.borderLeft="1px solid transparent";button.style.background="#fff";}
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
 filter.addEventListener("input",()=>{currentPage=0;const matches=filteredIndexes();if(isDesktop()&&matches.length&&!matches.includes(selectedIndex))select(matches[0],false);else renderPagination();});
 const layoutQuery=window.matchMedia("(min-width:1001px)");if(layoutQuery.addEventListener)layoutQuery.addEventListener("change",renderPagination);else if(layoutQuery.addListener)layoutQuery.addListener(renderPagination);
 new MutationObserver(renderPagination).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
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
  const itemsWrap=document.createElement("div");itemsWrap.className="nb-post-browser-news-items";side.append(itemsWrap);
  const reader=document.createElement("article");reader.className="news-reader-card nb-post-browser-reader";reader.innerHTML="<p>"+(document.documentElement.lang==="te"?"వార్తను ఎంచుకోండి":document.documentElement.lang==="hi"?"समाचार लेख चुनें":"Select a news article")+"</p>";
  const buttons=[];let selectedNewsIndex=0;
  const choose=async(index,push=false)=>{selectedNewsIndex=index;
   buttons.forEach((b,i)=>b.setAttribute("aria-current",i===index?"true":"false"));
   reader.replaceChildren();const loading=document.createElement("p");loading.textContent=document.documentElement.lang==="te"?"వార్త లోడ్ అవుతోంది…":document.documentElement.lang==="hi"?"लेख लोड हो रहा है…":"Loading article…";reader.append(loading);
   try{
    const r=await fetch(API+"/posts/"+encodeURIComponent(newsPosts[index].slug)+"?lang="+encodeURIComponent(document.documentElement.lang||"en"));const data=await r.json();if(!r.ok||!data.post)throw new Error();
    const post=data.post,followups=data.followups||[],lang=document.documentElement.lang||"en";newsRecords.set(post.slug,post);refreshNewsLabels();
    const h=document.createElement("h2");h.textContent=(lang==="hi"&&post.title_hi)||(lang==="te"&&post.title_te)||post.title||newsPosts[index].title;
    const meta=document.createElement("small");const cleanDate=String(newsPosts[index].date||"").replace(/^(?:Published|प्रकाशित|ప్రచురణ):\s*/i,"");meta.textContent=(lang==="te"?"ప్రచురణ: ":lang==="hi"?"प्रकाशित: ":"Published: ")+cleanDate;
    const body=document.createElement("div");body.className="news-reader-body";
    const addText=(source)=>String(source||"").split(/\r?\n/).filter(x=>x.trim()).forEach(line=>{const p=document.createElement("p");p.textContent=line;body.append(p);});
    addText((lang==="hi"&&post.body_hi)||(lang==="te"&&post.body_te)||post.body);
    followups.forEach(f=>{const fh=document.createElement("h3");fh.textContent=(lang==="hi"&&f.title_hi)||(lang==="te"&&f.title_te)||f.title||"Follow-up";body.append(fh);addText((lang==="hi"&&f.body_hi)||(lang==="te"&&f.body_te)||f.body);});
    reader.replaceChildren(h,meta,body);
    if(push&&location.hash!=="#"+encodeURIComponent(post.slug))history.pushState(null,"",location.pathname+location.search+"#"+encodeURIComponent(post.slug));
   }catch{reader.textContent=document.documentElement.lang==="te"?"ఈ వార్తను లోడ్ చేయలేకపోయాం.":document.documentElement.lang==="hi"?"यह समाचार लेख लोड नहीं हो सका। कृपया फिर प्रयास करें।":"This article could not be loaded. Please try again.";}
  };
  newsPosts.forEach((post,index)=>{const b=document.createElement("button");b.type="button";b.className="nb-post-browser-item";b.dataset.slug=post.slug;const t=document.createElement("span");t.textContent=post.title;const d=document.createElement("small");d.textContent=post.date;b.append(t,d);b.addEventListener("click",()=>choose(index,true));itemsWrap.append(b);buttons.push(b);});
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