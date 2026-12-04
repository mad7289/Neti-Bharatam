(function(){
const root=document.getElementById("categoryPosts");if(!root)return;
const category=root.dataset.category;
const listLayout=document.createElement("div");listLayout.className="nb-market-layout";listLayout.style.cssText="display:grid;grid-template-columns:minmax(240px,30%) minmax(0,1fr);gap:18px;align-items:start";
const listPanel=document.createElement("aside");listPanel.style.cssText="position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto;padding:14px;border:1px solid #dce7e0;border-radius:12px;background:#f7faf8";
const listHeading=document.createElement("h3");listHeading.textContent="Posts";listHeading.style.cssText="margin:0 0 10px;color:#245b3d;font-size:1.05rem";
const listSearch=document.createElement("input");listSearch.type="search";listSearch.placeholder="Search posts";listSearch.setAttribute("aria-label","Search posts");listSearch.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd8d0;border-radius:8px;font:inherit;margin-bottom:10px";
const listItems=document.createElement("div");listItems.style.cssText="display:grid;gap:7px";listPanel.append(listHeading,listSearch,listItems);root.parentNode.insertBefore(listLayout,root);listLayout.append(listPanel,root);root.style.minWidth="0";if(!["nifty","stocks","sensex","bank-nifty","bitcoin","gold"].includes(category)){listPanel.hidden=true;listLayout.style.display="block";}
listSearch.addEventListener("input",()=>{const q=listSearch.value.trim().toLocaleLowerCase();listItems.querySelectorAll("[data-post-title]").forEach(item=>{item.hidden=!item.dataset.postTitle.includes(q);});});
function renderMarketPostList(posts){listItems.replaceChildren();const statuses={active:{label:"ACTIVE / RUNNING",color:"#176536",bg:"#e8f5ec",border:"#16834a"},target_hit:{label:"TARGET HIT",color:"#855600",bg:"#fff4d6",border:"#d69a19"},stop_loss:{label:"STOP LOSS",color:"#a12e2e",bg:"#fdeaea",border:"#d34b4b"},completed:{label:"COMPLETED",color:"#475569",bg:"#eef1f4",border:"#64748b"}};const byId=new Map(posts.map(p=>[String(p.id),p]));const roots=posts.filter(p=>!p.parent_post_id||!byId.has(String(p.parent_post_id)));const when=p=>Date.parse(String(p.updated_at||p.created_at||"").replace(" ","T")+"Z")||0;roots.sort((a,b)=>when(b)-when(a));roots.forEach(post=>{const button=document.createElement("button");button.type="button";button.dataset.postTitle=String(post.title||"").toLocaleLowerCase();button.style.cssText="width:100%;text-align:left;padding:10px;border:1px solid #e2e9e4;border-radius:8px;background:#fff;color:#26382e;font:inherit;cursor:pointer";const title=document.createElement("strong");title.textContent=post.title||"Untitled post";title.style.cssText="display:block;font-size:.92rem;line-height:1.35";button.append(title);const status=statuses[String(post.trade_status||"").toLowerCase()];if(status){button.style.borderColor=status.border;button.style.borderLeft="5px solid "+status.border;button.style.background=status.bg;const badge=document.createElement("span");badge.textContent=status.label;badge.style.cssText="display:inline-block;margin-top:7px;padding:3px 7px;border-radius:12px;background:"+status.border+";color:#fff;font-size:.68rem;font-weight:800";button.append(badge);}const date=document.createElement("small");date.textContent=post.created_at?new Date(String(post.created_at).replace(" ","T")+"Z").toLocaleDateString():"";date.style.cssText="display:block;margin-top:5px;color:#718078;font-size:.72rem";button.append(date);button.addEventListener("click",()=>{const target=document.getElementById(post.slug);if(target)target.scrollIntoView({behavior:"smooth",block:"start"});});listItems.append(button);});if(!roots.length){const empty=document.createElement("p");empty.textContent="No posts yet.";listItems.append(empty);}}
new MutationObserver(()=>{const te=document.documentElement.lang==="te";listHeading.textContent=te?"పోస్టులు":"Posts";listSearch.placeholder=te?"పోస్టులను వెతకండి":"Search posts";}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
const API_BASE="https://netibharatam-api.vmadhu430.workers.dev";
const searchBar=document.createElement("section");searchBar.className="nb-site-search";searchBar.style.cssText="margin:0 0 18px;padding:12px;background:#f4f8f5;border:1px solid #dce7e0;border-radius:10px";
const searchLabel=document.createElement("label");searchLabel.textContent=document.documentElement.lang==="te"?"వెబ్‌సైట్‌లో పోస్టులు వెతకండి":"Search all NetiBharatam posts";searchLabel.style.cssText="display:block;font-weight:700;margin-bottom:7px";
const searchInput=document.createElement("input");searchInput.type="search";searchInput.placeholder=document.documentElement.lang==="te"?"పోస్ట్ పేరు లేదా విషయం టైప్ చేయండి":"Search titles and post content";searchInput.setAttribute("aria-label",searchLabel.textContent);searchInput.style.cssText="width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #b9cbbf;border-radius:7px;font:inherit";
const readerTools=document.createElement("div");readerTools.style.cssText="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap";
const readerLabel=document.createElement("span");readerLabel.textContent=document.documentElement.lang==="te"?"అక్షరాల పరిమాణం:":"Text size:";readerLabel.style.cssText="font-size:.9rem;color:#52635a";
let readerScale=100;try{readerScale=Math.max(90,Math.min(130,Number(localStorage.getItem("nb_reader_text_scale"))||100));}catch{}
root.style.fontSize=readerScale+"%";
function changeReaderScale(delta){readerScale=Math.max(90,Math.min(130,readerScale+delta));root.style.fontSize=readerScale+"%";try{localStorage.setItem("nb_reader_text_scale",String(readerScale));}catch{}}
const smaller=document.createElement("button");smaller.type="button";smaller.textContent="A−";smaller.setAttribute("aria-label","Decrease text size");smaller.style.cssText="min-width:42px;min-height:38px;border:1px solid #b9cbbf;border-radius:6px;background:#fff;color:#17613b;font-weight:700;cursor:pointer";smaller.addEventListener("click",()=>changeReaderScale(-10));
const larger=document.createElement("button");larger.type="button";larger.textContent="A+";larger.setAttribute("aria-label","Increase text size");larger.style.cssText=smaller.style.cssText;larger.addEventListener("click",()=>changeReaderScale(10));
readerTools.append(readerLabel,smaller,larger);
const searchResults=document.createElement("div");searchResults.setAttribute("aria-live","polite");searchResults.style.cssText="display:grid;gap:6px;margin-top:8px";
searchBar.append(searchLabel,searchInput,readerTools,searchResults);listLayout.parentNode.insertBefore(searchBar,listLayout);
new MutationObserver(()=>{const te=document.documentElement.lang==="te";searchLabel.textContent=te?"వెబ్‌సైట్‌లో పోస్టులు వెతకండి":"Search all NetiBharatam posts";searchInput.placeholder=te?"పోస్ట్ పేరు లేదా విషయం టైప్ చేయండి":"Search titles and post content";searchInput.setAttribute("aria-label",searchLabel.textContent);readerLabel.textContent=te?"అక్షరాల పరిమాణం:":"Text size:";smaller.setAttribute("aria-label",te?"అక్షరాల పరిమాణం తగ్గించండి":"Decrease text size");larger.setAttribute("aria-label",te?"అక్షరాల పరిమాణం పెంచండి":"Increase text size");}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
let allPostsCache=null;
async function searchAllPosts(term){if(!allPostsCache){const response=await fetch(API_BASE+"/posts",{cache:"no-store"});if(!response.ok)throw new Error("Search unavailable");const data=await response.json();allPostsCache=Array.isArray(data.posts)?data.posts:[];}const q=term.trim().toLocaleLowerCase();return allPostsCache.filter(p=>(String(p.title||"")+" "+String(p.body||"")).toLocaleLowerCase().includes(q)).slice(0,30);}
let searchDelay=0;
searchInput.addEventListener("input",()=>{clearTimeout(searchDelay);searchDelay=setTimeout(async()=>{const term=searchInput.value.trim();searchResults.replaceChildren();if(term.length<2)return;const loading=document.createElement("p");loading.textContent=document.documentElement.lang==="te"?"వెతుకుతున్నాం...":"Searching…";searchResults.append(loading);try{const matches=await searchAllPosts(term);searchResults.replaceChildren();if(!matches.length){const empty=document.createElement("p");empty.textContent=document.documentElement.lang==="te"?"సరిపోలిన పోస్టులు లేవు.":"No matching posts found.";searchResults.append(empty);return;}matches.forEach(post=>{const link=document.createElement("a");const pages={"nifty":"nifty.html","stocks":"stocks.html","sensex":"sensex.html","bank-nifty":"bank-nifty.html","stories":"stories.html","career-guidance":"career-guidance.html","bitcoin":"bitcoin.html","gold":"gold.html"};link.href=post.category==="news"?"news-article.html?slug="+encodeURIComponent(post.slug):(pages[post.category]||"index.html")+"#"+encodeURIComponent(post.slug);link.textContent=localizedStoryText(post.title||"Update")+" · "+post.category;link.style.cssText="display:block;padding:8px 10px;background:#fff;border-radius:6px;color:#17613b;text-decoration:none";searchResults.append(link);});}catch{searchResults.textContent=document.documentElement.lang==="te"?"వెతకడం సాధ్యం కాలేదు. మళ్లీ ప్రయత్నించండి.":"Search is temporarily unavailable. Please try again."; }},220);});
function enableImageLightbox(img,groupRoot){
 img.classList.add("nb-lightbox-enabled");img.style.cursor="zoom-in";img.tabIndex=0;img.setAttribute("role","button");img.setAttribute("aria-label",(img.alt||"Image")+" — open full size");
 function open(){
  let overlay=document.getElementById("nb-image-lightbox");
  if(!overlay){
   overlay=document.createElement("div");overlay.id="nb-image-lightbox";
   overlay.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.96);display:none;align-items:center;justify-content:center;overflow:hidden;padding:62px 28px 112px;box-sizing:border-box;touch-action:none";
   overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Image gallery");
   const full=document.createElement("img");full.id="nb-lightbox-image";full.draggable=false;full.style.cssText="max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;border-radius:6px;box-shadow:0 8px 40px rgba(0,0,0,.45);transform-origin:center center;transform:translate(0px,0px) scale(1);cursor:default;user-select:none;touch-action:none";
   const makeButton=(label,aria,css)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.setAttribute("aria-label",aria);b.style.cssText=css;return b;};
   const close=makeButton("×","Close image","position:absolute;top:12px;right:18px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;color:#111;font-size:32px;line-height:1;cursor:pointer;z-index:5");
   const navCss="min-width:42px;height:40px;border:1px solid rgba(255,255,255,.65);border-radius:9px;background:#fff;color:#111;font-size:27px;font-weight:700;line-height:1;cursor:pointer;touch-action:manipulation;";
   const prev=makeButton("‹","Previous image",navCss),next=makeButton("›","Next image",navCss);
   const counter=document.createElement("div");counter.id="nb-lightbox-counter";counter.style.cssText="position:absolute;top:18px;left:50%;transform:translateX(-50%);color:#fff;background:rgba(0,0,0,.65);padding:7px 12px;border-radius:20px;font:13px Arial,sans-serif";
   const controls=document.createElement("div");controls.style.cssText="position:absolute;bottom:38px;left:50%;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;padding:8px 10px;max-width:calc(100vw - 20px);border-radius:16px;background:rgba(25,25,25,.92);z-index:25";
   const zoomCss="min-width:42px;height:40px;border:1px solid rgba(255,255,255,.65);border-radius:9px;background:#fff;color:#111;font-size:24px;font-weight:700;line-height:1;cursor:pointer";
   const zoomOut=makeButton("−","Zoom out",zoomCss),zoomIn=makeButton("+","Zoom in",zoomCss),reset=makeButton("↺","Reset zoom","height:40px;padding:0 12px;border:1px solid rgba(255,255,255,.65);border-radius:9px;background:#fff;color:#111;font-size:15px;font-weight:700;cursor:pointer");
   const hint=document.createElement("div");hint.id="nb-lightbox-hint";hint.textContent=document.documentElement.lang==="te"?"రెండు వేళ్లతో జూమ్ చేయండి • ఎడమకు స్వైప్: తర్వాతి చిత్రం • కుడికి స్వైప్: ముందు చిత్రం":"Pinch to zoom • Swipe left: next image • Swipe right: previous image";hint.style.cssText="position:absolute;bottom:10px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 24px);color:#fff;background:rgba(0,0,0,.72);padding:6px 10px;border-radius:15px;font:12px/1.35 Arial,sans-serif;text-align:center;pointer-events:none";
   const state={items:[],index:0};
   function applyZoom(scale){scale=Math.min(6,Math.max(1,scale));full.dataset.scale=String(scale);if(scale===1){full.dataset.x="0";full.dataset.y="0";}full.style.transform="translate("+Number(full.dataset.x||0)+"px,"+Number(full.dataset.y||0)+"px) scale("+scale+")";full.style.cursor=scale>1?"grab":"default";}
   function show(index){if(!state.items.length)return;state.index=(index+state.items.length)%state.items.length;const item=state.items[state.index];full.src=item.currentSrc||item.src;full.alt=item.alt||"";full.dataset.x="0";full.dataset.y="0";applyZoom(1);counter.textContent=(state.index+1)+" / "+state.items.length;prev.disabled=next.disabled=state.items.length<2;prev.style.opacity=next.style.opacity=state.items.length>1?"1":".4";}
   overlay._nbState=state;overlay._nbShow=show;
   full.addEventListener("dblclick",e=>{e.preventDefault();applyZoom(1);});
    close.addEventListener("click",closeLightbox);prev.addEventListener("click",()=>show(state.index-1));next.addEventListener("click",()=>show(state.index+1));zoomIn.addEventListener("click",()=>applyZoom(Number(full.dataset.scale||1)*1.25));zoomOut.addEventListener("click",()=>applyZoom(Number(full.dataset.scale||1)/1.25));reset.addEventListener("click",()=>applyZoom(1));
   overlay.addEventListener("click",e=>{if(e.target===overlay)closeLightbox();});
   overlay.addEventListener("wheel",e=>{if(overlay.style.display==="none")return;e.preventDefault();applyZoom(Number(full.dataset.scale||1)*(e.deltaY<0?1.15:1/1.15));},{passive:false});
   const pointers=new Map();let gesture=null;
   const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
   full.addEventListener("pointerdown",e=>{if(e.pointerType==="touch")return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});full.setPointerCapture(e.pointerId);if(pointers.size===1){gesture={type:"single",startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),scale:Number(full.dataset.scale||1)};}else if(pointers.size===2){const p=[...pointers.values()];gesture={type:"pinch",startDistance:distance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};}});
   full.addEventListener("pointermove",e=>{if(e.pointerType==="touch")return;if(!pointers.has(e.pointerId)||!gesture)return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size>=2){const p=[...pointers.values()];if(gesture.type!=="pinch")gesture={type:"pinch",startDistance:distance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};const d=distance(p[0],p[1]);if(gesture.startDistance>0)applyZoom(gesture.startScale*d/gesture.startDistance);return;}if(gesture.type==="single"&&gesture.scale>1){const x=gesture.baseX+e.clientX-gesture.startX,y=gesture.baseY+e.clientY-gesture.startY;full.dataset.x=String(x);full.dataset.y=String(y);full.style.transform="translate("+x+"px,"+y+"px) scale("+Number(full.dataset.scale||1)+")";}else if(gesture.type==="single"){gesture.lastX=e.clientX;gesture.lastY=e.clientY;}});
   const stopPointer=e=>{if(e.pointerType==="touch")return;const p=pointers.get(e.pointerId);pointers.delete(e.pointerId);if(p&&gesture&&gesture.type==="single"&&gesture.scale===1&&pointers.size===0){const dx=e.clientX-gesture.startX,dy=e.clientY-gesture.startY;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2&&state.items.length>1)show(state.index+(dx<0?1:-1));}if(pointers.size===1){const remaining=[...pointers.values()][0];gesture={type:"single",startX:remaining.x,startY:remaining.y,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),scale:Number(full.dataset.scale||1)};}else if(!pointers.size){gesture=null;}};
   full.addEventListener("pointerup",stopPointer);full.addEventListener("pointercancel",stopPointer);
   const activeTouches=new Map();let touchGesture=null;
   const touchDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
   overlay.addEventListener("pointerdown",e=>{
    if(e.pointerType!=="touch"||e.target.closest("button"))return;
    e.preventDefault();
    try{overlay.setPointerCapture(e.pointerId);}catch{}
    activeTouches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(activeTouches.size===1){
     touchGesture={mode:"single",startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),startScale:Number(full.dataset.scale||1)};
    }else if(activeTouches.size===2){
     const p=[...activeTouches.values()];
     touchGesture={mode:"pinch",startDistance:touchDistance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};
    }
   });
   overlay.addEventListener("pointermove",e=>{
    if(e.pointerType!=="touch"||!activeTouches.has(e.pointerId))return;
    e.preventDefault();
    activeTouches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(activeTouches.size>=2){
     const p=[...activeTouches.values()];
     if(touchGesture?.mode!=="pinch")touchGesture={mode:"pinch",startDistance:touchDistance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};
     const d=touchDistance(p[0],p[1]);
     if(touchGesture.startDistance>0)applyZoom(touchGesture.startScale*d/touchGesture.startDistance);
    }else if(touchGesture?.mode==="single"){
     const t=[...activeTouches.values()][0];
     if(Number(full.dataset.scale||1)>1){
      const x=touchGesture.baseX+t.x-touchGesture.startX,y=touchGesture.baseY+t.y-touchGesture.startY;
      full.dataset.x=String(x);full.dataset.y=String(y);
      full.style.transform="translate("+x+"px,"+y+"px) scale("+Number(full.dataset.scale||1)+")";
     }
     touchGesture.lastX=t.x;touchGesture.lastY=t.y;
    }
   });
   const finishTouch=e=>{
    if(e.pointerType!=="touch"||!activeTouches.has(e.pointerId))return;
    const before=[...activeTouches.values()];
    const start=touchGesture;
    activeTouches.delete(e.pointerId);
    if(start?.mode==="single"&&before.length===1&&start.startScale===1&&Number(full.dataset.scale||1)===1&&state.items.length>1){
     const dx=e.clientX-start.startX,dy=e.clientY-start.startY;
     if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.15)show(state.index+(dx<0?1:-1));
    }
    if(activeTouches.size===1){
     const p=[...activeTouches.values()][0];
     touchGesture={mode:"single",startX:p.x,startY:p.y,lastX:p.x,lastY:p.y,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),startScale:Number(full.dataset.scale||1)};
    }else if(activeTouches.size===0){touchGesture=null;}
   };
   overlay.addEventListener("pointerup",finishTouch);
   overlay.addEventListener("pointercancel",e=>{if(e.pointerType==="touch"){activeTouches.delete(e.pointerId);if(!activeTouches.size)touchGesture=null;}});
   controls.append(prev,zoomOut,zoomIn,reset,next);overlay.append(full,close,counter,controls,hint);
   const mobileStyle=document.createElement("style");mobileStyle.textContent="@media(max-width:600px){#nb-image-lightbox{padding:58px 8px 108px!important}#nb-image-lightbox #nb-lightbox-image{max-width:100%;max-height:100%}#nb-image-lightbox #nb-lightbox-hint{bottom:5px;font-size:10px}#nb-image-lightbox #nb-lightbox-counter{top:13px}}";overlay.append(mobileStyle);document.body.append(overlay);
  }
  const images=Array.from((groupRoot||img.parentElement).querySelectorAll("img.nb-lightbox-enabled"));if(!images.includes(img))images.unshift(img);
  overlay._nbState.items=images;overlay._nbShow(images.indexOf(img));overlay.style.display="flex";document.body.style.overflow="hidden";overlay.querySelector("button[aria-label='Close image']").focus();
 }
 function closeLightbox(){const overlay=document.getElementById("nb-image-lightbox");if(overlay){overlay.style.display="none";document.body.style.overflow="";}img.focus();}
 img.addEventListener("click",open);img.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open();}});
 if(!window.__nbLightboxKeys){window.__nbLightboxKeys=true;document.addEventListener("keydown",e=>{const overlay=document.getElementById("nb-image-lightbox");if(!overlay||overlay.style.display==="none")return;if(e.key==="Escape"){overlay.style.display="none";document.body.style.overflow="";}else if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();overlay._nbShow(overlay._nbState.index+(e.key==="ArrowRight"?1:-1));}else if(e.key==="+"||e.key==="="){e.preventDefault();const z=overlay.querySelector("#nb-lightbox-image"),s=Number(z.dataset.scale||1);z.dataset.scale=String(Math.min(6,s*1.25));z.style.transform="translate("+Number(z.dataset.x||0)+"px,"+Number(z.dataset.y||0)+"px) scale("+z.dataset.scale+")";}else if(e.key==="-"){e.preventDefault();const z=overlay.querySelector("#nb-lightbox-image"),s=Math.max(1,Number(z.dataset.scale||1)/1.25);z.dataset.scale=String(s);if(s===1){z.dataset.x="0";z.dataset.y="0";}z.style.transform="translate("+Number(z.dataset.x||0)+"px,"+Number(z.dataset.y||0)+"px) scale("+s+")";}});}
}


const COMMENTS_API="https://netibharatam-api.vmadhu430.workers.dev/comments";
function addCommentsSection(article,post){
 const section=document.createElement("section");section.className="nb-comments";section.style.cssText="margin-top:20px;padding-top:14px;border-top:1px solid #d9e2dc";
 const heading=document.createElement("h4");heading.style.cssText="margin:0 0 12px;font-size:1.05rem";
 const count=document.createElement("span");count.style.cssText="font-weight:400;font-size:.9em;margin-left:6px;color:#64746b";
 heading.append(document.createTextNode(document.documentElement.lang==="te"?"వ్యాఖ్యలు":"Comments "),count);
 const list=document.createElement("div");list.className="nb-comment-list";
 const form=document.createElement("form");form.style.cssText="display:grid;gap:9px;margin-top:14px";
 if(!document.getElementById("nb-comment-form-styles")){const style=document.createElement("style");style.id="nb-comment-form-styles";style.textContent=".nb-comment-fields{display:flex;gap:8px;align-items:stretch}.nb-comment-fields input{flex:0 0 30%;min-width:0}.nb-comment-fields textarea{flex:1;min-width:0;resize:vertical}@media(max-width:600px){.nb-comment-fields{flex-direction:column}.nb-comment-fields input,.nb-comment-fields textarea{width:100%;box-sizing:border-box}}.nb-emoji{border:1px solid #d6e2d9;background:#fff;border-radius:6px;padding:5px 8px;cursor:pointer;font-size:18px}";
 document.head.append(style);}
 const honeypot=document.createElement("input");honeypot.type="text";honeypot.name="website";honeypot.tabIndex=-1;honeypot.autocomplete="off";honeypot.setAttribute("aria-hidden","true");honeypot.style.cssText="position:absolute;left:-10000px;width:1px;height:1px;opacity:0";
 const name=document.createElement("input");name.type="text";name.maxLength=60;name.required=true;name.autocomplete="name";name.placeholder=document.documentElement.lang==="te"?"మీ పేరు":"Your name";name.setAttribute("aria-label",name.placeholder);name.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #bdcec2;border-radius:7px;font:inherit";
 const message=document.createElement("textarea");message.maxLength=2000;message.required=true;message.rows=1;message.placeholder=document.documentElement.lang==="te"?"మీ వ్యాఖ్య రాయండి...":"Write your comment...";message.setAttribute("aria-label",message.placeholder);message.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #bdcec2;border-radius:7px;font:inherit;min-height:42px";
 const fields=document.createElement("div");fields.className="nb-comment-fields";fields.append(name,message);
 const emojiRow=document.createElement("div");emojiRow.style.cssText="display:flex;gap:5px;flex-wrap:wrap;align-items:center";
 const emojiLabel=document.createElement("small");emojiLabel.textContent=document.documentElement.lang==="te"?"ఎమోజీలు:":"Emoji:";emojiLabel.style.cssText="color:#64746b;margin-right:3px";emojiRow.append(emojiLabel);
 ["😀","😂","😍","❤️","👍","🙏","🎉","🔥","👏","🤔","😢","😊"].forEach(emoji=>{const b=document.createElement("button");b.type="button";b.className="nb-emoji";b.textContent=emoji;b.title="Add "+emoji;b.setAttribute("aria-label","Add emoji "+emoji);b.addEventListener("click",()=>{const start=message.selectionStart??message.value.length,end=message.selectionEnd??message.value.length;message.value=message.value.slice(0,start)+emoji+message.value.slice(end);message.focus();message.selectionStart=message.selectionEnd=start+emoji.length;});emojiRow.append(b);});
 const submit=document.createElement("button");submit.type="submit";submit.textContent=document.documentElement.lang==="te"?"వ్యాఖ్య పంపండి":"Post comment";submit.style.cssText="justify-self:start;padding:9px 16px;border:0;border-radius:7px;background:#176b45;color:white;font:inherit;font-weight:600;cursor:pointer";
 const status=document.createElement("p");status.setAttribute("aria-live","polite");status.style.cssText="margin:2px 0 0;font-size:.92rem";
 form.append(honeypot,fields,emojiRow,submit,status);section.append(heading,list,form);article.append(section);
 const langObserver=new MutationObserver(()=>{const te=document.documentElement.lang==="te";heading.firstChild.textContent=te?"వ్యాఖ్యలు ":"Comments ";name.placeholder=te?"మీ పేరు":"Your name";name.setAttribute("aria-label",name.placeholder);message.placeholder=te?"మీ వ్యాఖ్య రాయండి...":"Write your comment...";message.setAttribute("aria-label",message.placeholder);submit.textContent=te?"వ్యాఖ్య పంపండి":"Post comment";emojiLabel.textContent=te?"ఎమోజీలు:":"Emoji:";});
 langObserver.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
 async function loadComments(){
  try{
   const r=await fetch(COMMENTS_API+"?post="+encodeURIComponent(post.slug));if(!r.ok)throw new Error();const data=await r.json();const comments=data.comments||[];list.replaceChildren();count.textContent="("+comments.length+")";
   if(!comments.length){const empty=document.createElement("p");empty.textContent=document.documentElement.lang==="te"?"ఇంకా ఆమోదించిన వ్యాఖ్యలు లేవు.":"No approved comments yet.";empty.style.color="#64746b";list.append(empty);}
   const childrenByParent=new Map();
   comments.forEach(comment=>{const parentId=Number(comment.parent_comment_id)||0;if(parentId){if(!childrenByParent.has(parentId))childrenByParent.set(parentId,[]);childrenByParent.get(parentId).push(comment);}});
   function renderComment(c,depth=0){
    const item=document.createElement("div");item.style.cssText="padding:10px 12px;margin:8px 0 8px "+(depth?Math.min(depth*18,54):0)+"px;background:"+(depth?"#fbfdfb":"#f6f9f7")+";border-radius:7px;border-left:"+(depth?"3px solid #b6cbbd":"0");
    const who=document.createElement("strong");who.textContent=c.visitor_name;
    const text=document.createElement("p");text.textContent=c.comment_text;text.style.cssText="margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere";
    const date=document.createElement("small");date.textContent=c.created_at?new Date(c.created_at.replace(" ","T")+"Z").toLocaleString():"";date.style.color="#718078";item.append(who,text,date);
    if(c.admin_reply){
     const replyBox=document.createElement("div");replyBox.style.cssText="margin:10px 0 0 12px;padding:10px 12px;border-left:3px solid #176b45;background:#edf5ef;border-radius:5px";
     const label=document.createElement("strong");label.textContent=document.documentElement.lang==="te"?"నేటి భారతం సమాధానం":"Neti Bharatam reply";
     const replyText=document.createElement("p");replyText.textContent=c.admin_reply;replyText.style.cssText="margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere";replyBox.append(label,replyText);
     const replyButton=document.createElement("button");replyButton.type="button";replyButton.textContent=document.documentElement.lang==="te"?"దీనికి స్పందించండి":"Reply";replyButton.style.cssText="margin-top:8px;padding:6px 11px;border:1px solid #a8c5b1;border-radius:6px;background:#fff;color:#176b45;cursor:pointer";
     replyButton.addEventListener("click",()=>{
      if(replyBox.querySelector("form"))return;
      const replyForm=document.createElement("form");replyForm.style.cssText="display:grid;gap:7px;margin-top:9px";
      const replyName=document.createElement("input");replyName.required=true;replyName.maxLength=60;replyName.placeholder=document.documentElement.lang==="te"?"మీ పేరు":"Your name";replyName.style.cssText="width:100%;box-sizing:border-box;padding:8px;border:1px solid #bdcec2;border-radius:6px;font:inherit";
      const replyMessage=document.createElement("textarea");replyMessage.required=true;replyMessage.maxLength=2000;replyMessage.rows=2;replyMessage.placeholder=document.documentElement.lang==="te"?"మీ స్పందన రాయండి...":"Write your reply...";replyMessage.style.cssText="width:100%;box-sizing:border-box;padding:8px;border:1px solid #bdcec2;border-radius:6px;font:inherit";
      const send=document.createElement("button");send.type="submit";send.textContent=document.documentElement.lang==="te"?"స్పందన పంపండి":"Submit reply";send.style.cssText="justify-self:start;padding:7px 12px;border:0;border-radius:6px;background:#176b45;color:#fff;cursor:pointer";
      const replyStatus=document.createElement("small");replyStatus.setAttribute("aria-live","polite");
      replyForm.append(replyName,replyMessage,send,replyStatus);
      replyForm.addEventListener("submit",async event=>{event.preventDefault();send.disabled=true;replyStatus.textContent=document.documentElement.lang==="te"?"పంపుతోంది...":"Submitting...";try{const response=await fetch(COMMENTS_API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({post_slug:post.slug,visitor_name:replyName.value.trim(),comment_text:replyMessage.value.trim(),parent_comment_id:c.id})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Unable to submit reply");replyStatus.textContent=document.documentElement.lang==="te"?"మీ స్పందన సమీక్ష కోసం పంపబడింది.":"Your reply was submitted for review.";replyForm.reset();}catch(error){replyStatus.textContent=error.message||"Unable to submit reply.";}finally{send.disabled=false;}});
      replyBox.append(replyForm);replyMessage.focus();
     });
     replyBox.append(replyButton);item.append(replyBox);
    }
    const adminToken=sessionStorage.getItem("nb_admin_session");
    if(adminToken){
     const adminBox=document.createElement("div");adminBox.style.cssText="margin:10px 0 0;padding:9px;background:#fff;border:1px dashed #9ab5a2;border-radius:7px";
     const adminLabel=document.createElement("strong");adminLabel.textContent=document.documentElement.lang==="te"?"అడ్మిన్ సమాధానం":"Admin reply";
     const adminInput=document.createElement("textarea");adminInput.rows=2;adminInput.maxLength=2000;adminInput.value=c.admin_reply||"";adminInput.placeholder="Write a reply…";adminInput.style.cssText="display:block;width:100%;box-sizing:border-box;margin:7px 0;padding:8px;border:1px solid #bdcec2;border-radius:6px;font:inherit";
     const adminButton=document.createElement("button");adminButton.type="button";adminButton.textContent=c.admin_reply?"Update reply":"Send reply";adminButton.style.cssText="padding:7px 12px;border:0;border-radius:6px;background:#176b45;color:#fff;cursor:pointer";
     adminButton.addEventListener("click",async()=>{adminButton.disabled=true;try{const response=await fetch("https://netibharatam-api.vmadhu430.workers.dev/admin/comments/"+c.id,{method:"PATCH",headers:{"Content-Type":"application/json","Authorization":"Bearer "+adminToken},body:JSON.stringify({reply:adminInput.value})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Reply failed");status.textContent="Admin reply saved.";await loadComments();}catch(error){status.textContent=error.message||"Unable to save reply.";}finally{adminButton.disabled=false;}});
     adminBox.append(adminLabel,adminInput,adminButton);item.append(adminBox);
    }
    list.append(item);
    (childrenByParent.get(Number(c.id))||[]).forEach(child=>renderComment(child,depth+1));
   }
   comments.filter(comment=>!Number(comment.parent_comment_id)).forEach(comment=>renderComment(comment));
  }catch{list.textContent=document.documentElement.lang==="te"?"వ్యాఖ్యలను లోడ్ చేయలేకపోయాం.":"Comments could not be loaded.";}
 }
 form.addEventListener("submit",async e=>{e.preventDefault();submit.disabled=true;status.textContent=document.documentElement.lang==="te"?"పంపుతోంది...":"Submitting...";try{const r=await fetch(COMMENTS_API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({post_slug:post.slug,visitor_name:name.value.trim(),comment_text:message.value.trim(),website:honeypot.value})});const data=await r.json();if(!r.ok)throw new Error(data.error||"Unable to submit comment");message.value="";status.textContent=document.documentElement.lang==="te"?"మీ వ్యాఖ్య సమీక్ష కోసం పంపబడింది. ఆమోదించిన తర్వాత కనిపిస్తుంది.":"Your comment was submitted for review. It will appear after approval.";}catch(err){status.textContent=err.message||"Unable to submit comment. Please try again.";}finally{submit.disabled=false;}});
 loadComments();
}

function localizedStoryText(source){
 const value=String(source||"");
 const match=value.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
 if(!match)return value;
 return document.documentElement.lang==="te"?match[2].trim():match[1].trim();
}
function cleanPibNewsBody(value){
 return String(value||"")
  .replace(/(?:పత్రికా ప్రకటన\s*:\s*)?Press Information Bureau\s+suo motu\s*/gi,"")
  .replace(/(?:అధికారిక విడుదల|పత్రికా ప్రకటన)\s*:?\s*/gi,"")
  .replace(/(?:Official release|Press release)\s*:?\s*/gi,"")
  .replace(/\s*\/?\s*>\s*/g," ")
  .replace(/https?:\/\/\S+/gi,"")
  .replace(/\s{2,}/g," ").trim();
}
function renderBody(container,source,lightboxGroup){
 if(category==="news") source=cleanPibNewsBody(source);
 source=localizedStoryText(source);
 const lines=String(source||"").split(/\r?\n/);let i=0;
 while(i<lines.length){const line=lines[i].trim();
  if(line.startsWith("|")&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){
   const headers=line.split("|").slice(1,-1).map(x=>x.trim());i+=2;
   const table=document.createElement("table"),thead=document.createElement("thead"),hr=document.createElement("tr");
   headers.forEach(v=>{const th=document.createElement("th");th.textContent=v;hr.append(th);});thead.append(hr);table.append(thead);
   const tbody=document.createElement("tbody");
   while(i<lines.length&&lines[i].trim().startsWith("|")){
    const cells=lines[i].trim().split("|").slice(1,-1).map(x=>x.trim());const tr=document.createElement("tr");
    cells.forEach((v,n)=>{const td=document.createElement("td");td.textContent=v;if(n===0&&v.toUpperCase()==="SELL")td.className="action-sell";if(n===0&&v.toUpperCase()==="BUY")td.className="action-buy";tr.append(td);});tbody.append(tr);i++;
   }
   table.append(tbody);const wrap=document.createElement("div");wrap.className="post-table-wrap";wrap.append(table);container.append(wrap);continue;
  }
  const imageMatch=line.match(/^!\[([^\]]*)\]\((https:\/\/[^\s)]+?\.(?:png|jpe?g|webp|gif|avif)(?:[?#][^\s)]*)?)\)$/i);
  if(imageMatch){
   const imageItems=[];
   while(i<lines.length){if(!lines[i].trim()){i++;continue;}const match=lines[i].trim().match(/^!\[([^\]]*)\]\((https:\/\/[^\s)]+?\.(?:png|jpe?g|webp|gif|avif)(?:[?#][^\s)]*)?)\)$/i);if(!match)break;imageItems.push({alt:match[1],src:match[2]});i++;}
   const gallery=imageItems.length>1?document.createElement("div"):null;
   if(gallery){gallery.className="nb-post-image-gallery";gallery.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:10px;margin:14px 0;align-items:stretch";}
   imageItems.forEach(item=>{const img=document.createElement("img");img.src=item.src;img.alt=item.alt;img.loading="lazy";img.decoding="async";img.style.cssText=gallery?"display:block;width:100%;height:190px;max-height:28vw;min-height:120px;object-fit:contain;background:#f5f7f6;border-radius:9px;margin:0":"display:block;max-width:100%;height:auto;max-height:650px;object-fit:contain;border-radius:10px;margin:12px auto";enableImageLightbox(img,lightboxGroup||container);if(gallery)gallery.append(img);else container.append(img);});
   if(gallery)container.append(gallery);continue;
  }
  if(line){const p=document.createElement("p");p.textContent=line;container.append(p);}i++;
 }
}
async function fetchAndRenderPosts(){
 try{
  const response=await fetch("https://netibharatam-api.vmadhu430.workers.dev/posts?category="+encodeURIComponent(category),{cache:"no-store"});
  if(!response.ok)throw new Error();
  const data=await response.json(),posts=Array.isArray(data.posts)?data.posts:[];if(["nifty","stocks","sensex","bank-nifty","bitcoin","gold"].includes(category))renderMarketPostList(posts);
  const signature=posts.map(x=>[x.id,x.parent_post_id||"",x.updated_at||x.created_at||"",x.title||"",x.body||"",x.trade_status||""].join("~")).join("|");
  if(root.dataset.postsSignature===signature)return;
  root.dataset.postsSignature=signature;
  root.replaceChildren();
  if(!posts.length){const empty=document.createElement("div");empty.className="posts-message";empty.textContent="No updates have been published yet.";root.append(empty);return;}
  const byId=new Map(posts.map(post=>[String(post.id),post]));
  const children=new Map(),roots=[];
  posts.forEach(post=>{const parent=post.parent_post_id?byId.get(String(post.parent_post_id)):null;if(parent){if(!children.has(String(parent.id)))children.set(String(parent.id),[]);children.get(String(parent.id)).push(post);}else roots.push(post);});
  const formatPostDate=value=>{if(!value)return "";const raw=String(value).trim();const hasZone=/Z$|[+-][0-9]{2}:[0-9]{2}$/.test(raw);const normalized=hasZone?raw:raw.replace(" ","T")+"Z";const parsed=new Date(normalized);return Number.isNaN(parsed.getTime())?"":parsed.toLocaleString(document.documentElement.lang==="te"?"te-IN":"en-IN",{dateStyle:"medium",timeStyle:"short"});};
  function updatePostDateLabels(){root.querySelectorAll(".post-date").forEach(date=>{const te=document.documentElement.lang==="te";date.textContent=(te?"ప్రచురణ: ":"Published: ")+formatPostDate(date.dataset.createdAt);if(date.dataset.updatedAt){const updated=document.createElement("span");updated.textContent=" · "+(te?"చివరి మార్పు: ":"Updated: ")+formatPostDate(date.dataset.updatedAt);date.append(updated);}});}
  new MutationObserver(updatePostDateLabels).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  function addEntry(article,post,isContinuation){
   const entry=document.createElement("div");entry.className=isContinuation?"nb-continuation-entry":"nb-original-entry";if(isContinuation&&post.slug)entry.id=post.slug;
   if(isContinuation){entry.style.cssText="position:relative;margin:18px 0 0 12px;padding:13px 16px 14px 20px;border-left:3px solid #d18a32;background:linear-gradient(90deg,#fff8ec 0%,#fff 72%);border-radius:0 10px 10px 0";}
   const tag=document.createElement("div");tag.textContent=isContinuation?(document.documentElement.lang==="te"?"కొనసాగింపు • CONTINUED UPDATE":"CONTINUED UPDATE"):(document.documentElement.lang==="te"?"ప్రధాన అప్‌డేట్":"ORIGINAL UPDATE");tag.style.cssText="display:inline-flex;align-items:center;font-size:.72rem;font-weight:800;letter-spacing:.07em;color:"+(isContinuation?"#92530b":"#176b45")+";background:"+(isContinuation?"#ffedcf":"#eaf4ed")+";padding:5px 9px;border-radius:20px;margin-bottom:8px";
const tradeStyles={active:{label:"ACTIVE / RUNNING",color:"#176b45",bg:"#e8f5ec",border:"#16834a"},target_hit:{label:"TARGET HIT",color:"#855600",bg:"#fff4d6",border:"#d69a19"},stop_loss:{label:"STOP LOSS",color:"#a12e2e",bg:"#fdeaea",border:"#d34b4b"},completed:{label:"COMPLETED",color:"#475569",bg:"#eef1f4",border:"#64748b"}};const trade=tradeStyles[post.trade_status];if(trade){const badge=document.createElement("span");badge.textContent=trade.label;badge.style.cssText="display:inline-flex;align-items:center;margin:0 0 9px 7px;padding:5px 9px;border-radius:18px;font-size:.72rem;font-weight:800;color:"+trade.color+";background:"+trade.bg+";border-left:3px solid "+trade.border;entry.append(badge);}   const h=document.createElement(isContinuation?"h4":"h3");h.textContent=localizedStoryText(post.title||"Update");h.style.margin="0 0 7px";
   const date=document.createElement("div");date.className="post-date";date.dataset.createdAt=post.created_at||post.updated_at||"";if(post.updated_at&&post.created_at&&post.updated_at!==post.created_at)date.dataset.updatedAt=post.updated_at;date.style.cssText="font-size:.82rem;color:#68776f;margin:0 0 10px";
   const body=document.createElement("div");body.className="post-body";renderBody(body,post.body,article);
   entry.append(tag,h,date,body);article.append(entry);updatePostDateLabels();addCommentsSection(article,post);
  }
  const postActivityTime=post=>Date.parse(String(post.updated_at||post.created_at||"").replace(" ","T")+"Z")||0;
  const threadTime=post=>Math.max(postActivityTime(post),...(children.get(String(post.id))||[]).map(threadTime));
  roots.sort((a,b)=>threadTime(b)-threadTime(a));
  const rendered=new Set();
  function renderStoryThread(post,container){
   const article=document.createElement("article");article.className="nifty-post nb-post-thread";article.id=post.slug;const threadCardStyles={active:{border:"#16834a",background:"#edf8f0"},target_hit:{border:"#d69a19",background:"#fff8e7"},stop_loss:{border:"#d34b4b",background:"#fff0f0"},completed:{border:"#64748b",background:"#f1f3f5"}};const threadStyle=threadCardStyles[String(post.trade_status||"").toLowerCase()];if(threadStyle)article.style.cssText="border:1px solid "+threadStyle.border+";border-left:7px solid "+threadStyle.border+";background:"+threadStyle.background+";border-radius:12px;padding:14px;margin-bottom:18px";
   const thread=[post],queue=[...(children.get(String(post.id))||[])];
   while(queue.length){const child=queue.shift();thread.push(child);(children.get(String(child.id))||[]).forEach(next=>queue.push(next));}
   thread.sort((a,b)=>postActivityTime(b)-postActivityTime(a));
   thread.forEach(item=>addEntry(article,item,!!item.parent_post_id));
   const share=document.createElement("button");share.type="button";share.textContent=document.documentElement.lang==="te"?"పోస్ట్ షేర్ చేయండి":"Share post";share.setAttribute("aria-label","Share "+(post.title||"post"));share.style.cssText="margin-top:12px;padding:8px 12px;border:1px solid #b9cbbf;border-radius:7px;background:#fff;color:#17613b;font:inherit;cursor:pointer";
   share.addEventListener("click",async()=>{const url=location.origin+location.pathname+"#"+encodeURIComponent(post.slug);try{if(navigator.share){await navigator.share({title:post.title||"Neti Bharatam",url});}else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);share.textContent=document.documentElement.lang==="te"?"లింక్ కాపీ అయింది":"Link copied";}else{window.prompt("Copy this post link:",url);}}catch(error){if(error.name!=="AbortError")window.prompt("Copy this post link:",url);}});article.append(share);
   container.append(article);
   // Render timestamps after insertion: updatePostDateLabels searches within root.
   updatePostDateLabels();
   return article;
  }
  if(category==="stories"&&roots.length){
   const dateKey=post=>{
    const slugDate=String(post.slug||"").match(/^story-(\d{4}-\d{2}-\d{2})$/);
    if(slugDate)return slugDate[1];
    const d=new Date(String(post.created_at||"").replace(" ","T")+"Z");
    if(Number.isNaN(d.getTime()))return "unknown";
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d);
    const part=name=>parts.find(x=>x.type===name)?.value||"";
    return part("year")+"-"+part("month")+"-"+part("day");
   };
   const prettyDate=key=>key==="unknown"?"":new Intl.DateTimeFormat(document.documentElement.lang==="te"?"te-IN":"en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"long",year:"numeric"}).format(new Date(key+"T12:00:00+05:30"));
   const latestHeading=document.createElement("h3");latestHeading.className="nb-library-heading";latestHeading.dataset.libraryLabel="latest";latestHeading.textContent=document.documentElement.lang==="te"?"తాజా కథ":"Latest Story";latestHeading.style.cssText="margin:22px 0 12px;padding-bottom:8px;border-bottom:2px solid #dce9df;color:#17613b";root.append(latestHeading);
   renderStoryThread(roots[0],root);
   if(roots.length>1){
    const previousHeading=document.createElement("h3");previousHeading.className="nb-library-heading";previousHeading.dataset.libraryLabel="previous";previousHeading.textContent=document.documentElement.lang==="te"?"గత కథలు":"Previous Stories";previousHeading.style.cssText="margin:28px 0 12px;padding-bottom:8px;border-bottom:2px solid #dce9df;color:#17613b";root.append(previousHeading);
    const months=new Map();
    roots.slice(1).forEach(post=>{const key=dateKey(post),month=key==="unknown"?"unknown":key.slice(0,7);if(!months.has(month))months.set(month,[]);months.get(month).push(post);});
    for(const [month,monthPosts] of months){
     const monthHeading=document.createElement("h4");monthHeading.className="nb-library-month";monthHeading.dataset.monthKey=month;
     monthHeading.textContent=month==="unknown"?(document.documentElement.lang==="te"?"ఇతర తేదీలు":"Other dates"):new Intl.DateTimeFormat(document.documentElement.lang==="te"?"te-IN":"en-IN",{month:"long",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(month+"-01T12:00:00+05:30"));
     monthHeading.style.cssText="margin:18px 0 8px;color:#52635a";root.append(monthHeading);
     monthPosts.forEach(post=>{
      const key=dateKey(post),details=document.createElement("details");details.className="nb-previous-story";details.style.cssText="margin:8px 0;border:1px solid #dce7e0;border-radius:9px;background:#fff;overflow:hidden";
      const summary=document.createElement("summary");summary.style.cssText="padding:13px 15px;cursor:pointer;font-weight:650;color:#245b3d";
      const date=document.createElement("span");date.textContent=prettyDate(key);date.style.cssText="display:block;font-size:.78rem;font-weight:500;color:#718078;margin-bottom:4px";
      const title=document.createElement("span");title.textContent=localizedStoryText(post.title||"Story");
      summary.append(date,title);details.append(summary);
      const content=document.createElement("div");content.style.cssText="padding:0 12px 12px";
      renderStoryThread(post,content);details.append(content);
      if(location.hash==="#"+post.slug)details.open=true;
      root.append(details);
     });
    }
   }
   const refreshLibraryLanguage=()=>{
    const te=document.documentElement.lang==="te";
    root.querySelectorAll('[data-library-label="latest"]').forEach(el=>el.textContent=te?"తాజా కథ":"Latest Story");
    root.querySelectorAll('[data-library-label="previous"]').forEach(el=>el.textContent=te?"గత కథలు":"Previous Stories");
    root.querySelectorAll(".nb-library-month").forEach(el=>{const key=el.dataset.monthKey;el.textContent=key==="unknown"?(te?"ఇతర తేదీలు":"Other dates"):new Intl.DateTimeFormat(te?"te-IN":"en-IN",{month:"long",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(key+"-01T12:00:00+05:30"));});
    root.querySelectorAll(".nb-previous-story summary").forEach(summary=>{const date=summary.querySelector("span");const title=summary.querySelectorAll("span")[1];const post=roots.find(p=>p.slug===summary.parentElement.querySelector("article")?.id);if(post&&title)title.textContent=localizedStoryText(post.title||"Story");if(date){const article=summary.parentElement.querySelector("article");const postForDate=roots.find(p=>p.slug===article?.id);if(postForDate)date.textContent=prettyDate(dateKey(postForDate));}});
   };
   refreshLibraryLanguage();
   new MutationObserver(refreshLibraryLanguage).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  }else{
   roots.forEach(post=>renderStoryThread(post,root));
  }
  posts.filter(post=>post.parent_post_id&&!byId.has(String(post.parent_post_id))).forEach(post=>{if(rendered.has(String(post.id)))return;const article=document.createElement("article");article.className="nifty-post nb-post-thread";addEntry(article,post,true);root.append(article);});
  if(location.hash&&!root.dataset.hashHandled){root.dataset.hashHandled="1";const target=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(target&&root.contains(target))setTimeout(()=>target.scrollIntoView({behavior:"smooth",block:"start"}),80);}
 }catch{if(!root.children.length)root.textContent="Updates are temporarily unavailable. Please try again later.";}
}
new MutationObserver(()=>{root.dataset.postsSignature="";fetchAndRenderPosts();}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
fetchAndRenderPosts();
let refreshTimer=setInterval(()=>{if(!document.hidden)fetchAndRenderPosts();},30000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)fetchAndRenderPosts();});
window.addEventListener("focus",fetchAndRenderPosts);
})();