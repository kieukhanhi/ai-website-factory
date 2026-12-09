import type {Files} from './build';import {blobSha} from './build';import {pagesRoot,type PagesConfig} from './config';
export type BlobEntry={path:string,sha:string,size:number,mode:string,type:string};
export type Snapshot={head:string,tree:string,entries:BlobEntry[]};
export interface RepositoryStore{snapshot():Promise<Snapshot>;read(sha:string):Promise<Buffer>;commit(snap:Snapshot,files:Files,remove:string[],message:string):Promise<string>;checkPages():Promise<void>;}
export class Conflict extends Error{}
export class GitHubHttpError extends Error{constructor(public status:number,method:string,path:string){super('GitHub '+method+' '+path+' returned HTTP '+status);}}
export class GitHubRepository implements RepositoryStore{
 constructor(private cfg:PagesConfig,private token:string,private fetcher:typeof fetch=fetch){if(!token)throw Error('FACTORY_GITHUB_TOKEN is required');}
 private async api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const r=await this.fetcher('https://api.github.com/repos/'+this.cfg.repository+path,{method,headers:{Authorization:'Bearer '+this.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(this.cfg.apiTimeoutMs),redirect:'error'});if(!r.ok)throw new GitHubHttpError(r.status,method,path);return await r.json() as T;
 }
 async checkRepository(){const r=await this.api<{full_name:string,private:boolean,default_branch:string,archived:boolean}>('');if(r.full_name.toLowerCase()!==this.cfg.repository.toLowerCase()||r.private||r.archived||r.default_branch!==this.cfg.branch)throw Error('Expected a public, non-archived demo repository with main as default branch');}
 async checkPages(){await this.checkRepository();const p=await this.api<{build_type:string,html_url:string,cname:string|null}>('/pages');if(p.build_type!=='workflow'||p.cname||p.html_url.replace(/\/$/,'')!==pagesRoot(this.cfg).replace(/\/$/,''))throw Error('Configure GitHub Pages source: GitHub Actions, without custom domain in GD4');}
 private async head(){return (await this.api<{object:{sha:string}}>('/git/ref/heads/'+this.cfg.branch)).object.sha;}
 async snapshot():Promise<Snapshot>{const head=await this.head(),commit=await this.api<{tree:{sha:string}}>('/git/commits/'+head);const t=await this.api<{truncated:boolean,tree:BlobEntry[]}>('/git/trees/'+commit.tree.sha+'?recursive=1');if(t.truncated)throw Error('Repository tree truncated; split demo hosting repository');return {head,tree:commit.tree.sha,entries:t.tree.filter(e=>e.type==='blob')};}
 async read(sha:string){if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid blob SHA');const b=await this.api<{encoding:string,content:string}>('/git/blobs/'+sha);if(b.encoding!=='base64')throw Error('Unexpected blob encoding');return Buffer.from(b.content,'base64');}
 async commit(snap:Snapshot,files:Files,remove:string[],message:string){
 const existing=new Map(snap.entries.map(e=>[e.path,e]));const entries:{path:string,mode:'100644',type:'blob',sha:string|null}[]=[];
 for(const [path,bytes] of files){const sha=blobSha(bytes);if(existing.get(path)?.sha===sha)continue;const b=await this.api<{sha:string}>('/git/blobs','POST',{content:bytes.toString('base64'),encoding:'base64'});if(b.sha!==sha)throw Error('Blob integrity mismatch');entries.push({path,mode:'100644',type:'blob',sha:b.sha});}
 for(const path of remove)if(existing.has(path)&&!files.has(path))entries.push({path,mode:'100644',type:'blob',sha:null});
 if(!entries.length)return snap.head;
 const tree=await this.api<{sha:string}>('/git/trees','POST',{base_tree:snap.tree,tree:entries});const c=await this.api<{sha:string}>('/git/commits','POST',{message,tree:tree.sha,parents:[snap.head]});
 try{await this.api('/git/refs/heads/'+this.cfg.branch,'PATCH',{sha:c.sha,force:false});}catch(e){if(e instanceof GitHubHttpError&&[409,422].includes(e.status)&&await this.head()!==snap.head)throw new Conflict('Concurrent update');throw e;}return c.sha;
 }
}
