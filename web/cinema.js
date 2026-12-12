/* Émoi's cinema page; the pinned Open Watch Cinema service owns media and rooms. */
(()=>{'use strict';
const $=(q,r=document)=>r.querySelector(q),el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const btn=(label,fn,cls='soft-button')=>{const n=el('button',cls,label);n.type='button';n.onclick=fn;return n};
let sharedClient=null,playerControl=null,notebook=null,stopEvents=null,closeWorkspace=null;
let ctx,root,epoch=0,poll=null,media=[],selected=null,room=null,rooms=[],guests=[],messages=[],video=null,lastPost=0,posting=Promise.resolve(),subtitleUrl=null,archiveSeen=new Set(),lastSeen=0;
const api=(path,options)=>ctx.relay.request('/emoi/cinema'+path,options);
const post=(path,body)=>ctx.relay.json('/emoi/cinema'+path,'POST',body);
const clock=ms=>`${Math.floor(ms/60000).toString().padStart(2,'0')}:${Math.floor(ms/1000%60).toString().padStart(2,'0')}`;
const readyKey=m=>'emoi-cinema-ready-'+m.id+'-'+m.size+'-'+m.modifiedAt;
const ready=m=>localStorage.getItem(readyKey(m))==='yes';
const action=(promise)=>Promise.resolve().then(promise).catch(e=>ctx.toast(e.message));

function leave(){closeWorkspace?.();closeWorkspace=null;stopEvents?.();stopEvents=null;notebook?.dispose();notebook=null;playerControl?.dispose();playerControl=null;sharedClient?.close();sharedClient=null;epoch++;clearInterval(poll);poll=null;if(video){video.pause();video.removeAttribute('src');video.load();video=null}if(subtitleUrl){URL.revokeObjectURL(subtitleUrl);subtitleUrl=null}root=null}

function render({host,toolbar,relay,toast}){leave();ctx={relay,toast};$('#pageAdd').hidden=true;toolbar.replaceChildren();root=el('div','cinema-page');host.append(root);$('#pageFoot').textContent='本机私人片库 · 观影资料按播放头解锁 · 已结束房间只读';
 if(!relay.enabled){root.append(el('p','cinema-hint','先在设置中连接自己的 Émoi 服务器，才能打开私人片库与观影房间。'));return}
 const current=epoch;root.append(el('p','cinema-hint','正在连接本机影院…'));action(async()=>{const status=await api('/status');if(current!==epoch)return;if(!status.connected){root.replaceChildren(el('p','cinema-hint','影院侧服务尚未启动。请使用包含 Node 24 与 FFmpeg 的 Émoi 运行端；影片保存在该运行端的私人持久目录。'));return}sharedClient=relay.cinemaClient();toolbar.append(btn('完整影院',()=>{if(!closeWorkspace)closeWorkspace=CinemaBridge.mountWorkspace(sharedClient,{onClose:()=>{closeWorkspace=null;if(root)refresh().catch(e=>ctx.toast(e.message))}})}));await refresh();stopEvents=sharedClient.events(async event=>{if(!root)return;if(event.type==='room'||event.type==='reconnected'||event.type==='ready')await refresh();else if(!event.roomId||event.roomId===room?.id)await refreshRoom()})});
 $('#workspaceDialog').addEventListener('close',leave,{once:true});
}

async function refresh(){const current=epoch;
 const beforeRoom=room?.id,beforeMedia=selected?.id;const [library,sessions,settings]=await Promise.all([api('/api/media'),api('/api/rooms'),api('/guests')]);if(current!==epoch)return;
 media=library.items;rooms=sessions.rooms;guests=settings.guests.filter(g=>g.room_id===sessions.activeRoom?.id).map(g=>g.agent);
 if(sessions.activeRoom)room=sessions.activeRoom;else if(room?.status==='active')room=null;
 selected=media.find(m=>m.id===(room?.mediaId||selected?.id))||media[0]||null;if(!video||beforeRoom!==room?.id||beforeMedia!==selected?.id)draw();
 if(room)await refreshRoom();
}

function drawShare(host){
 const panel=el('section','cinema-share'),head=el('div','cinema-share-head'),copy=el('p','cinema-hint','为同帧签发独立访问令牌。它只允许访问影院，不会暴露 Émoi 主密钥。');
 head.append(el('h3','','与同帧共享'),btn('创建 24 小时连接',()=>action(create),'primary-button'));
 panel.append(head,copy);
 const status=el('p','cinema-hint','正在读取连接状态…'),reveal=el('div','cinema-share-reveal'),list=el('div','cinema-share-tokens');
 panel.append(status,reveal,list);host.append(panel);
 async function refresh(){
  const result=await api('/access-tokens');
  list.replaceChildren();
  const rows=result.tokens||[];
  if(!rows.length)list.append(el('p','cinema-hint','还没有签发过同帧访问令牌。'));
  for(const item of rows){
   const row=el('div','cinema-share-token'),meta=el('div','cinema-share-token-meta');
   meta.append(el('strong','',item.label||'影院客户端'));
   meta.append(el('small','',String(item.origin||'未绑定来源')+' · 到期 '+new Date(item.expiresAt).toLocaleString('zh-CN')+(item.revokedAt?' · 已撤销':'')));
   row.append(meta);
   if(!item.revokedAt&&new Date(item.expiresAt).getTime()>Date.now())row.append(btn('撤销',()=>action(async()=>{await api('/access-tokens/'+encodeURIComponent(item.id),{method:'DELETE'});await refresh();ctx.toast('同帧访问令牌已撤销')}),'quiet-button'));
   list.append(row);
  }
  status.textContent='已登记 '+rows.length+' 个连接令牌；明文只在创建时显示一次。';
 }
 async function create(){
  const issued=await post('/access-tokens',{
   label:'同帧',
   origin:'https://xlc-cinema-web.uzhem20.chatgpt.site',
   scopes:['cinema:read','cinema:write'],
   ttl_seconds:86400
  });
  reveal.replaceChildren();
  reveal.append(el('strong','','请立即复制这枚令牌'));
  const input=el('input');input.type='text';input.readOnly=true;input.value=issued.token;input.autocomplete='off';input.spellcheck=false;
  const actions=el('div','cinema-share-actions');
  actions.append(btn('复制令牌',async()=>{try{await navigator.clipboard.writeText(issued.token);ctx.toast('已复制，请妥善保管')}catch{prompt('请复制这枚一次性令牌',issued.token)}}));
  actions.append(btn('隐藏明文',()=>reveal.replaceChildren(el('p','cinema-hint','令牌明文已隐藏；如未复制，需要撤销并重新签发。')),'quiet-button'));
  reveal.append(input,actions,el('p','cinema-hint','不要把令牌发到聊天记录或公开页面。若遗失，请撤销后重新创建。'));
  await refresh();
 }
 refresh().catch(e=>{status.textContent='共享连接管理暂不可用：'+e.message});
}
function draw(){if(!root)return;notebook?.dispose();notebook=null;playerControl?.dispose();playerControl=null;if(video){video.pause();video.removeAttribute('src');video.load();video=null}if(subtitleUrl){URL.revokeObjectURL(subtitleUrl);subtitleUrl=null}root.replaceChildren();drawShare(root);const top=el('div','cinema-top'),intro=el('div','cinema-intro');intro.append(el('div','cinema-heading','把电影放进这一晚'),el('p','cinema-hint','选自己的影片，试播画面和声音，再打开房间。AI 只能收到已播放的片段。'));top.append(intro);
 const actions=el('div','cinema-actions'),input=el('input');input.type='file';input.accept='.mp4,.m4v,.webm,.mov,.mkv';input.hidden=true;input.onchange=()=>{const file=input.files?.[0];input.value='';if(file)action(()=>upload(file))};actions.append(btn('＋ 导入影片',()=>input.click()),btn('重新扫描',()=>action(refreshScan)));top.append(actions,input);root.append(top);
 const progress=el('p','cinema-progress');progress.id='cinemaProgress';root.append(progress);
 const layout=el('div','cinema-layout'),library=el('section','cinema-library'),screen=el('section','cinema-main');library.append(el('h3','','片库 · '+media.length));
 if(!media.length)library.append(el('p','cinema-hint','还没有影片。可以从这台设备导入，或把影片放进运行端的 cinema/media 文件夹后重新扫描。'));
 for(const item of media){const card=el('article','cinema-film'+(selected?.id===item.id?' selected':'')),pick=btn(item.title,()=>{if(room?.status==='active'&&room.mediaId!==item.id){ctx.toast('先结束正在看的房间');return}selected=item;draw();if(room)refreshRoom().catch(()=>{})},'cinema-film-title');card.append(pick,el('small','',`${item.extension.replace('.','').toUpperCase()} · ${(item.size/1048576).toFixed(1)} MB · ${ready(item)?'本浏览器已试播':'待试播'}`));
 const ai=item.aiPackage,info=ai?.status==='ready'?`AI 观影包 · ${ai.aiReadiness?.experienceMode||'已备好'}`:ai?.status==='error'?'AI 观影包准备失败':'AI 观影包未准备';card.append(el('small','',info));
 const tools=el('div','cinema-card-actions');tools.append(btn('准备 AI 观影',()=>action(()=>prepareAi(item))));const repair=el('select');for(const [v,t] of [['safe','稳妥兼容'],['audio','有画没声'],['video','有声没画'],['remux','无法载入']]){const o=el('option','',t);o.value=v;repair.append(o)}repair.setAttribute('aria-label','播放问题');tools.append(repair,btn('修复播放',()=>action(()=>preparePlayback(item,repair.value))),btn('删除',()=>action(()=>deleteMedia(item)),'quiet-button danger'));card.append(tools);library.append(card)}
 layout.append(library);if(selected)drawScreen(screen);else screen.append(el('p','cinema-hint','先导入一部影片。'));layout.append(screen);root.append(layout);
 if(rooms.some(r=>r.status==='ended')){const archive=el('section','cinema-archive');archive.append(el('h3','','往日场次'));for(const past of rooms.filter(r=>r.status==='ended').slice(0,20))archive.append(btn(past.mediaTitle+' · '+new Date(past.openedAt).toLocaleDateString('zh-CN'),()=>action(()=>openArchive(past))));root.append(archive)}
}

function drawScreen(host){const item=selected,stage=el('div','cinema-stage');video=el('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.crossOrigin='anonymous';const player=video;playerControl=CinemaBridge.attachPlayer(player,item,sharedClient,{onError:e=>{if(video===player&&root)ctx.toast(e.message)}});stage.append(video);const overlay=el('div','cinema-danmaku');stage.append(overlay);host.append(stage);
 const info=el('div','cinema-screen-head');info.append(el('h3','',item.title),el('p','cinema-hint',room?room.status==='active'?'正在共看 · '+clock(room.lastPositionMs):'只读回放 · '+clock(room.lastPositionMs):'先确认当前浏览器的画面与声音'));host.append(info);
 const controls=el('div','cinema-actions');const confirm=btn(ready(item)?'已确认可播放':'画面与声音正常 · 标记就绪',()=>{if(video.readyState<2){ctx.toast('请先试播并确认有画面和声音');return}localStorage.setItem(readyKey(item),'yes');confirm.textContent='已确认可播放';ctx.toast('当前浏览器已标记就绪')});controls.append(confirm);
 if(!room||room.status==='ended')controls.append(btn('开启新场次',()=>action(openRoom),'primary-button'));
 if(room?.status==='active')controls.append(btn('结束并存档',()=>action(endRoom),'quiet-button'));
 controls.append(btn('全屏',()=>stage.requestFullscreen?.()));host.append(controls);
 if(item.subtitleTracks?.length){const cc=el('select');cc.setAttribute('aria-label','画面字幕');const none=el('option','','字幕关闭');none.value='';cc.append(none);for(const track of item.subtitleTracks){const o=el('option','',track.label||track.language||track.id);o.value=track.id;cc.append(o)}cc.onchange=()=>playerControl.subtitle(cc.value).catch(e=>ctx.toast(e.message));host.append(cc)}
 const local=el('input');local.type='file';local.accept='.srt,.vtt';local.hidden=true;local.setAttribute('aria-label','加载本机字幕');local.onchange=()=>action(async()=>{const file=local.files?.[0];if(!file)return;let text=await file.text();if(!text.startsWith('WEBVTT'))text='WEBVTT\n\n'+text.replace(/\r/g,'').replace(/(\d\d:\d\d:\d\d),(\d{3})/g,'$1.$2').replace(/^\d+\n(?=\d\d:\d\d:\d\d)/gm,'');if(subtitleUrl)URL.revokeObjectURL(subtitleUrl);subtitleUrl=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));const track=el('track');track.kind='subtitles';track.label='本机字幕';track.srclang='zh';track.src=subtitleUrl;video.append(track);track.addEventListener('load',()=>{for(const t of video.textTracks)t.mode=t.label==='本机字幕'?'showing':'disabled'});ctx.toast('字幕只在当前设备显示，不会交给 AI')});host.append(btn('＋ 本机 SRT/VTT 字幕',()=>local.click()),local);
 if(room){drawRoom(host);notebook=CinemaNotebook.mount(host,sharedClient,()=>room,e=>ctx.toast(e.message));notebook.refresh().catch(e=>ctx.toast(e.message))}
 video.onloadedmetadata=()=>{if(room?.lastPositionMs&&video.currentTime===0)video.currentTime=Math.min(room.lastPositionMs/1000,video.duration||Infinity)};
 video.ontimeupdate=()=>{if(room?.status==='active'&&Date.now()-lastPost>3000)syncPlayback();if(room?.status==='ended')replayMessages()};video.onplay=video.onpause=video.onseeked=()=>{if(room?.status==='active')syncPlayback(true);else archiveSeen.clear()};
}

function drawRoom(host){const panel=el('div','cinema-room'),control=el('div','cinema-room-head');control.append(el('h3','','房间里的声音'));
 const dan=el('label','','弹幕');const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=localStorage.getItem('emoi-cinema-danmaku')!=='off';checkbox.onchange=()=>{localStorage.setItem('emoi-cinema-danmaku',checkbox.checked?'on':'off')};dan.prepend(checkbox);control.append(dan);panel.append(control);
 if(room.status==='active'){const guest=el('div','cinema-guests');guest.append(el('span','','邀请共看'));for(const agent of ['gpt','claude']){const l=el('label','',agent.toUpperCase()),c=el('input');c.type='checkbox';c.value=agent;c.checked=guests.includes(agent);c.disabled=selected.aiPackage?.status!=='ready';l.prepend(c);guest.append(l)}guest.append(btn('保存邀请',()=>action(async()=>{const agents=[...guest.querySelectorAll('input:checked')].map(x=>x.value);const result=await post('/guests',{room_id:room.id,agents});guests=result.agents;ctx.toast('共看成员已更新')})));panel.append(guest);if(selected.aiPackage?.status!=='ready')panel.append(el('p','cinema-hint','先准备 AI 观影包，模型才能按播放进度安全地看和聊。'))}
 const list=el('div','cinema-messages');list.id='cinemaMessages';panel.append(list);
 if(room.status==='active'){const form=el('form','cinema-composer'),name=el('input');name.maxLength=60;name.placeholder='你的名字';name.value=localStorage.getItem('emoi-cinema-name')||'我';name.setAttribute('aria-label','观影名字');const input=el('input');input.maxLength=800;input.placeholder='和大家聊聊这一幕…';input.setAttribute('aria-label','观影消息');const submit=el('button','primary-button','发送');form.append(name,input,submit);form.onsubmit=e=>{e.preventDefault();const text=input.value.trim();if(!text)return;localStorage.setItem('emoi-cinema-name',name.value.trim()||'我');action(async()=>{await post(`/api/rooms/${room.id}/messages`,{senderName:name.value.trim()||'我',senderKind:'user',content:text,mediaTimeMs:Math.round(video.currentTime*1000),nonce:crypto.randomUUID()});input.value='';await refreshRoom()})};panel.append(form)}host.append(panel);paintMessages()}

function paintMessages(){const list=$('#cinemaMessages',root);if(!list)return;list.replaceChildren();for(const m of messages){const row=el('p','cinema-message '+(m.senderKind==='ai'?'ai':''));row.append(el('small','',clock(m.mediaTimeMs)+' · '+m.senderName),el('span','',m.content));list.append(row)}list.scrollTop=list.scrollHeight}
function floatMessage(m){if(localStorage.getItem('emoi-cinema-danmaku')==='off')return;const layer=$('.cinema-danmaku',root);if(!layer)return;const bubble=el('span','',m.senderName+'：'+m.content);bubble.style.top=(6+Math.random()*65)+'%';layer.append(bubble);setTimeout(()=>bubble.remove(),8000)}
function replayMessages(){const position=video.currentTime*1000;for(const m of messages)if(!archiveSeen.has(m.id)&&m.mediaTimeMs<=position&&m.mediaTimeMs>position-1000){archiveSeen.add(m.id);floatMessage(m)}}
function syncPlayback(force=false){if(!room||room.status!=='active'||!video)return;const rid=room.id,at=Math.round(video.currentTime*1000),state=video.paused?'paused':'playing';lastPost=Date.now();posting=posting.catch(()=>{}).then(async()=>{if(room?.id===rid){const expectedPlayback=Object.fromEntries(['lastPositionMs','playbackState','seekVersion'].map(k=>[k,room[k]]));try{const result=await post(`/api/rooms/${rid}/playback`,{mediaTimeMs:at,playbackState:state,expectedPlayback});if(room?.id===rid)room=result.room}catch(e){await refreshRoom();throw e}}}).catch(()=>{});return posting}
async function refreshRoom(){if(!room||!root)return;const current=epoch,rid=room.id,result=await api(`/api/rooms/${rid}/messages`);if(current!==epoch||room?.id!==rid)return;const archived=room.status!==result.room.status;room=result.room;if(archived){draw();await notebook?.refresh()}const next=result.messages;for(const m of next)if(m.id>lastSeen&&lastSeen&&room.status==='active')floatMessage(m);lastSeen=Math.max(lastSeen,...next.map(x=>x.id));messages=next;paintMessages();await notebook?.refresh()}
async function openRoom(){if(!selected)return;if(room?.status==='active')return;if(!ready(selected)){ctx.toast('先试播并确认画面和声音');return}const result=await post('/api/rooms/open',{mediaId:selected.id});room=result.room;messages=[];lastSeen=0;guests=[];draw();await refreshRoom()}
async function endRoom(){if(!room||!confirm('结束这场电影并保存为只读回放？'))return;await syncPlayback(true);await post(`/api/rooms/${room.id}/end`,{mediaTimeMs:Math.round(video.currentTime*1000)});guests=[];await refresh()}
async function openArchive(past){room=past;selected=media.find(m=>m.id===past.mediaId);if(!selected){ctx.toast('影片文件已不在片库中');return}messages=[];archiveSeen.clear();lastSeen=0;draw();await refreshRoom()}
async function refreshScan(){await post('/api/media/rescan',{});await refresh()}
async function upload(file){if(!['.mp4','.m4v','.webm','.mov','.mkv'].some(ext=>file.name.toLowerCase().endsWith(ext))||file.size>12*1024**3){ctx.toast('支持 12 GB 内的 MP4、M4V、WebM、MOV、MKV');return}const id=crypto.randomUUID();let offset=0;const label=$('#cinemaProgress',root);while(offset<file.size){const part=file.slice(offset,offset+4*1024*1024),r=await api('/uploads/'+id,{method:'PUT',body:part,headers:{'x-cinema-name':encodeURIComponent(file.name),'x-cinema-size':String(file.size),'x-cinema-offset':String(offset)},timeout:120000});offset=r.received;if(label)label.textContent=`正在导入 ${file.name} · ${Math.round(offset/file.size*100)}%`}await post('/uploads/'+id+'/finish',{});if(label)label.textContent='影片已保存在私人片库';ctx.toast('导入完成');await refresh()}
async function waitJob(job){const label=$('#cinemaProgress',root);for(let i=0;i<240;i++){const state=(await api('/api/jobs/'+job.id)).job;if(label)label.textContent=state.message||state.stage||state.status;if(['done','completed','failed','error'].includes(state.status)){if(['failed','error'].includes(state.status))throw Error(state.error||state.message||'影片准备失败');await refreshScan();return}await new Promise(r=>setTimeout(r,2000))}throw Error('处理仍在后台继续，稍后点重新扫描')}
async function prepareAi(item){if(item.aiPackage?.status==='ready'){ctx.toast('这部影片的 AI 观影包已备好');return}const tracks=item.subtitleTracks||[];let dialogueTrackId=null;if(tracks.length){const labels=tracks.map((t,i)=>`${i+1}. ${t.label||t.language||t.id}`).join('\n');const value=prompt(`选择 AI 读取的对白轨（屏幕字幕可以另选）：\n${labels}\n输入编号，或留空只准备视觉`, '1');if(value===null)return;if(value.trim()){const index=Number(value)-1;if(!Number.isInteger(index)||!tracks[index])throw Error('字幕轨编号不正确');dialogueTrackId=tracks[index].id}}if(!confirm('准备 AI 观影包可能需要较长时间和本机计算。现在开始？'))return;const r=await post(`/api/media/${item.id}/prepare-ai`,{dialogueTrackId});await waitJob(r.job)}
async function preparePlayback(item,repairMode){if(!confirm('仅在刚才试播有问题时修复。处理会使用 FFmpeg，成功后仍需重新试播并确认。继续？'))return;const r=await post(`/api/media/${item.id}/prepare`,{repairMode});await waitJob(r.job)}
async function deleteMedia(item){const result=await api(`/api/media/${item.id}/delete-preview`),preview=result.preview;const answer=prompt(`这会永久删除影片、字幕、AI 包及关联场次。\n${JSON.stringify(preview,null,2).slice(0,1200)}\n\n要删除请准确输入影片 ID：${item.id}`);if(answer!==item.id)return;await api(`/api/media/${item.id}`,{method:'DELETE',body:JSON.stringify({cascade:true,confirmMediaId:item.id})});if(selected?.id===item.id){selected=null;room=null}await refresh();ctx.toast('影片及关联资料已删除')}
window.EmoiCinema={render,leave};
})();
