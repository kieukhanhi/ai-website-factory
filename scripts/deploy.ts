import {parseArgs} from 'node:util';import {existsSync} from 'node:fs';import {mkdir,rm,writeFile,appendFile} from 'node:fs/promises';import {join,resolve} from 'node:path';import {spawnSync} from 'node:child_process';import {root} from '../packages/shared/load';import {slug,variantId} from '../schemas/primitives';import {pagesConfig,basePath} from '../packages/deployer/github-pages/config';import {configuredDeployer} from '../packages/deployer';import {GitHubRepository} from '../packages/deployer/github-pages/repository';import {requireQualityPass} from '../packages/quality-control';
import {PendingPublication} from '../packages/deployer/github-pages';
let lock:string|undefined;
try{if(existsSync(join(root,'.env')))process.loadEnvFile(join(root,'.env'));const {values}=parseArgs({options:{client:{type:'string'},variant:{type:'string'},'confirm-public':{type:'boolean'},'expires-at':{type:'string'},remove:{type:'boolean'}}});
 if(!values.client||!values.variant||!values['confirm-public'])throw Error('Usage: npm run deploy -- --client <slug> --variant <a|b|c|all> --confirm-public [--expires-at ISO] [--remove]');
 const c=slug.parse(values.client),cfg=pagesConfig(),variants=values.variant==='all'?(['a','b','c'] as const).filter(v=>existsSync(join(root,'clients',c,'variants',v,'page.json'))):[variantId.parse(values.variant)];if(!variants.length)throw Error('No variants');
 // Fail before build if hosting is not ready. The public opt-in is required on every invocation.
 await new GitHubRepository(cfg,process.env.FACTORY_GITHUB_TOKEN||'').checkPages();
 const dir=join(root,'clients',c),reports=join(dir,'reports');await mkdir(reports,{recursive:true});await mkdir(join(dir,'.deploy.lock'));lock=join(dir,'.deploy.lock');
 const deployer=configuredDeployer(),results=[];
 for(const v of variants){const log=(data:object)=>appendFile(join(reports,'factory.log'),JSON.stringify({stage:'T4-deploy',variant:v,time:new Date().toISOString(),...data})+'\n');
 try{await log({event:'start'});if(values.remove){await deployer.remove(c,v);results.push({variant:v,status:'removed'});}else{await requireQualityPass(root,c,v);const base=basePath(cfg,c,v);const r=spawnSync(process.execPath,[resolve(root,'node_modules/tsx/dist/cli.mjs'),'scripts/run.ts','build','--client',c,'--variant',v,'--base',base],{cwd:root,stdio:'inherit'});if(r.status!==0)throw Error('Build failed: '+v);
 await requireQualityPass(root,c,v);const d=await deployer.deploy({client:c,variant:v,buildDir:join(dir,'builds',v),expiresAt:values['expires-at']});results.push({variant:v,status:'published',...d});}
 await mkdir(join(dir,'deployments'),{recursive:true});await writeFile(join(dir,'deployments',v+'.json'),JSON.stringify(results.at(-1),null,2));await log({event:'complete',result:results.at(-1)});
 }catch(e){const record=e instanceof PendingPublication?{variant:v,status:'pending-publication',url:e.url,revision:e.revision,commit:e.commit}:{variant:v,status:'failed',reason:String(e)};await mkdir(join(dir,'deployments'),{recursive:true});await writeFile(join(dir,'deployments',v+'.json'),JSON.stringify(record,null,2));await log({event:'failure',record});throw e;}}
 console.log(JSON.stringify({results,qc:c==='_example'?'Synthetic fixture, no customer QC claim':'Verified QC report'},null,2));
}catch(e){console.error(String(e));process.exitCode=1;}finally{if(lock)await rm(lock,{recursive:true,force:true});}
