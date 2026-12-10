(() => {
 const key="netibharatam-language";
 const hindi={"Education":"शिक्षा","Indian Markets":"भारतीय बाज़ार","Global Markets":"वैश्विक बाज़ार","About":"हमारे बारे में","Contact":"संपर्क","Privacy":"गोपनीयता","Latest News":"ताज़ा समाचार","TRENDING":"ट्रेंडिंग","Stories":"कहानियाँ","Science":"विज्ञान","Maths":"गणित","Career Guidance":"करियर मार्गदर्शन","Latest Story":"नवीनतम कहानी","Previous Stories":"पिछली कहानियाँ","Share post":"पोस्ट साझा करें","ORIGINAL UPDATE":"मूल अपडेट","CONTINUED UPDATE":"आगे का अपडेट","Published: ":"प्रकाशित: ","Post comment":"टिप्पणी पोस्ट करें","Comments ":"टिप्पणियाँ ","Today":"आज","Today's India. Tomorrow's Knowledge.":"आज का भारत। कल का ज्ञान।","Search all NetiBharatam posts":"Neti Bharatam की पोस्ट खोजें","NETI BHARATAM":"NETI BHARATAM","Nifty, Sensex, Bank Nifty and stock updates.":"निफ्टी, सेंसेक्स, बैंक निफ्टी और शेयर बाज़ार के अपडेट।","Choose a topic":"विषय चुनें","Nifty":"निफ्टी","Explore Nifty":"निफ्टी देखें","Stocks":"शेयर","Explore Stocks":"शेयर देखें","Sensex":"सेंसेक्स","Explore Sensex":"सेंसेक्स देखें","Bank Nifty":"बैंक निफ्टी","Explore Bank Nifty":"बैंक निफ्टी देखें","Bitcoin, gold and international market insights.":"बिटकॉइन, सोना और अंतरराष्ट्रीय बाज़ार की जानकारी।","Bitcoin":"बिटकॉइन","Explore Bitcoin":"बिटकॉइन देखें","Gold":"सोना","Explore Gold":"सोना देखें","Market updates and educational analysis.":"बाज़ार अपडेट और शैक्षिक विश्लेषण।","Banking-sector index updates and analysis.":"बैंकिंग क्षेत्र के सूचकांक के अपडेट और विश्लेषण।","Sensex updates and market insights.":"सेंसेक्स अपडेट और बाज़ार की जानकारी।","Company and stock-market updates.":"कंपनियों और शेयर बाज़ार के अपडेट।","Gold-market updates and educational insights.":"सोने के बाज़ार के अपडेट और शैक्षिक जानकारी।","Global digital-asset updates and explainers.":"वैश्विक डिजिटल संपत्ति के अपडेट और व्याख्याएँ।","← Back to Indian Markets":"← भारतीय बाज़ार पर वापस जाएँ","← Back to Global Markets":"← वैश्विक बाज़ार पर वापस जाएँ"};
 const marketPages=new Set(["indian-markets.html","global-markets.html","nifty.html","bank-nifty.html","sensex.html","stocks.html","bitcoin.html","gold.html"]);
 const pageName=(location.pathname.split("/").pop()||"index.html").toLowerCase();
 const hindiEnabled=marketPages.has(pageName);
 let lang="en";
 try{const saved=localStorage.getItem(key);if(saved==="te"||saved==="en"||(saved==="hi"&&hindiEnabled))lang=saved;}catch(e){}
 const button=document.getElementById("languageButton");
 const next=hindiEnabled?{en:"te",te:"hi",hi:"en"}:{en:"te",te:"en"};
 const labels={en:"తెలుగు",te:hindiEnabled?"हिन्दी":"English",hi:"English"};
 function translate(root){
  const nodes=[];if(root.nodeType===1&&root.matches("[data-en]"))nodes.push(root);
  if(root.querySelectorAll)nodes.push(...root.querySelectorAll("[data-en]"));
  nodes.forEach(el=>{const value=lang==="hi"?(el.dataset.hi||hindi[el.dataset.en]||el.dataset.en):el.dataset[lang]||el.dataset.en;if(value!==undefined&&el.textContent!==value)el.textContent=value;});
 }
 function apply(nextLang){lang=nextLang;document.documentElement.lang=lang;translate(document);if(button){button.textContent=labels[lang];button.setAttribute("aria-label","Switch language");}try{localStorage.setItem(key,lang);}catch(e){}}
 if(button)button.addEventListener("click",()=>apply(next[lang]));
 new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)translate(node);}))).observe(document.body,{childList:true,subtree:true});
 const year=document.getElementById("currentYear");if(year)year.textContent=new Date().getFullYear();
 apply(lang);
})();