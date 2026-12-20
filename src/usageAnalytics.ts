type UsageKind = 'open'|'start'|'resume'|'add'|'export';
const optKey='omoide-usage-optout-v1';
const idKey='omoide-usage-browser-v1';
const endpoint='https://omoide-theater-share.th-1043.chatgpt.site/analytics/event';
let disabled=false;
let opened=false;
try {
  const url=new URL(window.location.href);
  const action=url.searchParams.get('analytics');
  if(action==='off') localStorage.setItem(optKey,'1');
  if(action==='on') localStorage.removeItem(optKey);
  disabled=localStorage.getItem(optKey)==='1';
  if(action==='off'||action==='on'){
    url.searchParams.delete('analytics');
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  }
}catch{disabled=true}
export function analyticsDisabled(){return disabled}
export function trackUsage(kind:UsageKind){
  try {
    if(disabled||window.location.hash.startsWith('#share=')||window.location.hash.startsWith('#watch='))return;
    let browser=localStorage.getItem(idKey);
    if(!browser){browser=crypto.randomUUID();localStorage.setItem(idKey,browser)}
    void fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({browser,kind}),keepalive:true,credentials:'omit',referrerPolicy:'no-referrer'}).catch(()=>{});
  }catch{}
}
export function trackOpen(){
  if(opened||disabled||window.location.hash.startsWith('#share=')||window.location.hash.startsWith('#watch='))return;
  opened=true;trackUsage('open');
}

type UsagePage='home'|'create'|'shared'|'watch';
let lastPage:UsagePage|undefined;
// Only a fresh, one-use event ID is sent. No browser ID, link, or project data.
export function trackPage(page:UsagePage){
 try{
  if(disabled||lastPage===page)return;
  lastPage=page;
  void fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'page',page,event:crypto.randomUUID()}),keepalive:true,credentials:'omit',referrerPolicy:'no-referrer'}).catch(()=>{});
 }catch{}
}
