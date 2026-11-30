(function(){
const root=document.getElementById("categoryPosts");if(!root)return;
const category=root.dataset.category;
function enableImageLightbox(img){
 img.style.cursor="zoom-in";img.tabIndex=0;img.setAttribute("role","button");img.setAttribute("aria-label",(img.alt||"Image")+" — open full size");
 function open(){
  let overlay=document.getElementById("nb-image-lightbox");
  if(!overlay){
   overlay=document.createElement("div");overlay.id="nb-image-lightbox";
   overlay.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;overflow:hidden;padding:24px;box-sizing:border-box;touch-action:none";
   overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Image preview");
   const full=document.createElement("img");full.id="nb-lightbox-image";full.draggable=false;full.style.cssText="max-width:96vw;max-height:92vh;width:auto;height:auto;object-fit:contain;border-radius:6px;box-shadow:0 8px 40px rgba(0,0,0,.45);transform-origin:center center;transform:translate(0px,0px) scale(1);cursor:grab;user-select:none;touch-action:none";
   const close=document.createElement("button");close.type="button";close.textContent="×";close.setAttribute("aria-label","Close image");close.style.cssText="position:absolute;top:12px;right:18px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;color:#111;font-size:32px;line-height:1;cursor:pointer;z-index:2";
   const hint=document.createElement("div");hint.textContent="Scroll to zoom • Drag to move";hint.style.cssText="position:absolute;bottom:14px;left:50%;transform:translateX(-50%);color:#fff;background:rgba(0,0,0,.55);padding:7px 12px;border-radius:20px;font:13px Arial,sans-serif;pointer-events:none;white-space:nowrap";
   close.addEventListener("click",closeLightbox);overlay.addEventListener("click",e=>{if(e.target===overlay)closeLightbox();});
   overlay.addEventListener("wheel",e=>{if(overlay.style.display==="none")return;e.preventDefault();const image=overlay.querySelector("#nb-lightbox-image");let scale=Number(image.dataset.scale||1);scale=Math.min(6,Math.max(.5,scale*(e.deltaY<0?1.15:1/1.15)));image.dataset.scale=String(scale);image.style.transform="translate("+Number(image.dataset.x||0)+"px,"+Number(image.dataset.y||0)+"px) scale("+scale+")";image.style.cursor=scale>1?"grab":"default";},{passive:false});
   let dragging=false,startX=0,startY=0,baseX=0,baseY=0;
   full.addEventListener("pointerdown",e=>{if(Number(full.dataset.scale||1)<=1)return;dragging=true;startX=e.clientX;startY=e.clientY;baseX=Number(full.dataset.x||0);baseY=Number(full.dataset.y||0);full.setPointerCapture(e.pointerId);full.style.cursor="grabbing";});
   full.addEventListener("pointermove",e=>{if(!dragging)return;const x=baseX+e.clientX-startX,y=baseY+e.clientY-startY;full.dataset.x=String(x);full.dataset.y=String(y);full.style.transform="translate("+x+"px,"+y+"px) scale("+Number(full.dataset.scale||1)+")";});
   const stopDrag=()=>{dragging=false;if(Number(full.dataset.scale||1)>1)full.style.cursor="grab";};full.addEventListener("pointerup",stopDrag);full.addEventListener("pointercancel",stopDrag);
   overlay.append(full,close,hint);document.body.append(overlay);
  }
  const full=overlay.querySelector("#nb-lightbox-image");full.src=img.currentSrc||img.src;full.alt=img.alt||"";full.dataset.scale="1";full.dataset.x="0";full.dataset.y="0";full.style.transform="translate(0px,0px) scale(1)";full.style.cursor="default";
  overlay.style.display="flex";document.body.style.overflow="hidden";overlay.querySelector("button").focus();
 }
 function closeLightbox(){const overlay=document.getElementById("nb-image-lightbox");if(overlay){overlay.style.display="none";document.body.style.overflow="";}img.focus();}
 img.addEventListener("click",open);
 img.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open();}});
 if(!window.__nbLightboxEscape){window.__nbLightboxEscape=true;document.addEventListener("keydown",e=>{if(e.key==="Escape"){const overlay=document.getElementById("nb-image-lightbox");if(overlay&&overlay.style.display!=="none"){overlay.style.display="none";document.body.style.overflow="";}}});}
}
function renderBody(container,source){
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
  if(imageMatch){const img=document.createElement("img");img.src=imageMatch[2];img.alt=imageMatch[1];img.loading="lazy";img.decoding="async";img.style.cssText="display:block;max-width:100%;height:auto;max-height:650px;object-fit:contain;border-radius:10px;margin:12px auto";enableImageLightbox(img);container.append(img);i++;continue;}
  if(line){const p=document.createElement("p");p.textContent=line;container.append(p);}i++;
 }
}
(async()=>{try{const response=await fetch("https://netibharatam-api.vmadhu430.workers.dev/posts?category="+encodeURIComponent(category));if(!response.ok)throw new Error();const data=await response.json();root.replaceChildren();const posts=data.posts||[];
 if(!posts.length){const empty=document.createElement("div");empty.className="posts-message";empty.textContent="No updates have been published yet.";root.append(empty);return;}
 posts.forEach(post=>{const article=document.createElement("article");article.className="nifty-post";const h=document.createElement("h3");h.textContent=post.title||"Update";const date=document.createElement("div");date.className="post-date";date.textContent=post.created_at?new Date(post.created_at.replace(" ","T")+"Z").toLocaleString():"";const body=document.createElement("div");body.className="post-body";renderBody(body,post.body);article.append(h,date,body);root.append(article);});
 }catch{root.textContent="Updates are temporarily unavailable. Please try again later.";}})();
})();