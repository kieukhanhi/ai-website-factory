import {z} from 'zod';import {setTimeout as sleep} from 'node:timers/promises';import {slug,variantId} from '../../../schemas/primitives';import type {Deployer,DeployRequest,Deployment} from '../interface';import {basePath,pagesRoot,type PagesConfig} from './config';import {collectBuild,revision,blobSha,sha256,hasNoindex,type Files} from './build';import {Conflict,type RepositoryStore,type Snapshot} from './repository';
export const releaseSchema=z.object({schemaVersion:z.literal('1.0'),revision:z.string().regex(/^[a-f0-9]{64}$/),expiresAt:z.string().datetime(),client:slug,variant:variantId}).strict();
export type Release=z.infer<typeof releaseSchema>;
export const marker='factory-release.json';
export class PendingPublication extends Error{constructor(public url:string,public revision:string,public commit:string){super('Committed but public publication not yet verified: '+url+' (commit '+commit+')');}}
const prefix=(c:string,v:string)=>'site/'+slug.parse(c)+'/'+variantId.parse(v)+'/';
export class GitHubPagesDeployer implements Deployer{
 constructor(private cfg:PagesConfig,private store:RepositoryStore,private publicFetch:typeof fetch=fetch,private clock:()=>Date=()=>new Date()){}
 private url(client:string,variant:string){return new URL(slug.parse(client)+'/'+variantId.parse(variant)+'/',pagesRoot(this.cfg)).href;}
 private async current(s:Snapshot,client:string,variant:string):Promise<Release|null>{const dir=prefix(client,variant),m=s.entries.find(e=>e.path===dir+marker);if(!m){if(s.entries.some(e=>e.path.startsWith(dir)))throw Error('Unmanaged destination directory; refusing overwrite');return null;}const value=releaseSchema.parse(JSON.parse((await this.store.read(m.sha)).toString('utf8')));if(value.client!==client||value.variant!==variant)throw Error('Release identity mismatch');return value;}
 private async wait(url:string,expected:Release|null,homeHash?:string){
 const deadline=Date.now()+this.cfg.waitTimeoutMs;
 do{try{const options:RequestInit={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(Math.min(this.cfg.apiTimeoutMs,Math.max(100,deadline-Date.now())))};const query='?factory_check='+Date.now();const r=await this.publicFetch(url+marker+query,options);
 if(expected&&r.ok){const actual=releaseSchema.safeParse(await r.json());if(actual.success&&JSON.stringify(actual.data)===JSON.stringify(expected)){const page=await this.publicFetch(url+query,options);if(page.ok){const bytes=Buffer.from(await page.arrayBuffer());if(hasNoindex(bytes.toString('utf8'))&&sha256(bytes)===homeHash)return true;}}}
 if(!expected&&r.status===404){const page=await this.publicFetch(url+query,options);if(page.status===404)return true;}
 }catch{/* publication/CDN not ready */}if(Date.now()<deadline)await sleep(Math.min(this.cfg.pollIntervalMs,Math.max(0,deadline-Date.now())));}while(Date.now()<deadline);return false;
 }
 async deploy(req:DeployRequest):Promise<Deployment>{
 const c=slug.parse(req.client),v=variantId.parse(req.variant),dir=prefix(c,v),url=this.url(c,v);
 const files=await collectBuild(req.buildDir,basePath(this.cfg,c,v),this.cfg),rev=revision(files);
 await this.store.checkPages();let committed='',expected:Release|undefined;
 for(let i=0;i<=this.cfg.conflictRetries;i++){const snap=await this.store.snapshot(),prev=await this.current(snap,c,v);
 const expiresAt=req.expiresAt?new Date(req.expiresAt).toISOString():prev?.revision===rev&&Date.parse(prev.expiresAt)>this.clock().getTime()?prev.expiresAt:new Date(this.clock().getTime()+this.cfg.ttlDays*86400000).toISOString();
 if(Date.parse(expiresAt)<=this.clock().getTime())throw Error('Expiration must be in the future');
 expected=releaseSchema.parse({schemaVersion:'1.0',revision:rev,expiresAt,client:c,variant:v});
 const remote:Files=new Map([...files].map(([p,b])=>[dir+p,b]));remote.set(dir+marker,Buffer.from(JSON.stringify(expected,null,2)+'\n'));
 const old=snap.entries.filter(e=>e.path.startsWith(dir)),size=snap.entries.filter(e=>e.path.startsWith('site/')&&!e.path.startsWith(dir)).reduce((n,e)=>n+(e.size||0),0)+[...remote.values()].reduce((n,b)=>n+b.length,0);if(size>this.cfg.maxSiteBytes)throw Error('Site size budget exceeded; cleanup or use another hosting project');
 const stale=old.map(e=>e.path).filter(p=>!remote.has(p));const unchanged=!stale.length&&old.length===remote.size&&old.every(e=>remote.has(e.path)&&e.sha===blobSha(remote.get(e.path)!));
 try{committed=unchanged?snap.head:await this.store.commit(snap,remote,stale,'Publish '+c+'/'+v+' '+rev.slice(0,12));break;}catch(e){if(!(e instanceof Conflict)||i===this.cfg.conflictRetries)throw e;}
 }
 if(!expected||!committed)throw Error('Deployment commit missing');if(!await this.wait(url,expected,sha256(files.get('index.html')!)))throw new PendingPublication(url,rev,committed);
 return {url,revision:rev,expiresAt:expected.expiresAt};
 }
 async remove(client:string,variant:'a'|'b'|'c'){await this.removeOwned(client,variant,false);}
 private async removeOwned(client:string,variant:'a'|'b'|'c',expiredOnly:boolean){
 const dir=prefix(client,variant),url=this.url(client,variant);await this.store.checkPages();let committed='';
 for(let i=0;i<=this.cfg.conflictRetries;i++){const snap=await this.store.snapshot(),r=await this.current(snap,client,variant);if(expiredOnly&&(!r||Date.parse(r.expiresAt)>this.clock().getTime()))return false;
 try{committed=r?await this.store.commit(snap,new Map(),snap.entries.filter(x=>x.path.startsWith(dir)).map(x=>x.path),'Remove '+client+'/'+variant):snap.head;break;}catch(e){if(!(e instanceof Conflict)||i===this.cfg.conflictRetries)throw e;}}
 if(!await this.wait(url,null))throw new PendingPublication(url,'removed',committed);return true;
 }
 async cleanupExpired(){await this.store.checkPages();const snap=await this.store.snapshot(),removed:string[]=[];for(const e of snap.entries){const m=/^site\/([^/]+)\/([abc])\/factory-release\.json$/.exec(e.path);if(!m||!slug.safeParse(m[1]).success)continue;const v=variantId.parse(m[2]);if(await this.removeOwned(m[1],v,true))removed.push(m[1]+'/'+v);}return removed;}
}
