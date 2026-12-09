import {mkdir,writeFile,rename,rm,readFile,appendFile,access} from 'node:fs/promises';import {join} from 'node:path';import {createHash} from 'node:crypto';import {slug} from '../../schemas/primitives';import {siteSpecSchema} from '../../schemas/site-spec.schema';import {analyze,loadEvidence} from '../analysis';import {compose} from '../composition';import type {LLM} from '../llm';import type {LlmConfig} from '../llm/config';
export async function generate(root:string,client:string,industry:string,llm:LLM,cfg:LlmConfig){
 const c=slug.parse(client),dir=join(root,'clients',c),ingestion=join(dir,'ingestion'),reports=join(dir,'reports'),lock=join(dir,'.composition.lock'),stage=join(dir,'composition.stage-'+process.pid),target=join(dir,'variants'),backup=join(dir,'composition.backup-'+process.pid);await mkdir(reports,{recursive:true});await mkdir(lock);
 const log=(event:string,extra:object={})=>appendFile(join(reports,'factory.log'),JSON.stringify({stage:'T2/T3',time:new Date().toISOString(),event,...extra})+'\n');
 try{
 const evidence=await loadEvidence(ingestion);const inputHash=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');await log('start',{inputHash});
 const spec=siteSpecSchema.parse(await analyze(root,ingestion,industry,llm,cfg));
 await mkdir(stage);const result=await compose(root,ingestion,stage,c,spec,evidence.manifest,llm,cfg);
 // Publish all variants together only after every page passed local schema. Preserve previous variants on failure.
 let old=false;try{await rename(target,backup);old=true;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 try{await rename(stage,target);}catch(e){if(old)await rename(backup,target);throw e;}
 if(old)await rm(backup,{recursive:true,force:true});await mkdir(join(dir,'analysis'),{recursive:true});await writeFile(join(dir,'analysis/site-spec.json'),JSON.stringify(spec,null,2));
 await writeFile(join(reports,'composition.json'),JSON.stringify({status:'success',inputHash,...result},null,2));await writeFile(join(reports,'analysis.json'),JSON.stringify({status:'success',pages:spec.pages.length,sections:spec.pages.reduce((n,p)=>n+p.sections.length,0)},null,2));await log('complete');return result;
 }catch(e){await writeFile(join(reports,'composition.json'),JSON.stringify({status:'failed',reason:String(e)},null,2));await log('failure',{reason:String(e)});throw e;}finally{await rm(stage,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
