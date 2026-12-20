(function(){
const root=document.getElementById("categoryPosts");if(!root)return;
const category=root.dataset.category;
const API_BASE=window.NB_API;
const searchBar=document.createElement("section");searchBar.className="nb-site-search";searchBar.style.cssText="margin:0 0 18px;padding:12px;background:#f4f8f5;border:1px solid #dce7e0;border-radius:10px";
const searchLabel=document.createElement("label");searchLabel.textContent=document.documentElement.lang==="te"?"వెబ్‌సైట్‌లో పోస్టులు వెతకండి":document.documentElement.lang==="hi"?"Neti Bharatam की पोस्ट खोजें":"Search all NetiBharatam posts";searchLabel.style.cssText="display:block;font-weight:700;margin-bottom:7px";
const searchInput=document.createElement("input");searchInput.type="search";searchInput.placeholder=document.documentElement.lang==="te"?"పోస్ట్ పేరు లేదా విషయం టైప్ చేయండి":document.documentElement.lang==="hi"?"पोस्ट का शीर्षक या सामग्री खोजें":"Search titles and post content";searchInput.setAttribute("aria-label",searchLabel.textContent);searchInput.style.cssText="width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #b9cbbf;border-radius:7px;font:inherit";
const readerTools=document.createElement("div");readerTools.style.cssText="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap";
const readerLabel=document.createElement("span");readerLabel.textContent=document.documentElement.lang==="te"?"అక్షరాల పరిమాణం:":document.documentElement.lang==="hi"?"पाठ का आकार:":"Text size:";readerLabel.style.cssText="font-size:.9rem;color:#52635a";
let readerScale=100;try{readerScale=Math.max(90,Math.min(130,Number(localStorage.getItem("nb_reader_text_scale"))||100));}catch{}
root.style.fontSize=readerScale+"%";
function changeReaderScale(delta){readerScale=Math.max(90,Math.min(130,readerScale+delta));root.style.fontSize=readerScale+"%";try{localStorage.setItem("nb_reader_text_scale",String(readerScale));}catch{}}
const smaller=document.createElement("button");smaller.type="button";smaller.textContent="A−";smaller.setAttribute("aria-label","Decrease text size");smaller.style.cssText="min-width:42px;min-height:38px;border:1px solid #b9cbbf;border-radius:6px;background:#fff;color:#17613b;font-weight:700;cursor:pointer";smaller.addEventListener("click",()=>changeReaderScale(-10));
const larger=document.createElement("button");larger.type="button";larger.textContent="A+";larger.setAttribute("aria-label","Increase text size");larger.style.cssText=smaller.style.cssText;larger.addEventListener("click",()=>changeReaderScale(10));
readerTools.append(readerLabel,smaller,larger);
const searchResults=document.createElement("div");searchResults.setAttribute("aria-live","polite");searchResults.style.cssText="display:grid;gap:6px;margin-top:8px";
searchBar.append(searchLabel,searchInput,readerTools,searchResults);root.parentNode.insertBefore(searchBar,root);
new MutationObserver(()=>{allPostsCache=null;searchResults.replaceChildren();const te=document.documentElement.lang==="te",hi=document.documentElement.lang==="hi";searchLabel.textContent=te?"వెబ్‌సైట్‌లో పోస్టులు వెతకండి":hi?"Neti Bharatam की पोस्ट खोजें":"Search all NetiBharatam posts";searchInput.placeholder=te?"పోస్ట్ పేరు లేదా విషయం టైప్ చేయండి":hi?"पोस्ट का शीर्षक या सामग्री खोजें":"Search titles and post content";searchInput.setAttribute("aria-label",searchLabel.textContent);readerLabel.textContent=te?"అక్షరాల పరిమాణం:":hi?"पाठ का आकार:":"Text size:";smaller.setAttribute("aria-label",te?"అక్షరాల పరిమాణం తగ్గించండి":"Decrease text size");larger.setAttribute("aria-label",te?"అక్షరాల పరిమాణం పెంచండి":"Increase text size");}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
let allPostsCache=null;
async function searchAllPosts(term){if(!allPostsCache){const response=await fetch(API_BASE+"/posts");if(!response.ok)throw new Error("Search unavailable");const data=await response.json();allPostsCache=Array.isArray(data.posts)?data.posts:[];}const q=term.trim().toLocaleLowerCase(),lang=document.documentElement.lang||"en";return allPostsCache.filter(p=>(String(p["title_"+lang]||p.title||"")+" "+String(p["body_"+lang]||p.body||"")).toLocaleLowerCase().includes(q)).slice(0,30);}
let searchDelay=0;
searchInput.addEventListener("input",()=>{clearTimeout(searchDelay);searchDelay=setTimeout(async()=>{const term=searchInput.value.trim();searchResults.replaceChildren();if(term.length<2)return;const loading=document.createElement("p");loading.textContent=document.documentElement.lang==="te"?"వెతుకుతున్నాం...":document.documentElement.lang==="hi"?"खोज रहे हैं…":"Searching…";searchResults.append(loading);try{const matches=await searchAllPosts(term);searchResults.replaceChildren();if(!matches.length){const empty=document.createElement("p");empty.textContent=document.documentElement.lang==="te"?"సరిపోలిన పోస్టులు లేవు.":document.documentElement.lang==="hi"?"कोई मिलती-जुलती पोस्ट नहीं मिली।":"No matching posts found.";searchResults.append(empty);return;}matches.forEach(post=>{const link=document.createElement("a");const pages={"nifty":"nifty.html","stocks":"stocks.html","sensex":"sensex.html","bank-nifty":"bank-nifty.html","stories":"stories.html","career-guidance":"career-guidance.html","science":"science.html","maths":"maths.html","bitcoin":"bitcoin.html","gold":"gold.html"};link.href=post.category==="news"?"news-article.html?slug="+encodeURIComponent(post.slug):(pages[post.category]||"index.html")+"#"+encodeURIComponent(post.slug);link.textContent=localizedPostField(post,"title")+" · "+post.category;link.style.cssText="display:block;padding:8px 10px;background:#fff;border-radius:6px;color:#17613b;text-decoration:none";searchResults.append(link);});}catch{searchResults.textContent=document.documentElement.lang==="te"?"వెతకడం సాధ్యం కాలేదు. మళ్లీ ప్రయత్నించండి.":document.documentElement.lang==="hi"?"खोज अभी उपलब्ध नहीं है। कृपया फिर प्रयास करें।":"Search is temporarily unavailable. Please try again."; }},220);});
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
   const timestamp=document.createElement("div");timestamp.id="nb-lightbox-timestamp";timestamp.style.cssText="position:absolute;top:16px;left:calc(50% + 64px);right:auto;max-width:calc(50vw - 92px);color:#ffad5c;background:rgba(12,24,38,.97);border:2px solid #ff8c32;padding:7px 11px;border-radius:20px;font:800 13px/1.35 Arial,sans-serif;letter-spacing:.2px;text-align:left;text-shadow:0 1px 2px rgba(0,0,0,.95);box-shadow:0 3px 14px rgba(0,0,0,.7),0 0 8px rgba(255,140,50,.4);overflow-wrap:anywhere;z-index:30";
   const controls=document.createElement("div");controls.style.cssText="position:absolute;bottom:38px;left:50%;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;padding:8px 10px;max-width:calc(100vw - 20px);border-radius:16px;background:rgba(25,25,25,.92);z-index:25";
   const zoomCss="min-width:42px;height:40px;border:1px solid rgba(255,255,255,.65);border-radius:9px;background:#fff;color:#111;font-size:24px;font-weight:700;line-height:1;cursor:pointer";
   const zoomOut=makeButton("−","Zoom out",zoomCss),zoomIn=makeButton("+","Zoom in",zoomCss),reset=makeButton("↺","Reset zoom","height:40px;padding:0 12px;border:1px solid rgba(255,255,255,.65);border-radius:9px;background:#fff;color:#111;font-size:15px;font-weight:700;cursor:pointer");
   const hint=document.createElement("div");hint.id="nb-lightbox-hint";hint.textContent=document.documentElement.lang==="te"?"రెండు వేళ్లతో జూమ్ చేయండి • ఎడమకు స్వైప్: తర్వాతి చిత్రం • కుడికి స్వైప్: ముందు చిత్రం":"Pinch to zoom • Swipe left: next image • Swipe right: previous image";hint.style.cssText="position:absolute;bottom:10px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 24px);color:#fff;background:rgba(0,0,0,.72);padding:6px 10px;border-radius:15px;font:12px/1.35 Arial,sans-serif;text-align:center;pointer-events:none";
   const state={items:[],index:0};
   function applyZoom(scale){scale=Math.min(6,Math.max(1,scale));full.dataset.scale=String(scale);if(scale===1){full.dataset.x="0";full.dataset.y="0";}full.style.transform="translate("+Number(full.dataset.x||0)+"px,"+Number(full.dataset.y||0)+"px) scale("+scale+")";full.style.cursor=scale>1?"grab":"default";}
   function show(index){if(!state.items.length)return;state.index=Math.max(0,Math.min(state.items.length-1,Number(index)||0));const item=state.items[state.index];full.src=item.currentSrc||item.src;full.alt=item.alt||"";full.dataset.x="0";full.dataset.y="0";applyZoom(1);counter.textContent=(state.index+1)+" / "+state.items.length;const entry=item.closest(".nb-original-entry,.nb-continuation-entry");const date=entry?.querySelector(".post-date");const rawDate=date?.dataset.createdAt||"";if(rawDate){const normalized=/Z$|[+-][0-9]{2}:[0-9]{2}$/.test(rawDate)?rawDate:rawDate.replace(" ","T")+"Z";const parsed=new Date(normalized);timestamp.textContent=(document.documentElement.lang==="te"?"పోస్ట్ తేదీ: ":"Posted: ")+(Number.isNaN(parsed.getTime())?rawDate:parsed.toLocaleString(document.documentElement.lang==="te"?"te-IN":"en-IN"));timestamp.style.display="block";}else{timestamp.textContent="";timestamp.style.display="none";}prev.disabled=state.index===0;next.disabled=state.index===state.items.length-1;prev.style.opacity=prev.disabled?".35":"1";next.style.opacity=next.disabled?".35":"1";prev.style.cursor=prev.disabled?"not-allowed":"pointer";next.style.cursor=next.disabled?"not-allowed":"pointer";}
   function navigateImage(direction){if(state.items.length<2)return;show(state.index+direction);}overlay._nbState=state;overlay._nbShow=show;overlay._nbNavigate=navigateImage;
   full.addEventListener("dblclick",e=>{e.preventDefault();applyZoom(1);});
    close.addEventListener("click",closeLightbox);prev.addEventListener("click",()=>navigateImage(-1));next.addEventListener("click",()=>navigateImage(1));zoomIn.addEventListener("click",()=>applyZoom(Number(full.dataset.scale||1)*1.25));zoomOut.addEventListener("click",()=>applyZoom(Number(full.dataset.scale||1)/1.25));reset.addEventListener("click",()=>applyZoom(1));
   overlay.addEventListener("click",e=>{if(e.target===overlay)closeLightbox();});
   overlay.addEventListener("wheel",e=>{if(overlay.style.display==="none")return;e.preventDefault();applyZoom(Number(full.dataset.scale||1)*(e.deltaY<0?1.15:1/1.15));},{passive:false});
   const pointers=new Map();let gesture=null;
   const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
   full.addEventListener("pointerdown",e=>{if(e.pointerType==="touch")return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});full.setPointerCapture(e.pointerId);if(pointers.size===1){gesture={type:"single",startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),scale:Number(full.dataset.scale||1)};}else if(pointers.size===2){const p=[...pointers.values()];gesture={type:"pinch",startDistance:distance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};}});
   full.addEventListener("pointermove",e=>{if(e.pointerType==="touch")return;if(!pointers.has(e.pointerId)||!gesture)return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size>=2){const p=[...pointers.values()];if(gesture.type!=="pinch")gesture={type:"pinch",startDistance:distance(p[0],p[1]),startScale:Number(full.dataset.scale||1)};const d=distance(p[0],p[1]);if(gesture.startDistance>0)applyZoom(gesture.startScale*d/gesture.startDistance);return;}if(gesture.type==="single"&&gesture.scale>1){const x=gesture.baseX+e.clientX-gesture.startX,y=gesture.baseY+e.clientY-gesture.startY;full.dataset.x=String(x);full.dataset.y=String(y);full.style.transform="translate("+x+"px,"+y+"px) scale("+Number(full.dataset.scale||1)+")";}else if(gesture.type==="single"){gesture.lastX=e.clientX;gesture.lastY=e.clientY;}});
   const stopPointer=e=>{if(e.pointerType==="touch")return;const p=pointers.get(e.pointerId);pointers.delete(e.pointerId);if(p&&gesture&&gesture.type==="single"&&gesture.scale===1&&pointers.size===0){const dx=e.clientX-gesture.startX,dy=e.clientY-gesture.startY;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2&&state.items.length>1)navigateImage(dx<0?1:-1);}if(pointers.size===1){const remaining=[...pointers.values()][0];gesture={type:"single",startX:remaining.x,startY:remaining.y,baseX:Number(full.dataset.x||0),baseY:Number(full.dataset.y||0),scale:Number(full.dataset.scale||1)};}else if(!pointers.size){gesture=null;}};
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
   controls.append(prev,zoomOut,zoomIn,reset,next);overlay.append(full,close,counter,timestamp,controls,hint);
   const mobileStyle=document.createElement("style");mobileStyle.textContent="@media(max-width:600px){#nb-image-lightbox{padding:58px 8px 108px!important}#nb-image-lightbox #nb-lightbox-image{max-width:100%;max-height:100%}#nb-image-lightbox #nb-lightbox-hint{bottom:5px;font-size:10px}#nb-image-lightbox #nb-lightbox-counter{top:13px}}";overlay.append(mobileStyle);document.body.append(overlay);
  }
  const threadRoot=groupRoot||img.parentElement;const entries=Array.from(threadRoot.querySelectorAll(".nb-original-entry,.nb-continuation-entry"));const images=entries.length?entries.reverse().flatMap(entry=>Array.from(entry.querySelectorAll(".post-body img.nb-lightbox-enabled"))):Array.from(threadRoot.querySelectorAll("img.nb-lightbox-enabled"));if(!images.includes(img))images.push(img);
  overlay._nbState.items=images;overlay._nbShow(images.indexOf(img));overlay.style.display="flex";document.body.style.overflow="hidden";overlay.querySelector("button[aria-label='Close image']").focus();
 }
 function closeLightbox(){const overlay=document.getElementById("nb-image-lightbox");if(overlay){overlay.style.display="none";document.body.style.overflow="";}img.focus();}
 img.addEventListener("click",open);img.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open();}});
 if(!window.__nbLightboxKeys){window.__nbLightboxKeys=true;document.addEventListener("keydown",e=>{const overlay=document.getElementById("nb-image-lightbox");if(!overlay||overlay.style.display==="none")return;if(e.key==="Escape"){overlay.style.display="none";document.body.style.overflow="";}else if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();overlay._nbNavigate(e.key==="ArrowRight"?1:-1);}else if(e.key==="+"||e.key==="="){e.preventDefault();const z=overlay.querySelector("#nb-lightbox-image"),s=Number(z.dataset.scale||1);z.dataset.scale=String(Math.min(6,s*1.25));z.style.transform="translate("+Number(z.dataset.x||0)+"px,"+Number(z.dataset.y||0)+"px) scale("+z.dataset.scale+")";}else if(e.key==="-"){e.preventDefault();const z=overlay.querySelector("#nb-lightbox-image"),s=Math.max(1,Number(z.dataset.scale||1)/1.25);z.dataset.scale=String(s);if(s===1){z.dataset.x="0";z.dataset.y="0";}z.style.transform="translate("+Number(z.dataset.x||0)+"px,"+Number(z.dataset.y||0)+"px) scale("+s+")";}});}
}


const COMMENTS_API=window.NB_API+"/comments";
function addCommentTranslateControls(parent, originalText){
 const tools=document.createElement("div");tools.style.cssText="display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-top:7px";
 const select=document.createElement("select");select.setAttribute("aria-label","Translate comment into");select.style.cssText="min-height:34px;padding:5px 8px;border:1px solid #cbd8ce;border-radius:6px;background:#fff;font:inherit;font-size:.85rem";
 [["en","English"],["te","తెలుగు"],["hi","हिंदी"]].forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;select.append(option);});
 select.value=["en","te","hi"].includes(document.documentElement.lang)?document.documentElement.lang:"en";
 const button=document.createElement("button");button.type="button";button.style.cssText="min-height:34px;padding:5px 11px;border:1px solid #a8c5b1;border-radius:6px;background:#fff;color:#176b45;font:inherit;font-size:.85rem;font-weight:650;cursor:pointer";
 const result=document.createElement("p");result.hidden=true;result.style.cssText="margin:7px 0 0;padding:8px 10px;border-left:3px solid #d18a32;background:#fffaf1;border-radius:5px;white-space:pre-wrap;overflow-wrap:anywhere";
 const labels={en:{button:"Translate",working:"Translating…",status:"Translating comment…",error:"Translation is temporarily unavailable."},te:{button:"అనువదించండి",working:"అనువదిస్తోంది…",status:"వ్యాఖ్యను అనువదిస్తోంది…",error:"అనువాదం తాత్కాలికంగా అందుబాటులో లేదు."},hi:{button:"अनुवाद करें",working:"अनुवाद हो रहा है…",status:"टिप्पणी का अनुवाद हो रहा है…",error:"अनुवाद अभी उपलब्ध नहीं है।"}};
 const updateLabels=()=>{const lang=document.documentElement.lang||"en",t=labels[lang]||labels.en;button.textContent=t.button;select.setAttribute("aria-label",lang==="hi"?"टिप्पणी का अनुवाद करें":lang==="te"?"వ్యాఖ్యను అనువదించండి":"Translate comment into");};
 updateLabels();new MutationObserver(updateLabels).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
 button.addEventListener("click",async()=>{
  const t=labels[document.documentElement.lang]||labels.en;
  button.disabled=true;button.textContent=t.working;result.hidden=false;result.textContent=t.status;
  try{
   const response=await fetch(COMMENTS_API+"/translate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:String(originalText||""),target_lang:select.value})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Translation unavailable");
   result.textContent=data.translated_text||t.error;
  }catch(error){result.textContent=t.error;}
  finally{button.disabled=false;updateLabels();}
 });
 tools.append(select,button);parent.append(tools,result);
}
function addCommentsSection(article,post){
 const section=document.createElement("section");section.className="nb-comments";section.style.cssText="margin-top:20px;padding-top:14px;border-top:1px solid #d9e2dc";
 const heading=document.createElement("h4");heading.style.cssText="margin:0 0 12px;font-size:1.05rem";
 const count=document.createElement("span");count.style.cssText="font-weight:400;font-size:.9em;margin-left:6px;color:#64746b";
 heading.append(document.createTextNode(document.documentElement.lang==="te"?"వ్యాఖ్యలు ":document.documentElement.lang==="hi"?"टिप्पणियाँ ":"Comments "),count);
 const list=document.createElement("div");list.className="nb-comment-list";
 const form=document.createElement("form");form.style.cssText="display:grid;gap:9px;margin-top:14px";
 if(!document.getElementById("nb-comment-form-styles")){const style=document.createElement("style");style.id="nb-comment-form-styles";style.textContent=".nb-comment-fields{display:flex;gap:8px;align-items:stretch}.nb-comment-fields input{flex:0 0 30%;min-width:0}.nb-comment-fields textarea{flex:1;min-width:0;resize:vertical}@media(max-width:600px){.nb-comment-fields{flex-direction:column}.nb-comment-fields input,.nb-comment-fields textarea{width:100%;box-sizing:border-box}}.nb-emoji{border:1px solid #d6e2d9;background:#fff;border-radius:6px;padding:5px 8px;cursor:pointer;font-size:18px}";
 document.head.append(style);}
 const honeypot=document.createElement("input");honeypot.type="text";honeypot.name="website";honeypot.tabIndex=-1;honeypot.autocomplete="off";honeypot.setAttribute("aria-hidden","true");honeypot.style.cssText="position:absolute;left:-10000px;width:1px;height:1px;opacity:0";
 const name=document.createElement("input");name.type="text";name.maxLength=60;name.required=true;name.autocomplete="name";name.placeholder=document.documentElement.lang==="te"?"మీ పేరు":document.documentElement.lang==="hi"?"आपका नाम":"Your name";name.setAttribute("aria-label",name.placeholder);name.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #bdcec2;border-radius:7px;font:inherit";
 const message=document.createElement("textarea");message.maxLength=2000;message.required=true;message.rows=1;message.placeholder=document.documentElement.lang==="te"?"మీ వ్యాఖ్య రాయండి...":document.documentElement.lang==="hi"?"अपनी टिप्पणी लिखें...":"Write your comment...";message.setAttribute("aria-label",message.placeholder);message.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #bdcec2;border-radius:7px;font:inherit;min-height:42px";
 const fields=document.createElement("div");fields.className="nb-comment-fields";fields.append(name,message);
 const emojiRow=document.createElement("div");emojiRow.style.cssText="display:flex;gap:5px;flex-wrap:wrap;align-items:center";
 const emojiLabel=document.createElement("small");emojiLabel.textContent=document.documentElement.lang==="te"?"ఎమోజీలు:":document.documentElement.lang==="hi"?"इमोजी:":"Emoji:";emojiLabel.style.cssText="color:#64746b;margin-right:3px";emojiRow.append(emojiLabel);
 ["😀","😂","😍","❤️","👍","🙏","🎉","🔥","👏","🤔","😢","😊"].forEach(emoji=>{const b=document.createElement("button");b.type="button";b.className="nb-emoji";b.textContent=emoji;b.title="Add "+emoji;b.setAttribute("aria-label","Add emoji "+emoji);b.addEventListener("click",()=>{const start=message.selectionStart??message.value.length,end=message.selectionEnd??message.value.length;message.value=message.value.slice(0,start)+emoji+message.value.slice(end);message.focus();message.selectionStart=message.selectionEnd=start+emoji.length;});emojiRow.append(b);});
 const submit=document.createElement("button");submit.type="submit";submit.textContent=document.documentElement.lang==="te"?"వ్యాఖ్య పంపండి":document.documentElement.lang==="hi"?"टिप्पणी भेजें":"Post comment";submit.style.cssText="justify-self:start;padding:9px 16px;border:0;border-radius:7px;background:#176b45;color:white;font:inherit;font-weight:600;cursor:pointer";
 const status=document.createElement("p");status.setAttribute("aria-live","polite");status.style.cssText="margin:2px 0 0;font-size:.92rem";
 form.append(honeypot,fields,emojiRow,submit,status);section.append(heading,list,form);article.append(section);
 const langObserver=new MutationObserver(()=>{const te=document.documentElement.lang==="te",hi=document.documentElement.lang==="hi";heading.firstChild.textContent=te?"వ్యాఖ్యలు ":hi?"टिप्पणियाँ ":"Comments ";name.placeholder=te?"మీ పేరు":hi?"आपका नाम":"Your name";name.setAttribute("aria-label",name.placeholder);message.placeholder=te?"మీ వ్యాఖ్య రాయండి...":hi?"अपनी टिप्पणी लिखें...":"Write your comment...";message.setAttribute("aria-label",message.placeholder);submit.textContent=te?"వ్యాఖ్య పంపండి":hi?"टिप्पणी भेजें":"Post comment";emojiLabel.textContent=te?"ఎమోజీలు:":hi?"इमोजी:":"Emoji:";});
 langObserver.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
 async function loadComments(){
  try{
   const r=await fetch(COMMENTS_API+"?post="+encodeURIComponent(post.slug));if(!r.ok)throw new Error();const data=await r.json();const comments=data.comments||[];list.replaceChildren();count.textContent="("+comments.length+")";
   if(!comments.length){const empty=document.createElement("p");empty.textContent=document.documentElement.lang==="te"?"ఇంకా ఆమోదించిన వ్యాఖ్యలు లేవు.":document.documentElement.lang==="hi"?"अभी तक कोई स्वीकृत टिप्पणी नहीं है।":"No approved comments yet.";empty.style.color="#64746b";list.append(empty);}
   const childrenByParent=new Map();
   comments.forEach(comment=>{const parentId=Number(comment.parent_comment_id)||0;if(parentId){if(!childrenByParent.has(parentId))childrenByParent.set(parentId,[]);childrenByParent.get(parentId).push(comment);}});
   function renderComment(c,depth=0){
    const item=document.createElement("div");item.style.cssText="padding:10px 12px;margin:8px 0 8px "+(depth?Math.min(depth*18,54):0)+"px;background:"+(depth?"#fbfdfb":"#f6f9f7")+";border-radius:7px;border-left:"+(depth?"3px solid #b6cbbd":"0");
    const who=document.createElement("strong");who.textContent=c.visitor_name;
    const text=document.createElement("p");text.textContent=c.comment_text;text.style.cssText="margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere";
    const date=document.createElement("small");date.textContent=c.created_at?new Date(c.created_at.replace(" ","T")+"Z").toLocaleString():"";date.style.color="#718078";item.append(who,text,date);addCommentTranslateControls(item,c.comment_text);
    if(c.admin_reply){
     const replyBox=document.createElement("div");replyBox.style.cssText="margin:10px 0 0 12px;padding:10px 12px;border-left:3px solid #176b45;background:#edf5ef;border-radius:5px";
     const label=document.createElement("strong");label.textContent=document.documentElement.lang==="te"?"నేటి భారతం సమాధానం":document.documentElement.lang==="hi"?"नेति भारतम का जवाब":"Neti Bharatam reply";
     const replyText=document.createElement("p");replyText.style.cssText="margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere";appendPostInline(replyText,c.admin_reply);replyBox.append(label,replyText);addCommentTranslateControls(replyBox,c.admin_reply);
     const replyButton=document.createElement("button");replyButton.type="button";replyButton.textContent=document.documentElement.lang==="te"?"దీనికి స్పందించండి":document.documentElement.lang==="hi"?"जवाब दें":"Reply";replyButton.style.cssText="margin-top:8px;padding:6px 11px;border:1px solid #a8c5b1;border-radius:6px;background:#fff;color:#176b45;cursor:pointer";
     replyButton.addEventListener("click",()=>{
      if(replyBox.querySelector("form"))return;
      const replyForm=document.createElement("form");replyForm.style.cssText="display:grid;gap:7px;margin-top:9px";
      const replyName=document.createElement("input");replyName.required=true;replyName.maxLength=60;replyName.placeholder=document.documentElement.lang==="te"?"మీ పేరు":document.documentElement.lang==="hi"?"आपका नाम":"Your name";replyName.style.cssText="width:100%;box-sizing:border-box;padding:8px;border:1px solid #bdcec2;border-radius:6px;font:inherit";
      const replyMessage=document.createElement("textarea");replyMessage.required=true;replyMessage.maxLength=2000;replyMessage.rows=2;replyMessage.placeholder=document.documentElement.lang==="te"?"మీ స్పందన రాయండి...":document.documentElement.lang==="hi"?"अपना जवाब लिखें...":"Write your reply...";replyMessage.style.cssText="width:100%;box-sizing:border-box;padding:8px;border:1px solid #bdcec2;border-radius:6px;font:inherit";
      const send=document.createElement("button");send.type="submit";send.textContent=document.documentElement.lang==="te"?"స్పందన పంపండి":document.documentElement.lang==="hi"?"जवाब भेजें":"Submit reply";send.style.cssText="justify-self:start;padding:7px 12px;border:0;border-radius:6px;background:#176b45;color:#fff;cursor:pointer";
      const replyStatus=document.createElement("small");replyStatus.setAttribute("aria-live","polite");
      replyForm.append(replyName,replyMessage,send,replyStatus);
      replyForm.addEventListener("submit",async event=>{event.preventDefault();send.disabled=true;replyStatus.textContent=document.documentElement.lang==="te"?"పంపుతోంది...":document.documentElement.lang==="hi"?"भेजा जा रहा है...":"Submitting...";try{const response=await fetch(COMMENTS_API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({post_slug:post.slug,visitor_name:replyName.value.trim(),comment_text:replyMessage.value.trim(),parent_comment_id:c.id})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Unable to submit reply");replyStatus.textContent=document.documentElement.lang==="te"?"మీ స్పందన సమీక్ష కోసం పంపబడింది.":document.documentElement.lang==="hi"?"आपका जवाब समीक्षा के लिए भेज दिया गया है।":"Your reply was submitted for review.";replyForm.reset();}catch(error){replyStatus.textContent=error.message||"Unable to submit reply.";}finally{send.disabled=false;}});
      replyBox.append(replyForm);replyMessage.focus();
     });
     replyBox.append(replyButton);item.append(replyBox);
    }
    list.append(item);
    (childrenByParent.get(Number(c.id))||[]).forEach(child=>renderComment(child,depth+1));
   }
   comments.filter(comment=>!Number(comment.parent_comment_id)).forEach(comment=>renderComment(comment));
  }catch{list.textContent=document.documentElement.lang==="te"?"వ్యాఖ్యలను లోడ్ చేయలేకపోయాం.":document.documentElement.lang==="hi"?"टिप्पणियाँ लोड नहीं हो सकीं।":"Comments could not be loaded.";}
 }
 form.addEventListener("submit",async e=>{e.preventDefault();submit.disabled=true;status.textContent=document.documentElement.lang==="te"?"పంపుతోంది...":document.documentElement.lang==="hi"?"भेजा जा रहा है...":"Submitting...";try{const r=await fetch(COMMENTS_API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({post_slug:post.slug,visitor_name:name.value.trim(),comment_text:message.value.trim(),website:honeypot.value})});const data=await r.json();if(!r.ok)throw new Error(data.error||"Unable to submit comment");message.value="";status.textContent=document.documentElement.lang==="te"?"మీ వ్యాఖ్య సమీక్ష కోసం పంపబడింది. ఆమోదించిన తర్వాత కనిపిస్తుంది.":document.documentElement.lang==="hi"?"आपकी टिप्पणी समीक्षा के लिए भेज दी गई है। स्वीकृति के बाद दिखाई देगी।":"Your comment was submitted for review. It will appear after approval.";}catch(err){status.textContent=err.message||"Unable to submit comment. Please try again.";}finally{submit.disabled=false;}});
 // Load comments only when the section is near the screen (avoids one request per post on page load).
 if("IntersectionObserver" in window){const commentsObserver=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){commentsObserver.disconnect();loadComments();}},{rootMargin:"400px"});commentsObserver.observe(section);}else loadComments();
}

function localizedPostField(post,field){
 const lang=document.documentElement.lang||"en";
 if(lang==="hi"&&post[field+"_hi"])return String(post[field+"_hi"]);
 if(lang==="te"&&post[field+"_te"])return String(post[field+"_te"]);
 return localizedStoryText(post[field]||"");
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
function appendPostInline(parent,text){
 const value=String(text||"");
 const pattern=/\*\*([\s\S]+?)\*\*|\[\[font=(Calibri|Arial|Georgia|Times New Roman|Verdana)\]\]([\s\S]*?)\[\[\/font\]\]|\[\[size=(11|12|14|16|18|20|24)\]\]([\s\S]*?)\[\[\/size\]\]/gi;
 let cursor=0,match;
 while((match=pattern.exec(value))){
  if(match.index>cursor)parent.append(document.createTextNode(value.slice(cursor,match.index)));
  if(match[1]!==undefined){const strong=document.createElement("strong");appendPostInline(strong,match[1]);parent.append(strong);}
  else if(match[3]!==undefined){const span=document.createElement("span");span.style.fontFamily=match[2];appendPostInline(span,match[3]);parent.append(span);}
  else if(match[5]!==undefined){const span=document.createElement("span");span.style.fontSize=match[4]+"pt";appendPostInline(span,match[5]);parent.append(span);}
  cursor=pattern.lastIndex;
 }
 if(cursor<value.length)parent.append(document.createTextNode(value.slice(cursor)));
}
function renderBody(container,source,lightboxGroup){
 if(category==="news") source=cleanPibNewsBody(source);
 source=localizedStoryText(source);
 let lines=String(source||"").split(/\r?\n/);
 if(["nifty","stocks","sensex","bank-nifty","bitcoin","gold","crude-oil"].includes(category)){
  lines=lines.filter(line=>!/^\s*\**Disclaimer:\s*For educational purposes only\.?\s*Not investment advice\.?\**\s*$/i.test(line.trim()));
 }
 let i=0;
 while(i<lines.length){const line=lines[i].trim();
  if(line.startsWith("|")&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){
   const headers=line.split("|").slice(1,-1).map(x=>x.trim());i+=2;
   const table=document.createElement("table"),thead=document.createElement("thead"),hr=document.createElement("tr");
   headers.forEach(v=>{const th=document.createElement("th");appendPostInline(th,v);hr.append(th);});thead.append(hr);table.append(thead);
   const tbody=document.createElement("tbody");
   while(i<lines.length&&lines[i].trim().startsWith("|")){
    const cells=lines[i].trim().split("|").slice(1,-1).map(x=>x.trim());const tr=document.createElement("tr");
    cells.forEach((v,n)=>{const td=document.createElement("td");appendPostInline(td,v);if(n===0&&v.toUpperCase()==="SELL")td.className="action-sell";if(n===0&&v.toUpperCase()==="BUY")td.className="action-buy";tr.append(td);});tbody.append(tr);i++;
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
  if(line){const p=document.createElement("p");appendPostInline(p,line);container.append(p);}i++;
 }
}
async function fetchAndRenderPosts(){
 try{
  const response=await fetch(window.NB_API+"/posts?category="+encodeURIComponent(category));
  if(!response.ok)throw new Error();
  const data=await response.json(),posts=Array.isArray(data.posts)?data.posts:[];
  const signature=posts.map(x=>[x.id,x.parent_post_id||"",x.updated_at||x.created_at||"",x.title||"",x.body||"",x.title_te||"",x.body_te||"",x.title_hi||"",x.body_hi||"",x.trade_status||"",x.trade_display_value??"",x.stock_entry_price??"",x.stock_current_price??"",x.stock_points??"",x.stock_pnl_amount??"",x.stock_change_percent??"",x.stock_quantity??""].join("~")).join("|");
  if(root.dataset.postsSignature===signature)return;
  root.dataset.postsSignature=signature;
  root.replaceChildren();
  if(!posts.length){const empty=document.createElement("div");empty.className="posts-message";empty.textContent=document.documentElement.lang==="te"?"ఇంకా అప్‌డేట్లు ప్రచురించలేదు.":document.documentElement.lang==="hi"?"अभी तक कोई अपडेट प्रकाशित नहीं हुआ है।":"No updates have been published yet.";root.append(empty);return;}
  const byId=new Map(posts.map(post=>[String(post.id),post]));
  const children=new Map(),roots=[];
  posts.forEach(post=>{const parent=post.parent_post_id?byId.get(String(post.parent_post_id)):null;if(parent){if(!children.has(String(parent.id)))children.set(String(parent.id),[]);children.get(String(parent.id)).push(post);}else roots.push(post);});
  const formatTradeDate=value=>{if(!value)return "";const raw=String(value).trim();const parsed=new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+"T00:00:00Z":raw.replace(" ","T")+"Z");return Number.isNaN(parsed.getTime())?raw:parsed.toLocaleDateString(document.documentElement.lang==="te"?"te-IN":document.documentElement.lang==="hi"?"hi-IN":"en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});};
  const formatPostDate=value=>{if(!value)return "";const raw=String(value).trim();const hasZone=/Z$|[+-][0-9]{2}:[0-9]{2}$/.test(raw);const normalized=hasZone?raw:raw.replace(" ","T")+"Z";const parsed=new Date(normalized);return Number.isNaN(parsed.getTime())?"":parsed.toLocaleString(document.documentElement.lang==="te"?"te-IN":document.documentElement.lang==="hi"?"hi-IN":"en-IN",{dateStyle:"medium",timeStyle:"short"});};
  function updatePostDateLabels(){root.querySelectorAll(".post-date").forEach(date=>{const te=document.documentElement.lang==="te",hi=document.documentElement.lang==="hi";date.textContent=(te?"ప్రచురణ: ":hi?"प्रकाशित: ":"Published: ")+formatPostDate(date.dataset.createdAt);});}
  new MutationObserver(updatePostDateLabels).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  function addEntry(article,post,isContinuation,threadStartFallback,showTradeDates=true){
   const entry=document.createElement("div");entry.className=isContinuation?"nb-continuation-entry":"nb-original-entry";entry.dataset.tradeStatus=String(post.trade_status||"").toLowerCase();entry.dataset.tradeDisplayValue=post.trade_display_value==null?"":String(post.trade_display_value);entry.dataset.stockEntryPrice=post.stock_entry_price==null?"":String(post.stock_entry_price);entry.dataset.stockCurrentPrice=post.stock_current_price==null?"":String(post.stock_current_price);entry.dataset.stockPoints=post.stock_points==null?"":String(post.stock_points);entry.dataset.stockPnlAmount=post.stock_pnl_amount==null?"":String(post.stock_pnl_amount);entry.dataset.stockChangePercent=post.stock_change_percent==null?"":String(post.stock_change_percent);entry.dataset.stockQuantity=post.stock_quantity==null?"":String(post.stock_quantity);if(isContinuation&&post.slug)entry.id=post.slug;
   if(isContinuation){entry.style.cssText="position:relative;margin:18px 0 0 12px;padding:13px 16px 14px 20px;border-left:3px solid #d18a32;background:linear-gradient(90deg,#fff8ec 0%,#fff 72%);border-radius:0 10px 10px 0";}
   const tag=document.createElement("div");tag.textContent=isContinuation?(document.documentElement.lang==="te"?"కొనసాగింపు • CONTINUED UPDATE":document.documentElement.lang==="hi"?"आगे का अपडेट":"CONTINUED UPDATE"):(document.documentElement.lang==="te"?"ప్రధాన అప్‌డేట్":document.documentElement.lang==="hi"?"मूल अपडेट":"ORIGINAL UPDATE");tag.style.cssText="display:inline-flex;align-items:center;font-size:.72rem;font-weight:800;letter-spacing:.07em;color:"+(isContinuation?"#92530b":"#176b45")+";background:"+(isContinuation?"#ffedcf":"#eaf4ed")+";padding:5px 9px;border-radius:20px;margin-bottom:8px";
const tradeStyles={active:{label:document.documentElement.lang==="hi"?"सक्रिय / जारी":document.documentElement.lang==="te"?"యాక్టివ్ / కొనసాగుతోంది":"ACTIVE / RUNNING",color:"#176b45",bg:"#e8f5ec",border:"#16834a"},target_hit_closed:{label:document.documentElement.lang==="hi"?"लक्ष्य प्राप्त • ट्रेड बंद":document.documentElement.lang==="te"?"టార్గెట్ చేరింది • ట్రేడ్ ముగిసింది":"TARGET HIT & TRADE CLOSED",color:"#855600",bg:"#fff4d6",border:"#d69a19"},stop_loss:{label:document.documentElement.lang==="hi"?"स्टॉप लॉस":document.documentElement.lang==="te"?"స్టాప్ లాస్":"STOP LOSS",color:"#a12e2e",bg:"#fdeaea",border:"#d34b4b"},trade_closed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",color:"#475569",bg:"#eef1f4",border:"#64748b"},early_exit:{label:document.documentElement.lang==="hi"?"समय से पहले निकास":document.documentElement.lang==="te"?"ముందుగానే ఎగ్జిట్":"EXITED EARLY",color:"#8a4b0a",bg:"#fff0df",border:"#d18a32"},completed:{label:document.documentElement.lang==="hi"?"ट्रेड बंद":document.documentElement.lang==="te"?"ట్రేడ్ ముగిసింది":"TRADE CLOSED",color:"#475569",bg:"#eef1f4",border:"#64748b"},educational_chart:{label:document.documentElement.lang==="hi"?"शैक्षिक चार्ट":document.documentElement.lang==="te"?"విద్యా చార్ట్":"EDUCATIONAL CHART",color:"#234f91",bg:"#dceafe",border:"#477fc4"},market_view:{label:document.documentElement.lang==="hi"?"बाज़ार का नज़रिया":document.documentElement.lang==="te"?"మార్కెట్ వీక్షణ":"MARKET VIEW",color:"#59368a",bg:"#e8defa",border:"#8060b5"}};const trade=tradeStyles[post.trade_status];const titleLine=document.createElement("div");titleLine.style.cssText="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0 0 7px";const h=document.createElement(isContinuation?"h4":"h3");h.textContent=localizedPostField(post,"title")||"Update";h.style.margin="0";titleLine.append(h);if(trade){const badge=document.createElement("span");badge.textContent=trade.label;badge.style.cssText="display:inline-flex;align-items:center;padding:4px 8px;border-radius:18px;font-size:.7rem;font-weight:800;color:"+trade.color+";background:"+trade.bg+";border-left:3px solid "+trade.border;titleLine.append(badge);}entry.append(titleLine);
   const date=document.createElement("div");date.className="post-date";date.dataset.createdAt=post.created_at||post.updated_at||"";if(post.updated_at&&post.created_at&&post.updated_at!==post.created_at)date.dataset.updatedAt=post.updated_at;date.style.cssText="font-size:.82rem;color:#68776f;margin:0 0 10px";
   const body=document.createElement("div");body.className="post-body";renderBody(body,localizedPostField(post,"body"),article);
   entry.append(tag,titleLine,date);const isTargetHitClosed=String(post.trade_status||"").toLowerCase()==="target_hit_closed";const tradeStartDate=post.trade_started_on||(isTargetHitClosed?(threadStartFallback||String(post.created_at||"").slice(0,10)):null);if(showTradeDates&&isTargetHitClosed&&(tradeStartDate||post.trade_closed_on)){const tradeDates=document.createElement("div");tradeDates.className="trade-date-details";tradeDates.style.cssText="font-size:.84rem;color:#46564c;margin:-4px 0 10px;display:grid;gap:4px";if(tradeStartDate){const started=document.createElement("div");started.dataset.tradeDateType="opened";started.textContent=(document.documentElement.lang==="te"?"ట్రేడ్ ప్రారంభ తేదీ: ":document.documentElement.lang==="hi"?"ट्रेड शुरू होने की तारीख: ":"Trade Opened / Started on: ")+formatTradeDate(tradeStartDate);tradeDates.append(started);}if(post.trade_closed_on){const closed=document.createElement("div");closed.dataset.tradeDateType="closed";closed.textContent=(document.documentElement.lang==="te"?"టార్గెట్ చేరి ట్రేడ్ ముగిసిన తేదీ: ":document.documentElement.lang==="hi"?"लक्ष्य प्राप्त होने और ट्रेड बंद होने की तारीख: ":"Target Hit and Trade closed on: ")+formatTradeDate(post.trade_closed_on);tradeDates.append(closed);}entry.append(tradeDates);}entry.append(body);
   if(["nifty","stocks","sensex","bank-nifty","bitcoin","gold","crude-oil"].includes(category)){
    const disclaimer=document.createElement("aside");disclaimer.className="post-market-disclaimer";disclaimer.setAttribute("aria-label","Market disclaimer");disclaimer.style.cssText="margin:18px 0 3px;padding:15px 17px;border:1px solid #d7e2d9;border-left:5px solid #c18a22;border-radius:9px;background:#f2f7f3;color:#263b2e;font-size:16px;font-weight:700;line-height:1.7";
    const disclaimerTitle=document.createElement("strong");disclaimerTitle.dataset.en="Market Disclaimer";disclaimerTitle.textContent="Market Disclaimer";disclaimerTitle.style.cssText="display:block;margin-bottom:7px;color:#244b33;font-size:16px;font-weight:800;letter-spacing:.01em;text-transform:none";
    const disclaimerText=document.createElement("p");disclaimerText.style.cssText="margin:0;color:#263b2e;font-size:16px;font-weight:700;line-height:1.7";
    disclaimerText.dataset.en=["bitcoin","gold","crude-oil"].includes(category)
     ?"This content is shared solely for educational and informational purposes and does not constitute investment advice. Global markets are subject to volatility, currency fluctuations, and financial risks. Always assess the risks independently and prioritise protecting your capital."
     :"This post is for educational and informational purposes only, not investment advice or a trading recommendation. Markets involve risk, and your capital is at risk. Do your own research, follow proper risk management, and never risk money you cannot afford to lose.";
    disclaimerText.textContent=disclaimerText.dataset.en;disclaimer.append(disclaimerTitle,disclaimerText);entry.append(disclaimer);
   }
   article.append(entry);updatePostDateLabels();addCommentsSection(article,post);
  }
  const publishedTime=post=>{const raw=String(post.created_at||"").trim();if(!raw)return 0;const normalized=/Z$|[+-][0-9]{2}:[0-9]{2}$/.test(raw)?raw:raw.replace(" ","T")+"Z";const value=Date.parse(normalized);return Number.isFinite(value)?value:0;};
  const threadTime=post=>Math.max(publishedTime(post),...(children.get(String(post.id))||[]).map(threadTime));
  roots.sort((a,b)=>threadTime(b)-threadTime(a)||publishedTime(b)-publishedTime(a)||Number(b.id||0)-Number(a.id||0));
  const rendered=new Set();
  function renderStoryThread(post,container){
   const article=document.createElement("article");article.className="nifty-post nb-post-thread";article.id=post.slug;article.dataset.tradeStatus=String(post.trade_status||"").toLowerCase();const threadCardStyles={active:{border:"#16834a",background:"#edf8f0"},target_hit_closed:{border:"#d69a19",background:"#fff8e7"},stop_loss:{border:"#d34b4b",background:"#fff0f0"},trade_closed:{border:"#64748b",background:"#f1f3f5"},completed:{border:"#64748b",background:"#f1f3f5"},educational_chart:{border:"#477fc4",background:"#eef5ff"},market_view:{border:"#8060b5",background:"#f5f0fc"}};const threadStyle=threadCardStyles[String(post.trade_status||"").toLowerCase()];if(threadStyle)article.style.cssText="border:1px solid "+threadStyle.border+";border-left:7px solid "+threadStyle.border+";background:"+threadStyle.background+";border-radius:12px;padding:14px;margin-bottom:18px";
   const thread=[post],queue=[...(children.get(String(post.id))||[])];
   while(queue.length){const child=queue.shift();thread.push(child);(children.get(String(child.id))||[]).forEach(next=>queue.push(next));}
   thread.sort((a,b)=>publishedTime(b)-publishedTime(a)||Number(b.id||0)-Number(a.id||0));
   const threadStartFallback=post.trade_started_on||String(post.created_at||"").slice(0,10);thread.forEach((item,index)=>addEntry(article,item,!!item.parent_post_id,threadStartFallback,index===0));
   const share=document.createElement("button");share.type="button";share.textContent=document.documentElement.lang==="te"?"పోస్ట్ షేర్ చేయండి":document.documentElement.lang==="hi"?"पोस्ट साझा करें":"Share post";share.setAttribute("aria-label","Share "+(post.title||"post"));share.style.cssText="margin-top:12px;padding:8px 12px;border:1px solid #b9cbbf;border-radius:7px;background:#fff;color:#17613b;font:inherit;cursor:pointer";
   share.addEventListener("click",async()=>{const url=location.origin+location.pathname+"#"+encodeURIComponent(post.slug);try{if(navigator.share){await navigator.share({title:post.title||"Neti Bharatam",url});}else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);share.textContent=document.documentElement.lang==="te"?"లింక్ కాపీ అయింది":document.documentElement.lang==="hi"?"लिंक कॉपी हो गया":"Link copied";}else{window.prompt("Copy this post link:",url);}}catch(error){if(error.name!=="AbortError")window.prompt("Copy this post link:",url);}});article.append(share);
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
   const prettyDate=key=>key==="unknown"?"":new Intl.DateTimeFormat(document.documentElement.lang==="te"?"te-IN":document.documentElement.lang==="hi"?"hi-IN":"en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"long",year:"numeric"}).format(new Date(key+"T12:00:00+05:30"));
   const latestHeading=document.createElement("h3");latestHeading.className="nb-library-heading";latestHeading.dataset.libraryLabel="latest";latestHeading.textContent=document.documentElement.lang==="te"?"తాజా కథ":document.documentElement.lang==="hi"?"नवीनतम कहानी":"Latest Story";latestHeading.style.cssText="margin:22px 0 12px;padding-bottom:8px;border-bottom:2px solid #dce9df;color:#17613b";root.append(latestHeading);
   renderStoryThread(roots[0],root);
   if(roots.length>1){
    const previousHeading=document.createElement("h3");previousHeading.className="nb-library-heading";previousHeading.dataset.libraryLabel="previous";previousHeading.textContent=document.documentElement.lang==="te"?"గత కథలు":document.documentElement.lang==="hi"?"पिछली कहानियाँ":"Previous Stories";previousHeading.style.cssText="margin:28px 0 12px;padding-bottom:8px;border-bottom:2px solid #dce9df;color:#17613b";root.append(previousHeading);
    const months=new Map();
    roots.slice(1).forEach(post=>{const key=dateKey(post),month=key==="unknown"?"unknown":key.slice(0,7);if(!months.has(month))months.set(month,[]);months.get(month).push(post);});
    for(const [month,monthPosts] of months){
     const monthHeading=document.createElement("h4");monthHeading.className="nb-library-month";monthHeading.dataset.monthKey=month;
     monthHeading.textContent=month==="unknown"?(document.documentElement.lang==="te"?"ఇతర తేదీలు":document.documentElement.lang==="hi"?"अन्य तिथियाँ":"Other dates"):new Intl.DateTimeFormat(document.documentElement.lang==="te"?"te-IN":document.documentElement.lang==="hi"?"hi-IN":"en-IN",{month:"long",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(month+"-01T12:00:00+05:30"));
     monthHeading.style.cssText="margin:18px 0 8px;color:#52635a";root.append(monthHeading);
     monthPosts.forEach(post=>{
      const key=dateKey(post),details=document.createElement("details");details.className="nb-previous-story";details.style.cssText="margin:8px 0;border:1px solid #dce7e0;border-radius:9px;background:#fff;overflow:hidden";
      const summary=document.createElement("summary");summary.style.cssText="padding:13px 15px;cursor:pointer;font-weight:650;color:#245b3d";
      const date=document.createElement("span");date.textContent=prettyDate(key);date.style.cssText="display:block;font-size:.78rem;font-weight:500;color:#718078;margin-bottom:4px";
      const title=document.createElement("span");title.textContent=localizedPostField(post,"title")||"Story";
      summary.append(date,title);details.append(summary);
      const content=document.createElement("div");content.style.cssText="padding:0 12px 12px";
      renderStoryThread(post,content);details.append(content);
      if(location.hash==="#"+post.slug)details.open=true;
      root.append(details);
     });
    }
   }
   const refreshLibraryLanguage=()=>{
    const te=document.documentElement.lang==="te",hi=document.documentElement.lang==="hi";
    root.querySelectorAll('[data-library-label="latest"]').forEach(el=>el.textContent=te?"తాజా కథ":hi?"नवीनतम कहानी":"Latest Story");
    root.querySelectorAll('[data-library-label="previous"]').forEach(el=>el.textContent=te?"గత కథలు":hi?"पिछली कहानियाँ":"Previous Stories");
    root.querySelectorAll(".nb-library-month").forEach(el=>{const key=el.dataset.monthKey;el.textContent=key==="unknown"?(te?"ఇతర తేదీలు":hi?"अन्य तिथियाँ":"Other dates"):new Intl.DateTimeFormat(te?"te-IN":hi?"hi-IN":"en-IN",{month:"long",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(key+"-01T12:00:00+05:30"));});
    root.querySelectorAll(".nb-previous-story summary").forEach(summary=>{const date=summary.querySelector("span");const title=summary.querySelectorAll("span")[1];const post=roots.find(p=>p.slug===summary.parentElement.querySelector("article")?.id);if(post&&title)title.textContent=localizedPostField(post,"title")||"Story";if(date){const article=summary.parentElement.querySelector("article");const postForDate=roots.find(p=>p.slug===article?.id);if(postForDate)date.textContent=prettyDate(dateKey(postForDate));}});
   };
   refreshLibraryLanguage();
   new MutationObserver(refreshLibraryLanguage).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  }else{
   roots.forEach(post=>renderStoryThread(post,root));
  }
  posts.filter(post=>post.parent_post_id&&!byId.has(String(post.parent_post_id))).sort((a,b)=>publishedTime(b)-publishedTime(a)||Number(b.id||0)-Number(a.id||0)).forEach(post=>{if(rendered.has(String(post.id)))return;const article=document.createElement("article");article.className="nifty-post nb-post-thread";article.dataset.tradeStatus=String(post.trade_status||"").toLowerCase();addEntry(article,post,true,post.trade_started_on||String(post.created_at||"").slice(0,10));root.append(article);});
  const selectedLanguage=document.documentElement.lang||"en";
  if(selectedLanguage==="te"||selectedLanguage==="hi"){
   const runKey=selectedLanguage+":"+posts.length+":"+String(posts[0]?.id||"")+":"+String(posts[posts.length-1]?.id||"")+":"+String(posts[0]?.updated_at||"");
   if(root.dataset.translationRunKey!==runKey){
    root.dataset.translationRunKey=runKey;
    const pendingTranslations=posts.filter(item=>item.slug&&(!item["title_"+selectedLanguage]||!item["body_"+selectedLanguage])).slice(0,6); // Only the newest few; the server cron translates the rest.
    if(pendingTranslations.length){
     const notice=document.createElement("p");notice.className="nb-translation-notice";notice.textContent=selectedLanguage==="hi"?"कुछ पुराने पोस्ट का अनुवाद तैयार हो रहा है; तब तक मूल अंग्रेज़ी सामग्री दिखाई दे सकती है।":"కొన్ని పాత పోస్టుల అనువాదం సిద్ధమవుతోంది; అప్పటివరకు అసలు ఆంగ్ల కంటెంట్ కనిపించవచ్చు.";notice.style.cssText="margin:8px 0;padding:9px 12px;border:1px solid #e5d8b7;border-radius:7px;background:#fffaf0;color:#70551c;font-size:.88rem";root.prepend(notice);
     (async()=>{
      let cursor=0;
      const workers=Array.from({length:Math.min(2,pendingTranslations.length)},async()=>{
       while(cursor<pendingTranslations.length){
        const item=pendingTranslations[cursor++];
        try{await fetch(API_BASE+"/posts/"+encodeURIComponent(item.slug)+"?lang="+encodeURIComponent(selectedLanguage));}catch(error){}
       }
      });
      await Promise.all(workers);
      if(document.documentElement.lang===selectedLanguage){
       root.dataset.postsSignature="";
       await fetchAndRenderPosts();
      }else notice.remove();
     })();
    }
   }
  }
  if(location.hash&&!root.dataset.hashHandled){root.dataset.hashHandled="1";const target=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(target&&root.contains(target))setTimeout(()=>target.scrollIntoView({behavior:"smooth",block:"start"}),80);}
 }catch{if(!root.children.length)root.textContent="Updates are temporarily unavailable. Please try again later.";}
}
new MutationObserver(()=>{root.dataset.translationRunKey="";root.dataset.postsSignature="";fetchAndRenderPosts();}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
fetchAndRenderPosts();
// Refresh category feeds every 20 minutes; edge caching reduces repeat D1 reads.
let refreshTimer=setInterval(()=>{if(!document.hidden)fetchAndRenderPosts();},20*60*1000);
})();