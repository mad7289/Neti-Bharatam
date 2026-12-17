"use strict";
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  let payload={};
  try{payload=event.data?event.data.json():{};}catch{payload={body:event.data?event.data.text():""};}
  const title=String(payload.title||"Neti Bharatam update");
  const options={body:String(payload.body||"A new update is available."),tag:String(payload.tag||payload.event_id||"netibharatam-update"),renotify:false,data:{url:String(payload.url||"/")}};
  event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||"/",self.location.origin).href;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of windows){
      if(new URL(client.url).origin===self.location.origin){
        await client.focus();
        if("navigate" in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
