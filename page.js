(() => {
 "use strict";
 const key="netibharatam-language";
 const hindi={
  "Education":"शिक्षा","News":"समाचार","EXPLORE":"अन्वेषण","Trading Performance":"ट्रेडिंग प्रदर्शन","Gold & Global Market Indicators":"सोना और वैश्विक बाज़ार संकेतक","Indian Markets":"भारतीय बाज़ार","Global Markets":"वैश्विक बाज़ार","About":"हमारे बारे में","Contact":"संपर्क","Privacy":"गोपनीयता","Latest News":"ताज़ा समाचार","TRENDING":"ट्रेंडिंग","Stories":"कहानियाँ","Science":"विज्ञान","Maths":"गणित","Career Guidance":"करियर मार्गदर्शन","Latest Story":"नवीनतम कहानी","Previous Stories":"पिछली कहानियाँ","Share post":"पोस्ट साझा करें","ORIGINAL UPDATE":"मूल अपडेट","CONTINUED UPDATE":"आगे का अपडेट","Published: ":"प्रकाशित: ","Post comment":"टिप्पणी पोस्ट करें","Comments ":"टिप्पणियाँ ","Today":"आज","Today's India. Tomorrow's Knowledge.":"आज का भारत। कल का ज्ञान।","Search all NetiBharatam posts":"Neti Bharatam की पोस्ट खोजें","NETI BHARATAM":"NETI BHARATAM","Nifty, Sensex, Bank Nifty and stock updates.":"निफ्टी, सेंसेक्स, बैंक निफ्टी और शेयर बाज़ार के अपडेट।","Choose a topic":"विषय चुनें","Nifty":"निफ्टी","Explore Nifty":"निफ्टी देखें","Stocks":"शेयर","Explore Stocks":"शेयर देखें","Sensex":"सेंसेक्स","Explore Sensex":"सेंसेक्स देखें","Bank Nifty":"बैंक निफ्टी","Explore Bank Nifty":"बैंक निफ्टी देखें","Bitcoin, gold and international market insights.":"बिटकॉइन, सोना और अंतरराष्ट्रीय बाज़ार की जानकारी।","Bitcoin":"बिटकॉइन","Explore Bitcoin":"बिटकॉइन देखें","Gold":"सोना","Explore Gold":"सोना देखें","Crude Oil":"कच्चा तेल","Explore Crude Oil":"कच्चा तेल देखें","Bitcoin, gold, crude oil and international market insights.":"बिटकॉइन, सोना, कच्चा तेल और अंतरराष्ट्रीय बाज़ार की जानकारी।","Crude-oil updates and global energy-market analysis.":"कच्चे तेल के अपडेट और वैश्विक ऊर्जा बाज़ार का विश्लेषण।","Market updates and educational analysis.":"बाज़ार अपडेट और शैक्षिक विश्लेषण।","Banking-sector index updates and analysis.":"बैंकिंग क्षेत्र के सूचकांक के अपडेट और विश्लेषण।","Sensex updates and market insights.":"सेंसेक्स अपडेट और बाज़ार की जानकारी।","Company and stock-market updates.":"कंपनियों और शेयर बाज़ार के अपडेट।","Gold-market updates and educational insights.":"सोने के बाज़ार के अपडेट और शैक्षिक जानकारी।","Global digital-asset updates and explainers.":"वैश्विक डिजिटल संपत्ति के अपडेट और व्याख्याएँ।","← Back to Indian Markets":"← भारतीय बाज़ार पर वापस जाएँ","← Back to Global Markets":"← वैश्विक बाज़ार पर वापस जाएँ","Latest Story":"नवीनतम कहानी","No updates have been published yet.":"अभी तक कोई अपडेट प्रकाशित नहीं हुआ है।","No approved comments yet.":"अभी तक कोई स्वीकृत टिप्पणी नहीं है।","Share post":"पोस्ट साझा करें","Search titles and post content":"शीर्षक और पोस्ट सामग्री खोजें","Post comment":"टिप्पणी पोस्ट करें","Translate":"अनुवाद करें"
 };
 const telugu={
  "Education":"విద్య","News":"వార్తలు","Trading Performance":"ట్రేడింగ్ పనితీరు","Gold & Global Market Indicators":"బంగారం & ప్రపంచ మార్కెట్ సూచికలు","Indian Markets":"భారత మార్కెట్లు","Global Markets":"ప్రపంచ మార్కెట్లు","About":"మా గురించి","Contact":"సంప్రదించండి","Privacy":"గోప్యత","Latest News":"తాజా వార్తలు","TRENDING":"ట్రెండింగ్","Stories":"కథలు","Science":"విజ్ఞానం","Maths":"గణితం","Career Guidance":"కెరీర్ మార్గదర్శనం","Latest Story":"తాజా కథ","Previous Stories":"గత కథలు","Share post":"పోస్ట్ షేర్ చేయండి","ORIGINAL UPDATE":"ప్రధాన అప్‌డేట్","CONTINUED UPDATE":"కొనసాగింపు అప్‌డేట్","Published: ":"ప్రచురణ: ","Post comment":"వ్యాఖ్య పంపండి","Comments ":"వ్యాఖ్యలు ","Today's India. Tomorrow's Knowledge.":"నేటి భారతం. రేపటి జ్ఞానం.","Search all NetiBharatam posts":"నేటి భారతం పోస్టులను వెతకండి","NETI BHARATAM":"నేటి భారతం","Choose a topic":"ఒక అంశాన్ని ఎంచుకోండి","Nifty":"నిఫ్టీ","Stocks":"స్టాక్స్","Sensex":"సెన్సెక్స్","Bank Nifty":"బ్యాంక్ నిఫ్టీ","Bitcoin":"బిట్‌కాయిన్","Gold":"బంగారం","Crude Oil":"ముడి చమురు","Explore Crude Oil":"ముడి చమురు చూడండి","Bitcoin, gold, crude oil and international market insights.":"బిట్‌కాయిన్, బంగారం, ముడి చమురు మరియు అంతర్జాతీయ మార్కెట్ సమాచారం.","Crude-oil updates and global energy-market analysis.":"ముడి చమురు అప్‌డేట్స్ మరియు ప్రపంచ ఇంధన మార్కెట్ విశ్లేషణ.","Translate":"అనువదించండి"
 };
 const langNames={en:"English",te:"తెలుగు",hi:"हिंदी"};
 let lang="en";
 try{const saved=localStorage.getItem(key);if(["en","te","hi"].includes(saved))lang=saved;}catch(e){}
 const primaryNav=document.querySelector(".category-nav");
 if(primaryNav){
  if(!primaryNav.querySelector(".home-nav")){
   const home=document.createElement("a");home.className="nav-button home-nav";home.href="index.html";home.innerHTML='<span class="nav-icon" aria-hidden="true">⌂</span><span data-en="Home" data-te="హోమ్" data-hi="होम">Home</span>';primaryNav.prepend(home);
  }
  if(!primaryNav.querySelector(".news-nav")){
   const news=document.createElement("a");news.className="nav-button news-nav";news.href="news.html";news.innerHTML='<span class="nav-icon" aria-hidden="true">📰</span><span data-en="News" data-te="వార్తలు" data-hi="समाचार">News</span>';primaryNav.append(news);
  }
 }
 // Automatically mark the current section and exact sub-page in the shared navigation.
 const currentPage=(()=>{const part=window.location.pathname.split("/").filter(Boolean).pop()||"index";return part.replace(/\.html$/i,"").toLowerCase();})();
 const parentByPage={
  index:"index",home:"index",
  education:"education",stories:"education","career-guidance":"education",science:"education",maths:"education",
  "indian-markets":"indian-markets",nifty:"indian-markets",stocks:"indian-markets",sensex:"indian-markets","bank-nifty":"indian-markets",
  "global-markets":"global-markets",bitcoin:"global-markets",gold:"global-markets","crude-oil":"global-markets",
  news:"news","news-article":"news"
 };
 const activeSection=parentByPage[currentPage]||currentPage;
 function navTarget(link){try{return new URL(link.getAttribute("href"),window.location.href).pathname.split("/").filter(Boolean).pop()?.replace(/\.html$/i,"").toLowerCase()||"index";}catch(e){return "";}}
 document.querySelectorAll(".category-nav .nav-button").forEach(link=>{
  const active=navTarget(link)===activeSection;
  if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
 });
 document.querySelectorAll(".section-subnav a").forEach(link=>{
  const active=navTarget(link)===currentPage;
  link.classList.toggle("active",active);
  if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
 });
 const oldButton=document.getElementById("languageButton");
 let controls=document.getElementById("nb-language-switcher");
 if(!controls&&oldButton){
  controls=document.createElement("div");controls.id="nb-language-switcher";controls.className="nb-language-switcher";controls.setAttribute("role","group");controls.setAttribute("aria-label","Choose website language");
  ["en","te","hi"].forEach(code=>{const button=document.createElement("button");button.type="button";button.dataset.language=code;button.textContent=langNames[code];button.addEventListener("click",()=>apply(code));controls.append(button);});
  oldButton.replaceWith(controls);
 }

 function translate(root){
  const nodes=[];
  if(root&&root.nodeType===1&&root.matches("[data-en]"))nodes.push(root);
  if(root&&root.querySelectorAll)nodes.push(...root.querySelectorAll("[data-en]"));
  nodes.forEach(el=>{
   if(el.children.length)return;
   const english=el.dataset.en||"";
   const autoValue=el.dataset["autoTranslated"+(lang==="hi"?"Hi":"Te")];
   const value=lang==="en"?english:lang==="te"?(el.dataset.te||telugu[english]||autoValue||english):(el.dataset.hi||hindi[english]||autoValue||english);
   if(el.textContent!==value)el.textContent=value;
  });
 }
 async function translateMissing(root,language){
  if(language==="en")return;
  const dictionary=language==="te"?telugu:hindi;
  const nodes=[];
  if(root&&root.nodeType===1&&root.matches("[data-en]"))nodes.push(root);
  if(root&&root.querySelectorAll)nodes.push(...root.querySelectorAll("[data-en]"));
  const autoKey="autoTranslated"+(language==="hi"?"Hi":"Te");
  const cacheKey=text=>"nb-ui-translation:"+language+":"+text;
  const pending=[];
  nodes.forEach(el=>{
   if(el.children.length||el.dataset[language]||dictionary[el.dataset.en||""]||el.dataset[autoKey])return;
   const english=String(el.dataset.en||"").trim();if(!english)return;
   let cached="";try{cached=localStorage.getItem(cacheKey(english))||"";}catch(e){}
   if(cached){el.dataset[autoKey]=cached;el.textContent=cached;}else pending.push(el);
  });
  for(let offset=0;offset<pending.length;offset+=30){
   const batch=pending.slice(offset,offset+30),texts=batch.map(el=>el.dataset.en||"");
   try{
    const response=await fetch(window.NB_API+"/translate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({texts,target_lang:language})});
    if(!response.ok)continue;
    const data=await response.json(),values=Array.isArray(data.translations)?data.translations:[];
    if(document.documentElement.lang!==language)continue;
    batch.forEach((el,index)=>{const value=String(values[index]||"").trim();if(value&&el.isConnected){el.dataset[autoKey]=value;el.dataset.autoTranslatedLang=language;el.textContent=value;try{localStorage.setItem(cacheKey(texts[index]),value);}catch(e){}}});
   }catch(e){}
  }
 }
 function apply(next){
  if(!["en","te","hi"].includes(next))return;
  lang=next;document.documentElement.lang=lang;translate(document);translateMissing(document,lang);
  controls?.querySelectorAll("button[data-language]").forEach(button=>{
   const active=button.dataset.language===lang;button.setAttribute("aria-pressed",String(active));button.classList.toggle("active",active);
  });
  try{localStorage.setItem(key,lang);}catch(e){}
  document.dispatchEvent(new CustomEvent("nb:languagechange",{detail:{language:lang}}));
 }
 if(controls&&!oldButton){controls.querySelectorAll("button[data-language]").forEach(button=>button.addEventListener("click",()=>apply(button.dataset.language)));}
 new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1){translate(node);translateMissing(node,lang);}}))).observe(document.body,{childList:true,subtree:true});
 // Measure the mobile header stack so the subpage strip sticks exactly below it,
 // even when the logo, language controls or translated category labels change height.
 function updateMobileNavigationOffsets(){
  const mobile=window.matchMedia("(max-width:700px)").matches;
  if(!mobile){
   document.documentElement.style.removeProperty("--nb-mobile-trending-height");
   document.documentElement.style.removeProperty("--nb-mobile-header-height");
   return;
  }
  const trending=document.querySelector(".trending-bar");
  const header=document.querySelector(".site-header");
  if(trending)document.documentElement.style.setProperty("--nb-mobile-trending-height",Math.ceil(trending.getBoundingClientRect().height)+"px");
  if(header)document.documentElement.style.setProperty("--nb-mobile-header-height",Math.ceil(header.getBoundingClientRect().height)+"px");
 }
 updateMobileNavigationOffsets();
 if("ResizeObserver" in window){
  const navResizeObserver=new ResizeObserver(updateMobileNavigationOffsets);
  [document.querySelector(".trending-bar"),document.querySelector(".site-header")].filter(Boolean).forEach(el=>navResizeObserver.observe(el));
 }
 window.addEventListener("resize",updateMobileNavigationOffsets,{passive:true});
 document.addEventListener("nb:languagechange",updateMobileNavigationOffsets);
 const year=document.getElementById("currentYear");if(year)year.textContent=new Date().getFullYear();
 apply(lang);
 document.documentElement.classList.remove("nb-lang-pending");
 window.NBSetLanguage=apply;
})();