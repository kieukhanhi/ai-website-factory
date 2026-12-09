import {readFile,writeFile,mkdir,rename,rm,lstat,appendFile} from 'node:fs/promises';import {join,dirname} from 'node:path';import {randomBytes,createHash} from 'node:crypto';import {verifyExport,validateDesign} from './validator';import {importRequestSchema,importReportSchema,type ImportReport} from '../../schemas/chatgpt-import.schema';import {customerSchema,exportIdSchema} from '../../schemas/chatgpt-export.schema';import cfg from '../../config/chatgpt-import.json';import {safeFile} from '../analysis';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const encode=(x:unknown)=>JSON.stringify(x,null,2)+'\n';
const max=1+cfg.schemaRetries;
async function directory(p:string){await mkdir(p,{recursive:true});if((await lstat(p)).isSymbolicLink())throw Error('Unsafe import directory');return p;}
async function atomic(path:string,data:unknown){const t=path+'.tmp-'+randomBytes(6).toString('hex');try{await writeFile(t,encode(data),{flag:'wx'});await rename(t,path);}finally{await rm(t,{force:true});}}
async function priorReport(folder:string){try{return importReportSchema.parse(JSON.parse(await readFile(await safeFile(folder,'report.json'),'utf8')));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e;}}
export async function getImportReport(root:string,client:string,exportId:string){const c=customerSchema.shape.client.parse(client),id=exportIdSchema.parse(exportId);const folder=join(root,'clients',c,'imports',id);return priorReport(folder);}
export async function repairPrompt(root:string,report:ImportReport){if(report.status!=='rejected'||!report.remainingAttempts)throw Error('Không còn lượt sửa hoặc JSON đã hợp lệ');const template=await readFile(join(root,'prompts/chatgpt-repair.md'),'utf8');return template.replace('{{DATA}}',()=>JSON.stringify({client:report.client,exportId:report.exportId,remainingAttempts:report.remainingAttempts,issues:report.issues},null,2));}
export async function importDesign(root:string,input:unknown,expectedInputHash:string,stageOnly=false):Promise<ImportReport>{
 const p=importRequestSchema.parse(input);if(Buffer.byteLength(p.text)>cfg.maxBytes)throw Error('File JSON vượt 2 MB');
 const context=await verifyExport(root,p.client,p.exportId,expectedInputHash);
 const base=join(root,'clients',p.client),imports=await directory(join(base,'imports')),folder=await directory(join(imports,p.exportId)),lock=join(folder,'.import.lock');await mkdir(lock);let stage:string|undefined;
 try{const previous=await priorReport(folder),hash=sha(p.text);if(previous?.client!==undefined&&(previous.client!==p.client||previous.exportId!==p.exportId))throw Error('Import report identity mismatch');
 if(!stageOnly&&(previous?.lastSubmissionHash===hash||previous?.status==='locked'))return previous;
 if(stageOnly&&previous?.status!=='validated')throw Error('QC requires current validated import');
 const result=await validateDesign(p.text,context);const failures=previous?.failedAttempts??0;const now=new Date().toISOString();let report:ImportReport;
 if(!result.ok){if(stageOnly)throw Error('Patch invalid: '+JSON.stringify(result.issues));const failedAttempts=failures+1;report={schemaVersion:'1.0',client:p.client,exportId:p.exportId,status:failedAttempts>=max?'locked':'rejected',failedAttempts,remainingAttempts:Math.max(0,max-failedAttempts),issues:result.issues,accepted:previous?.accepted,lastSubmissionHash:hash,updatedAt:now};
 // Invalid payload is never promoted or persisted; only safe diagnostic paths/codes.
 }else{
 const c=result.candidate,revision=sha(encode(result.design)),revisions=await directory(join(folder,'revisions')),target=join(revisions,revision);
 const files=new Map<string,string>([['factory-design.json',encode(result.design)],['site-spec.json',encode(c.siteSpec)],['mapping.json',encode(c.mapping)],['flags.json',encode(c.flags)],['matches.json',encode(c.matches)]]);
 for(const v of c.variants)for(const page of v.pages)files.set('variants/'+v.variant+'/'+(page.route==='/'?'page.json':'pages/'+page.route.slice(1,-1)+'.json'),encode(page));
 const manifest={schemaVersion:'1.0',client:p.client,exportId:p.exportId,revision,inputHash:expectedInputHash,files:[...files].map(([path,data])=>({path,sha256:sha(data)}))};files.set('candidate-manifest.json',encode(manifest));
 try{const s=await lstat(target);if(s.isSymbolicLink()||!s.isDirectory())throw Error('Unsafe revision');for(const [path,data] of files)if(await readFile(await safeFile(target,path),'utf8')!==data)throw Error('Stored revision modified');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;stage=join(revisions,'.stage-'+randomBytes(8).toString('hex'));await mkdir(stage);for(const [path,data] of files){const dst=join(stage,path),parent=dirname(dst);await mkdir(parent,{recursive:true});await writeFile(dst,data,{flag:'wx'});}await rename(stage,target);stage=undefined;}
 report={schemaVersion:'1.0',client:p.client,exportId:p.exportId,status:'validated',failedAttempts:0,remainingAttempts:max,issues:[],accepted:{revision,recipePath:'imports/'+p.exportId+'/revisions/'+revision,variants:c.variants.length,pages:c.siteSpec.pages.length,sections:c.mapping.length,flags:c.flags.length},lastSubmissionHash:hash,updatedAt:now};
 }
 await context.brand.assertCurrent();const checked=importReportSchema.parse(report);if(stageOnly)return checked;await atomic(join(folder,'report.json'),checked);const reports=await directory(join(base,'reports'));await atomic(join(reports,'chatgpt-import.json'),checked);await appendFile(join(reports,'factory.log'),JSON.stringify({stage:'chatgpt-import',event:checked.status,exportId:p.exportId,failedAttempts:checked.failedAttempts,revision:checked.accepted?.revision,time:now})+'\n');return checked;
 }finally{if(stage)await rm(stage,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
