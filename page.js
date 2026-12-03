(() => {
 const key='netibharatam-language'; let lang='en';
 try { const saved=localStorage.getItem(key); if(saved==='en'||saved==='te') lang=saved; } catch(e) {}
 const button=document.getElementById('languageButton');
 function translate(root){ const nodes=[]; if(root.nodeType===1&&root.matches('[data-en][data-te]')) nodes.push(root); if(root.querySelectorAll) nodes.push(...root.querySelectorAll('[data-en][data-te]')); nodes.forEach(el=>{const value=el.dataset[lang];if(value!==undefined&&el.textContent!==value)el.textContent=value;}); }
 function applyLanguage(next){ lang=next; document.documentElement.lang=lang; translate(document); button.textContent=lang==='en'?'తెలుగు':'English'; button.setAttribute('aria-label',lang==='en'?'Switch to Telugu':'Switch to English'); try{localStorage.setItem(key,lang);}catch(e){} }
 // Also translate content moved or added after initial page setup (for example, the Stories sidebar).
 new MutationObserver(records=>{records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)translate(node);}));}).observe(document.body,{childList:true,subtree:true});
 button.addEventListener('click',()=>applyLanguage(lang==='en'?'te':'en'));
 const year=document.getElementById('currentYear'); if(year) year.textContent=new Date().getFullYear();
 applyLanguage(lang);
})();