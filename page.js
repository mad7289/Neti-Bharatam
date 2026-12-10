(() => {
 const key="netibharatam-language";const hindi={"Education":"शिक्षा","Indian Markets":"भारतीय बाज़ार","Global Markets":"वैश्विक बाज़ार","About":"हमारे बारे में","Contact":"संपर्क","Privacy":"गोपनीयता","Latest News":"ताज़ा समाचार","TRENDING":"ट्रेंडिंग","Stories":"कहानियाँ","Science":"विज्ञान","Maths":"गणित","Career Guidance":"करियर मार्गदर्शन","Latest Story":"नवीनतम कहानी","Previous Stories":"पिछली कहानियाँ","Share post":"पोस्ट साझा करें","ORIGINAL UPDATE":"मूल अपडेट","CONTINUED UPDATE":"आगे का अपडेट","Published: ":"प्रकाशित: ","Post comment":"टिप्पणी पोस्ट करें","Comments ":"टिप्पणियाँ ","Today's India. Tomorrow's Knowledge.":"आज का भारत। कल का ज्ञान।","Search all NetiBharatam posts":"Neti Bharatam की पोस्ट खोजें"};let lang="en";
 try{const saved=localStorage.getItem(key);if(["en","te","hi"].includes(saved))lang=saved;}catch(e){}
 const button=document.getElementById("languageButton");
 const next={en:"te",te:"hi",hi:"en"};
 const labels={en:"తెలుగు",te:"हिन्दी",hi:"English"};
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