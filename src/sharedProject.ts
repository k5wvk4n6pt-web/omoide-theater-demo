import type {StoredProject} from './draftStore';

const endpoint = 'https://omoide-theater-share.th-1043.chatgpt.site/project';
const signature = 'OMOIDE1\n';
const limit = 500 * 1024 * 1024;
const manifestLimit = 2 * 1024 * 1024;
const tokenPattern = /^[0-9a-f]{64}$/;
const watchTokenPattern = /^[0-9a-f]{64}\.[0-9a-f]{64}$/;

type Part = {size: number; type: string};
type Archive = {
 version: number;
 savedAt: string;
 settings: StoredProject['settings'];
 photos: {meta: StoredProject['photos'][number]['meta']; part: Part}[];
 audio?: {name: string; seconds: number; part: Part};
 switchFiles: {id: string; part: Part}[];
};

export class SharedProjectConflict extends Error {}
export function newShareToken() {
 return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function shareTokenFromHash(hash: string) {
 if (hash.startsWith('#watch=')) { const token=hash.slice('#watch='.length); return watchTokenPattern.test(token)?token:null; }
 const token = hash.slice('#share='.length);
 return hash.startsWith('#share=') && tokenPattern.test(token) ? token : null;
}

export function encodeProject(project: StoredProject): Blob {
 const parts: Blob[] = [];
 function add(blob: Blob): Part {
  if (!blob.size) throw Error('空の素材があります。ファイルを選び直してください。');
  parts.push(blob);
  return {size: blob.size, type: blob.type};
 }
 const header: Archive = {
  version: project.version,
  savedAt: project.savedAt,
  settings: project.settings,
  photos: project.photos.map(({meta, blob}) => ({meta, part: add(blob)})),
  audio: project.audio && {name: project.audio.name, seconds: project.audio.seconds, part: add(project.audio.blob)},
  switchFiles: (project.switchFiles ?? []).map(({id, blob}) => ({id, part: add(blob)})),
 };
 const manifest = new Blob([JSON.stringify(header)]);
 if (manifest.size > manifestLimit) throw Error('編集設定の容量が大きすぎます。');
 const blob = new Blob([signature, String(manifest.size).padStart(8, '0'), manifest, ...parts], {type: 'application/octet-stream'});
 if (blob.size > limit) throw Error('共有できる作品の容量は500 MBまでです。写真や動画の容量を減らしてください。');
 return blob;
}

function validRecord(value: unknown): value is Record<string, unknown> {
 return !!value && typeof value === 'object' && !Array.isArray(value);
}

export async function decodeProject(blob: Blob): Promise<StoredProject> {
 const fail = () => Error('共有作品のデータを読み込めませんでした。');
 const prefix = await blob.slice(0, 16).text();
 if (!prefix.startsWith(signature) || !/^\d{8}$/.test(prefix.slice(8)) || blob.size > limit) throw fail();
 const manifestSize = Number(prefix.slice(8));
 const offset = 16 + manifestSize;
 if (manifestSize <= 0 || manifestSize > manifestLimit || offset > blob.size) throw fail();
 let header: Archive;
 try { header = JSON.parse(await blob.slice(16, offset).text()); }
 catch { throw fail(); }
 return decodeArchive(header,offset,blob.size,(start,part)=>blob.slice(start,start+part.size,part.type));
}

function decodeArchive(header:Archive,offset:number,size:number,read:(offset:number,part:Part)=>Blob):StoredProject {
 const fail = () => Error('共有作品のデータを読み込めませんでした。');
 if(!Number.isSafeInteger(offset)||offset<=16||offset>16+manifestLimit||!Number.isSafeInteger(size)||size>limit||offset>size)throw fail();
 if (!validRecord(header) || header.version !== 1 || typeof header.savedAt !== 'string' || !validRecord(header.settings) ||
     !Array.isArray(header.photos) || !Array.isArray(header.switchFiles)) throw fail();
 const settings = header.settings;
 if (typeof settings.title !== 'string' || typeof settings.ending !== 'string' ||
     !['duration','musicSeconds','volume','bgmStart','bgmOffset'].every(key => Number.isFinite(settings[key])) ||
     !Array.isArray(settings.musicSwitches) || !settings.musicSwitches.every(item => validRecord(item) &&
       typeof item.id === 'string' && typeof item.name === 'string' &&
       ['seconds','start','offset','volume','fade'].every(key => Number.isFinite(item[key])))) throw fail();
 function take(part: Part) {
  if (!validRecord(part) || !Number.isSafeInteger(part.size) || part.size < 1 || typeof part.type !== 'string') throw fail();
  const end = offset + part.size;
  if (end > size) throw fail();
  const result = read(offset,part);
  offset = end;
  return result;
 }
 const photos = header.photos.map(item => {
  if (!validRecord(item) || !validRecord(item.meta) || typeof item.meta.id !== 'string' || typeof item.meta.name !== 'string' ||
      typeof item.meta.duration !== 'number' || !Number.isFinite(item.meta.duration) || item.meta.duration <= 0 ||
      (item.meta.caption !== undefined && typeof item.meta.caption !== 'string') ||
      (item.meta.subtitles !== undefined && (!Array.isArray(item.meta.subtitles) ||
       !item.meta.subtitles.every(cue => validRecord(cue) && typeof cue.id === 'string' &&
         typeof cue.text === 'string' && Number.isFinite(cue.start) && Number.isFinite(cue.end))))) throw fail();
  return {meta: item.meta, blob: take(item.part)};
 });
 const source = header.audio;
 if (source !== undefined && (!validRecord(source) || typeof source.name !== 'string' || !Number.isFinite(source.seconds))) throw fail();
 const audio = source && {name: source.name, seconds: source.seconds, blob: take(source.part)};
 const switchFiles = header.switchFiles.map(item => {
  if (!validRecord(item) || typeof item.id !== 'string') throw fail();
  return {id: item.id, blob: take(item.part)};
 });
 if (offset !== size) throw fail();
 return {version: header.version, savedAt: header.savedAt, settings, photos, audio, switchFiles};
}

function revision(response: Response) {
 const etag = response.headers.get('ETag');
 if (!etag) throw Error('共有先の保存状態を確認できませんでした。');
 // The proxy weakens ETags on compressed JSON. The API expects the original R2 revision.
 return etag.replace(/^W\/(?="[a-f0-9]{32}"$)/,'');
}

export class PasswordRequired extends Error {}
const sessions = new Map<string,string>();

async function sessionKey(token:string) {
 return 'movie-session:'+await hash(new TextEncoder().encode(token).buffer);
}

export async function getWatchToken(token:string,rotate=false) {
 const response=await requestProject(token,{method:rotate?'POST':'GET'},'/view-link');
 const data=await response.json();
 if(typeof data.token!=='string'||!watchTokenPattern.test(data.token)||typeof data.password!=='string'||!(/^[a-f0-9]{12}$/).test(data.password))throw Error('視聴リンクとパスワードを取得できませんでした。');
 return {token:data.token as string,password:data.password as string};
}

export async function unlockProject(token:string,password:string) {
 const response=await requestProject(token,{method:'POST',body:password},'/unlock');
 const {session}=await response.json();
 if(typeof session!=='string')throw Error('認証できませんでした。');
 const key=await sessionKey(token);
 sessions.set(key,session);
 try { localStorage.setItem(key,session) } catch { /* Keep it for this tab only. */ }
}

async function requestProject(token: string, options: RequestInit = {}, query = '') {
 const headers = new Headers(options.headers);
 headers.set('Authorization', 'Bearer ' + token);
 const key=await sessionKey(token);
 let session=sessions.get(key);
 try { session=localStorage.getItem(key) || session } catch { /* Storage unavailable. */ }
 if(session && query!=='/unlock')headers.set('X-Movie-Session',session);
 let response: Response;
 try {
  response = await fetch(endpoint + query, {...options, headers, cache: 'no-store', redirect: 'error'});
 } catch {
  throw Error('共有先に接続できませんでした。通信状態を確認して、もう一度お試しください。');
 }
 if (response.status===401) {
  sessions.delete(key);
  try { if(localStorage.getItem(key)===session)localStorage.removeItem(key) } catch { /* Storage unavailable. */ }
  throw new PasswordRequired(query==='/unlock'?'パスワードが違います。':watchTokenPattern.test(token)?'視聴専用パスワードを入力してください。':'共有作品のパスワードを入力してください。');
 }
 if (response.status === 412) throw new SharedProjectConflict('別の人が先に保存しました。編集中の内容はこの画面に残っています。');
 if (!response.ok) {
  const problem = await response.json().catch(() => null);
  throw Error(problem?.message ?? '共有作品を処理できませんでした。');
 }
 return response;
}

type Progress = (bytes:number,total:number)=>void;
type Block = [number,string];

async function hash(bytes:ArrayBuffer){
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

async function localCopy(token:string){
 // A viewing link has its own cache entry, separate from the editor token.
 try{
  const cache=await caches.open(watchTokenPattern.test(token)?'omoide-watch-v1':'omoide-shared-v1');
  const id=await hash(new TextEncoder().encode(token).buffer);
  const key=new URL('./shared-cache/'+id,location.href).href;
  return {cache,key};
 }catch{return null}
}

async function remember(token:string,blob:Blob,etag:string){
 try{
  const local=await localCopy(token);
  if(local)await local.cache.put(local.key,new Response(blob,{headers:{ETag:etag}}));
 }catch{
  // Storage may be full or unavailable in private browsing.
 }
}

async function mergeChanges(token:string,project:StoredProject,index:Response,signal?:AbortSignal,progress?:Progress){
 const etag=revision(index);
 const {headerSize,blocks}:{headerSize:number;blocks:Block[]}=await index.json();
 const assets=project.photos.map(photo=>photo.blob);
 if(project.audio)assets.push(project.audio.blob);
 for(const file of project.switchFiles??[])assets.push(file.blob);
 const local=new Map<string,Blob>();
 for(const asset of assets){
  for(let pos=0;pos<asset.size;pos+=1024*1024){
   signal?.throwIfAborted();
   const part=asset.slice(pos,pos+1024*1024);
   local.set(await hash(await part.arrayBuffer()),part);
  }
 }
 // Always read fresh settings and combine adjacent missing ranges.
 const pieces:(Blob|{offset:number;length:number})[]=[];
 let offset=0,needed=0;
 function addRange(length:number){
  const last=pieces[pieces.length-1];
  if(last&&!(last instanceof Blob))last.length+=length;
  else pieces.push({offset,length});
  needed+=length;
 }
 addRange(headerSize);
 offset=headerSize;
 for(const [size,digest] of blocks){
  const existing=local.get(digest);
  if(existing?.size===size)pieces.push(existing);
  else addRange(size);
  offset+=size;
 }
 if(offset>limit)throw Error('共有作品の容量が上限を超えています。');
 const parts:Blob[]=[];
 let bytes=0;
 progress?.(0,needed);
 for(const piece of pieces){
  if(piece instanceof Blob){parts.push(piece);continue}
  const query='?offset='+piece.offset+'&length='+piece.length;
  const response=await requestProject(token,{signal,headers:{'If-Match':etag}},query);
  const blob=await response.blob();
  if(revision(response)!==etag||blob.size!==piece.length)throw Error('共有作品をもう一度読み込んでください。');
  parts.push(blob);
  bytes+=blob.size;
  progress?.(bytes,needed);
 }
 return {blob:new Blob(parts),etag};
}

// A blob is immutable. Only reuse offsets recorded for this exact saved revision.
const origins = new WeakMap<Blob,{token:string;etag:string;offset:number}>();
function mediaParts(project:StoredProject) {
 const parts=project.photos.map(p=>p.blob);
 if(project.audio)parts.push(project.audio.blob);
 for(const file of project.switchFiles??[])parts.push(file.blob);
 return parts;
}

function trackProject(token:string,etag:string,project:StoredProject,size:number) {
 const parts=mediaParts(project);
 let offset=size-parts.reduce((sum,blob)=>sum+blob.size,0);
 for(const blob of parts){
  origins.set(blob,{token,etag,offset});
  offset+=blob.size;
 }
 return {project,etag};
}

function changedParts(token:string,etag:string,project:StoredProject,archive:Blob) {
 const parts=mediaParts(project);
 const headerSize=archive.size-parts.reduce((sum,blob)=>sum+blob.size,0);
 const ranges=[[-1,headerSize]];
 const inline=[archive.slice(0,headerSize)];
 for(const blob of parts){
  const source=origins.get(blob);
  if(source?.token===token && source.etag===etag)ranges.push([source.offset,blob.size]);
  else {
   ranges.push([-1,blob.size]);
   inline.push(blob);
  }
 }
 const plan=new Blob([JSON.stringify(ranges)]);
 const patch=new Blob([String(plan.size).padStart(8,'0'),plan,...inline]);
 return patch.size<archive.size ? patch : archive;
}

export async function loadSharedProject(token:string,signal?:AbortSignal,progress?:Progress){
 const local=await localCopy(token);
 const cached=await local?.cache.match(local.key).catch(()=>undefined);
 const previous=cached?.headers.get('ETag');
 let result;
 if(cached&&previous){
  // Authenticate and check the saved revision before reading or displaying cached media.
  // An expired or rotated viewing password must never permit offline playback.
  let index:Response;
  try{
   index=await requestProject(token,{signal,headers:{'If-None-Match':previous}},'?index=1');
  }catch(error){
   if(error instanceof PasswordRequired&&watchTokenPattern.test(token)){
    await local?.cache.delete(local.key).catch(()=>{});
   }
   throw error;
  }
  signal?.throwIfAborted();
  if(index.status===204||index.headers.get('Content-Type')?.includes('application/json')){
   let project:StoredProject|undefined;
   let cachedSize=0;
   try{const blob=await cached.blob();cachedSize=blob.size;project=await decodeProject(blob)}
   catch{await local?.cache.delete(local.key).catch(()=>{})}
   signal?.throwIfAborted();
   if(!project)result=await downloadProject(token,signal,progress);
   else if(index.status===204&&revision(index)===previous)return trackProject(token,previous,project,cachedSize);
   else if(index.headers.get('Content-Type')?.includes('application/json'))result=await mergeChanges(token,project,index,signal,progress);
   else result=await downloadProject(token,signal,progress);
  }else result={blob:await index.blob(),etag:revision(index)};
 }else result=await downloadProject(token,signal,progress);
 const decoded=await decodeProject(result.blob);
 signal?.throwIfAborted();
 await remember(token,result.blob,result.etag);
 return trackProject(token,result.etag,decoded,result.blob.size);
}

async function downloadProject(token:string,signal?:AbortSignal,progress?:Progress){
 const response=await requestProject(token,{signal});
 const etag=revision(response);
 if(!progress||!response.body)return {etag,blob:await response.blob()};
 const reader=response.body.getReader();
 const total=Number(response.headers.get('Content-Length'))||0;
 const parts:BlobPart[]=[];
 let bytes=0;
 progress(bytes,total);
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>limit)throw Error('共有作品の容量が上限を超えています。');
   parts.push(value);
   progress(bytes,total);
  }
 }catch{
  await reader.cancel().catch(()=>{});
  throw Error('共有作品の読み込みが中断されました。もう一度お試しください。');
 }
 return {etag,blob:new Blob(parts)};
}

async function uploadArchive(token: string, headers: Headers, body: Blob, path:string) {
 const chunkSize = 16 * 1024 * 1024;
 const put = (data: Blob, query = '') => requestProject(token, {method:'PUT',headers,body:data}, path+query);
 if (body.size <= chunkSize) return put(body);
 const start = await put(new Blob(['1']), '/upload?upload=start&size='+body.size);

 const {id,uploadId} = await start.json();
 const session = '&'+new URLSearchParams({id,uploadId,size:String(body.size)});
 const parts = [];
 let finished = false;
 try {
  for (let offset=0; offset<body.size; offset+=chunkSize) {
   const response = await put(body.slice(offset,offset+chunkSize),'/upload?upload=part'+session+'&part='+(parts.length+1));

   parts.push(await response.json());
  }
  const result = await put(new Blob([JSON.stringify(parts)]),'/upload?upload=finish'+session);
  finished = !!result;
  return result;
 } finally {
  if (!finished) await put(new Blob(['1']),'/upload?upload=abort'+session).catch(()=>{});
 }
}

export async function saveSharedProject(token: string, etag: string | null, project: StoredProject) {
 const body = encodeProject(project);
 const headers = new Headers({'Content-Type': 'application/octet-stream'});
 if (etag) headers.set('If-Match', etag);
 else headers.set('If-None-Match', '*');
 const upload=etag ? changedParts(token,etag,project,body) : body;
 const saved=revision(await uploadArchive(token, headers, upload, upload===body?'':'/delta'));
 trackProject(token,saved,project,body.size);
 await remember(token,body,saved);
 return saved;
}

export type WatchAssetLoaders=Map<Blob,()=>Promise<Blob>>;

// Read only the archive manifest, then retrieve individual original-quality assets.
export async function loadWatchProject(token:string,signal?:AbortSignal){
 const response=await requestProject(token,{signal},'?manifest=1');
 const etag=revision(response);
 const {header,headerEnd,size}=await response.json();
 const lazy:WatchAssetLoaders=new Map();
 const id=await hash(new TextEncoder().encode(token).buffer);
 const base=new URL('./watch-asset-cache/'+id+'/',location.href).href;
 const prefix=base+encodeURIComponent(etag)+'/';
 let cache:Cache|undefined;
 try{
  cache=await caches.open('omoide-watch-assets-v1');
  // Keep only the current revision of this viewing link.
  const keys=await cache.keys();
  await Promise.all(keys.filter(k=>k.url.startsWith(base)&&!k.url.startsWith(prefix)).map(k=>cache!.delete(k)));
 }catch{/* Cache may be unavailable. */}
 const project=decodeArchive(header,headerEnd,size,(offset,part)=>{
  const placeholder=new Blob([],{type:part.type});
  lazy.set(placeholder,async()=>{
   signal?.throwIfAborted();
   const key=prefix+offset+'-'+part.size;
   let existing:Blob|undefined;
   try{existing=await (await cache?.match(key))?.blob()}catch{}
   if(existing?.size===part.size){signal?.throwIfAborted();return existing.slice(0,existing.size,part.type);}
   const result=await requestProject(token,{signal,headers:{'If-Match':etag}},'?offset='+offset+'&length='+part.size);
   if(revision(result)!==etag)throw new SharedProjectConflict('作品が更新されました。最新版を読み込んでください。');
   const bytes=await result.blob();
   if(bytes.size!==part.size)throw Error('素材を読み込めませんでした。');
   signal?.throwIfAborted();
   const asset=bytes.slice(0,bytes.size,part.type);
   if(cache)void cache.put(key,new Response(asset)).catch(()=>{});
   return asset;
  });
  return placeholder;
 });
 // Music is needed to calculate the beat-aligned scene timeline. Title cards
 // and every photo/video remain lazy, including the ending card.
 async function music(blob:Blob){
  const load=lazy.get(blob);
  if(!load)return blob;
  const full=await load();lazy.delete(blob);return full;
 }
 if(project.audio)project.audio.blob=await music(project.audio.blob);
 for(const file of project.switchFiles??[]){
  if(!file.id.startsWith('title-card:'))file.blob=await music(file.blob);
 }
 return {project,etag,lazy};
}
