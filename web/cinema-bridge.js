/* Shared browser transport. Business records always stay in Open Watch Cinema. */
(()=>{'use strict';
const delay=(ms,signal)=>new Promise(resolve=>{const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',finish);resolve()},timer=setTimeout(finish,ms);signal?.addEventListener('abort',finish,{once:true})});
function createClient({base,token,onUnauthorized=()=>{}}){
 const url=new URL(base,location.href);
 if(url.protocol!=='https:'&&!(['localhost','127.0.0.1'].includes(url.hostname)&&url.protocol==='http:'))throw Error('请使用 HTTPS 影院地址');
 if(url.username||url.password||url.search||url.hash)throw Error('影院地址不能包含凭据、查询参数或片段');
 base=url.href.replace(/\/$/,'');let closed=false;const tickets=new Map(),controllers=new Set();
 async function fetchResponse(path,{body,method='GET',signal,...options},consume){
  if(closed)throw Error('影院连接已断开');
  if(!path.startsWith('/')||path.startsWith('//')||path.includes('..'))throw Error('影院接口路径无效');
  const controller=new AbortController();controllers.add(controller);const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  try{
   const response=await fetch(base+path,{...options,method,body,headers:{...options.headers,Authorization:'Bearer '+token},signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
   const data=await consume(response);
   if(response.status===401){close();onUnauthorized();}
   return data;
  }finally{controllers.delete(controller);signal?.removeEventListener('abort',abort)}
 }
 function raw(path,options){
  return fetchResponse(path,options,async response=>({
   status:response.status,body:response.body?await response.blob():null,headers:[...response.headers]
  }));
 }
 async function request(path,{body,headers,...options}={}){
  const {data,ok,status}=await fetchResponse(path,{...options,body:body===undefined?undefined:JSON.stringify(body),headers:{'Content-Type':'application/json',...headers}},async response=>({
   data:await response.json().catch(()=>({})),ok:response.ok,status:response.status
  }));
  if(!ok){const error=Error(data.detail||data.error||'影院请求失败');error.status=status;error.data=data;throw error;}
  return data;
 }
 async function ticket(path,force=false,workspace=false){
  const resource=String(path).replace(/^\/api\//,'');
  if(!/^media\/[a-f0-9]{24}\/(stream|subtitles\/[A-Za-z0-9_-]+)$/.test(resource))throw Error('影院资源路径无效');
  const key=workspace?'workspace:'+resource:resource;
  const existing=tickets.get(key);
  if(existing&&(existing.pending||(!force&&existing.until>Date.now()+300000)))return existing.promise;
  const slot={until:Infinity,pending:true};slot.promise=request('/resource-tickets',{method:'POST',body:{path:resource,...(workspace?{workspace:true}:{})}}).then(data=>{slot.pending=false;slot.until=data.expiresAt*1000;return {...data,url:new URL(data.url,url.origin).href}}).catch(error=>{if(tickets.get(key)===slot)tickets.delete(key);throw error});tickets.set(key,slot);return slot.promise;
 }
 function events(onEvent,onState=()=>{}){
  const controller=new AbortController();controllers.add(controller);let attempt=0;
  (async()=>{while(!closed&&!controller.signal.aborted){let reader;
   try{onState(attempt?'正在重连':'正在连接');const response=await fetch(base+'/api/events',{headers:{Authorization:'Bearer '+token,Accept:'text/event-stream'},signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(response.status===401){close();onUnauthorized();break}if(!response.ok)throw Error('实时连接失败');
    reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';onState('实时连接已建立');
    // Each connection starts with a database catch-up, because pinned SSE is invalidation-only.
    await onEvent({type:'reconnected'});attempt=0;
    while(!closed&&!controller.signal.aborted){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true}).replace(/\r/g,'');let boundary;
     while((boundary=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);if(frame.includes('event: auth-expired')){close();onUnauthorized();return}
      const raw=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');if(raw){let data;try{data=JSON.parse(raw)}catch{continue}await onEvent(data)}
     }if(buffer.length>1024*1024)throw Error('实时数据过大');
    }
   }catch(error){if(controller.signal.aborted||closed)break;onState('连接中断，等待重连')}
   finally{await reader?.cancel().catch(()=>{})}
   if(!closed&&!controller.signal.aborted)await delay(Math.min(15000,1000*2**Math.min(attempt++,4)),controller.signal);
  }} )().finally(()=>controllers.delete(controller));return ()=>{controller.abort();controllers.delete(controller)};
 }
 function close(){closed=true;token='';tickets.clear();for(const controller of controllers)controller.abort();controllers.clear()}
 return {request,raw,ticket,events,close,base,get closed(){return closed}};
}
function attachPlayer(video,item,client,{onError=()=>{}}={}){
 let disposed=false,timer=null,serial=0,recovering=false,trackId='',initialized=false,errorRetries=0,metadataHandler=null;const tracks=new Map();video.crossOrigin='anonymous';video.playsInline=true;video.preload='metadata';
 for(const track of item.subtitleTracks||[]){const node=document.createElement('track');node.kind='subtitles';node.label=track.label||track.language||track.id;node.srclang=track.language||'zh';video.append(node);tracks.set(track.id,{node,track})}
 async function subtitle(id,force=false){trackId=id;for(const [key,{node}] of tracks)node.track.mode=key===id?'showing':'disabled';if(!id)return;const entry=tracks.get(id);if(!entry)return;const t=await client.ticket(entry.track.url,force);if(disposed||trackId!==id)return;entry.node.src=t.url;entry.node.track.mode='showing'}
 async function refresh(force=false){const current=++serial;const t=await client.ticket(item.streamUrl,force);if(disposed||current!==serial)return;
  const position=video.currentTime||0,paused=video.paused,rate=video.playbackRate,volume=video.volume;const first=!initialized;initialized=true;
  if(video.src!==t.url){if(metadataHandler)video.removeEventListener('loadedmetadata',metadataHandler);metadataHandler=()=>{metadataHandler=null;if(disposed||current!==serial)return;video.currentTime=Math.min(position,video.duration||Infinity);video.playbackRate=rate;video.volume=volume;if(!first&&!paused)video.play().catch(onError)};video.addEventListener('loadedmetadata',metadataHandler,{once:true});video.src=t.url}
  if(trackId)await subtitle(trackId,force);clearTimeout(timer);timer=setTimeout(()=>refresh(true).catch(onError),Math.max(1000,t.expiresAt*1000-Date.now()-300000));
 }
 const recover=async()=>{if(disposed||recovering)return;recovering=true;try{await refresh(true)}catch(error){onError(error)}finally{recovering=false}};
 const failed=()=>{onError(Error('影片暂时无法播放，请检查网络及影片格式，或点击恢复播放地址'));if(errorRetries++<1)recover()};
 video.addEventListener('error',failed);window.addEventListener('online',recover);refresh().catch(onError);
 return {subtitle,renew:()=>refresh(true),dispose(){disposed=true;serial++;clearTimeout(timer);if(metadataHandler)video.removeEventListener('loadedmetadata',metadataHandler);window.removeEventListener('online',recover);video.removeEventListener('error',failed);video.pause();video.removeAttribute('src');for(const {node} of tracks.values())node.remove();video.load()}};
}
function mountWorkspace(client,{onClose=()=>{}}={}){
 const protocol='emoi-cinema-workspace';
 const location=new URL(client.base+'/workspace/index.html');
 const dialog=document.createElement('dialog'), frame=document.createElement('iframe'), close=document.createElement('button');
 dialog.setAttribute('aria-label','完整影院');
 dialog.style.cssText='width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#080b12;color:#fff';
 close.textContent='返回';close.type='button';
 close.style.cssText='margin:8px;padding:8px 14px;color:inherit;background:#242d42;border:1px solid #66748e;border-radius:8px';
 close.onclick=()=>dialog.close();
 frame.title='Open Watch Cinema';frame.referrerPolicy='no-referrer';frame.allow='fullscreen';
 frame.style.cssText='display:block;width:100%;height:calc(100% - 56px);border:0';
 const pending=new Map(),subscriptions=new Map();
 let active=true;
 function post(type,data){
  if(active)frame.contentWindow?.postMessage({protocol,type,...data},location.origin);
 }
 async function receive(event){
  if(event.origin!==location.origin||event.source!==frame.contentWindow||event.data?.protocol!==protocol)return;
  const {type,id,path,options,force}=event.data;
  if(type==='ready'){post('connect');return}
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return;
  if(type==='cancel'){pending.get(id)?.abort();return}
  if(type==='unsubscribe'){subscriptions.get(id)?.();subscriptions.delete(id);return}
  if(type==='subscribe'&&path==='/api/events'&&!subscriptions.size){
   const unsubscribe=client.events(result=>{
    if(result.type==='reconnected')post('event',{id,state:'open'});
    else post('event',{id,result});
   },state=>{if(state==='连接中断，等待重连')post('event',{id,state:'error'})});
   subscriptions.set(id,unsubscribe);return;
  }
  if(!['request','ticket'].includes(type)||typeof path!=='string'||!path.startsWith('/api/')||pending.has(id))return;
  const controller=new AbortController();pending.set(id,controller);
  try{
   const result=type==='ticket'?await client.ticket(path,force===true,true):
    await client.raw(path,{method:options?.method,body:options?.body,headers:options?.headers,signal:controller.signal});
   post('result',{id,result});
  }catch(error){if(!controller.signal.aborted)post('result',{id,error:error.message})}
  finally{pending.delete(id)}
 }
 function dispose(){
  if(!active)return;
  active=false;window.removeEventListener('message',receive);
  for(const controller of pending.values())controller.abort();
  for(const unsubscribe of subscriptions.values())unsubscribe();
  dialog.remove();onClose();
 }
 window.addEventListener('message',receive);
 dialog.addEventListener('close',dispose,{once:true});
 dialog.append(close,frame);document.body.append(dialog);
 frame.src=location.href;dialog.showModal();
 return dispose;
}
globalThis.CinemaBridge={createClient,attachPlayer,mountWorkspace};
})();
