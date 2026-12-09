import {readFile,writeFile,mkdir,rename,rm,lstat,appendFile,mkdtemp} from 'node:fs/promises';import {join,dirname} from 'node:path';import {randomBytes} from 'node:crypto';import {isDeepStrictEqual} from 'node:util';
import {safeFile} from '../analysis';import {requireManualPublish} from './manual-qc';import {manualPublicationSchema,manualPublishSchema,type ManualPublication} from '../../schemas/manual-publish.schema';import {customerSchema} from '../../schemas/chatgpt-export.schema';import {variantId} from '../../schemas/primitives';import {configuredDeployer,type Deployer} from '../deployer';import {PendingPublication} from '../deployer/github-pages';import {basePath,pagesRoot,pagesConfig,type PagesConfig} from '../deployer/github-pages/config';import {collectBuild,revision,type Files} from '../deployer/github-pages/build';import {redactText} from './exporter';
const encode=(v:unknown)=>JSON.stringify(v,null,2)+'\n';
async function dir(p:string){await mkdir(p,{recursive:true});const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Unsafe publication directory');return p;}
async function atomic(p:string,v:unknown){const t=p+'.tmp-'+randomBytes(6).toString('hex');try{await writeFile(t,encode(v),{flag:'wx'});await rename(t,p);}finally{await rm(t,{force:true});}}
export async function getManualPublication(root:string,client:string,variant:string){const c=customerSchema.shape.client.parse(client),v=variantId.parse(variant);try{const r=manualPublicationSchema.parse(JSON.parse(await readFile(await safeFile(join(root,'clients',c,'reports','manual-publications'),v+'.json'),'utf8')));if(r.client!==c||r.variant!==v)throw Error('Publication identity mismatch');return r;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e;}}
/** Rebase the already QC-reviewed static output. Do not rebuild with newer templates. Only
 * known absolute local href/src paths change; binary assets and content are unchanged. */
export function rebaseApprovedFiles(files:Files,base:string):Files{
 if(!/^\/[A-Za-z0-9_-]+\/[a-z0-9-]+\/[abc]\/$/.test(base))throw Error('Invalid Pages base');
 const result:Files=new Map();
 for(const [name,b] of files){
 if(name.endsWith('.html')){
 const html=b.toString('utf8').replace(/<[^>]+>/g,tag=>tag.replace(/(\s(?:href|src)\s*=\s*)(["'])(\/[^"']*)\2/gi,(_m:string,prefix:string,q:string,url:string)=>{
 if(url.startsWith('//'))throw Error('Unexpected protocol-relative URL');const path=url.split(/[?#]/)[0];const key=path.endsWith('/')?path.slice(1)+'index.html':path.slice(1);if(!files.has(key))throw Error('Missing approved local resource '+url);return prefix+q+base+url.slice(1)+q;
 }));
 // The existing renderer uses src/href only for root-relative resources. Reject other
 // root-relative markup rather than silently shipping unsupported future components.
 if(/(?:\s(?:srcset|poster|action|data)\s*=\s*["']\s*\/|url\(\s*["']?\/(?!\/))/i.test(html))throw Error('Unsupported root-relative markup');
 result.set(name,Buffer.from(html));
 }else{if(/\.(?:css|js|mjs)$/.test(name)){const t=b.toString('utf8');if(/url\(\s*["']?\/(?!\/)|(?:import\s*(?:\(|[^;]*?\sfrom\s*)|fetch\s*\()\s*["']\/(?!\/)/.test(t))throw Error('Unsupported root-relative asset');}result.set(name,b);}
 }
 return result;
}
export type ManualPublishOptions={cfg?:PagesConfig,deployer?:Deployer,onRecord?:(r:ManualPublication)=>void};
export async function publishManual(root:string,input:unknown,opts:ManualPublishOptions={}):Promise<ManualPublication>{
 const p=manualPublishSchema.parse(input),cfg=opts.cfg??pagesConfig(),url=new URL(p.client+'/'+p.variant+'/',pagesRoot(cfg)).href;
 // No hosting calls or local publication record until the QC gate succeeds.
 const approved=await requireManualPublish(root,p.client,p.qcId,p.buildId,p.variant);
 const clientDir=join(root,'clients',p.client),reports=await dir(join(clientDir,'reports')),records=await dir(join(reports,'manual-publications')),lock=join(clientDir,'.manual-publish.lock');await mkdir(lock);
 let staging:string|undefined;let record:ManualPublication|undefined;
 const save=async(r:ManualPublication)=>{const v=manualPublicationSchema.parse(r);await atomic(join(records,p.variant+'.json'),v);await appendFile(join(reports,'factory.log'),encode({stage:'manual-publish',...v}));opts.onRecord?.(v);return v;};
 try{
 const previous=await getManualPublication(root,p.client,p.variant),lastVerified=previous?.repository===cfg.repository?previous.lastVerified:undefined;
 const files=await collectBuild(approved.sourceDir,'/',cfg),prefix=basePath(cfg,p.client,p.variant),rebased=rebaseApprovedFiles(files,prefix);
 // Recheck exact bytes and QC after staging, so a new import, changed review, or altered build cannot be shipped.
 staging=await mkdtemp(join(clientDir,'.publish-stage-'));for(const [name,b] of rebased){const file=join(staging,name);await mkdir(dirname(file),{recursive:true});await writeFile(file,b,{flag:'wx'});}
 const staged=await collectBuild(staging,prefix,cfg),rev=revision(staged);if(rev!==revision(rebased))throw Error('Staged output changed');
 const latest=await requireManualPublish(root,p.client,p.qcId,p.buildId,p.variant);if(latest.reviewHash!==approved.reviewHash||!isDeepStrictEqual(latest.build,approved.build))throw Error('QC changed before publish');
 const sourceAgain=await collectBuild(latest.sourceDir,'/',cfg);if(revision(sourceAgain)!==revision(files))throw Error('Approved output changed');
 // Retain the same expiry for identical publication retries; a changed release renews the TTL.
 record=await save({schemaVersion:'1.0',client:p.client,variant:p.variant,repository:cfg.repository,url,buildId:p.buildId,qcId:p.qcId,reviewHash:approved.reviewHash,score:approved.session.reviewed!.score,status:'publishing',revision:rev,lastVerified,updatedAt:new Date().toISOString()});
 const deployed=await (opts.deployer??configuredDeployer()).deploy({client:p.client,variant:p.variant,buildDir:staging});
 if(deployed.url!==url||deployed.revision!==rev||!deployed.expiresAt||Date.parse(deployed.expiresAt)<=Date.now())throw Error('Unexpected verified publication identity/expiry');
 const verified={url,revision:rev,buildId:p.buildId,qcId:p.qcId,reviewHash:approved.reviewHash,score:record.score,verifiedAt:new Date().toISOString(),expiresAt:deployed.expiresAt};
 return await save({...record,status:'published',lastVerified:verified,updatedAt:new Date().toISOString()});
 }catch(e){if(record){const pending=e instanceof PendingPublication&&e.url===url&&e.revision===record.revision;await save({...record,status:pending?'pending-publication':'failed',commit:pending?e.commit:undefined,message:redactText(e instanceof Error?e.message:String(e)).slice(0,1200),updatedAt:new Date().toISOString()});}throw e;
 }finally{if(staging)await rm(staging,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
