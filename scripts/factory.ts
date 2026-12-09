import {parseArgs} from 'node:util';import {join,resolve} from 'node:path';import {existsSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {root} from '../packages/shared/load';import {slug} from '../schemas/primitives';import {ingest} from '../packages/ingestion';import {crawlerConfigSchema} from '../schemas/ingestion.schema';import crawler from '../config/crawler.json';import {llmConfig} from '../packages/llm/config';import {OpenAiLlm} from '../packages/llm/openai';import {generate} from '../packages/orchestrator/gd3';import {runQuality} from '../packages/quality-control';
import {pagesConfig} from '../packages/deployer/github-pages/config';import {GitHubRepository} from '../packages/deployer/github-pages/repository';
try{
 if(existsSync(join(root,'.env')))process.loadEnvFile(join(root,'.env'));
 const {values}=parseArgs({options:{input:{type:'string'},client:{type:'string'},industry:{type:'string'},'allow-api':{type:'boolean'},refresh:{type:'boolean'},'max-pages':{type:'string'},'skip-ingest':{type:'boolean'},publish:{type:'boolean'},'confirm-public':{type:'boolean'}}});
 if(!values.client||!values.industry||(!values.input&&!values['skip-ingest']))throw Error('Usage: npm run factory -- --input <URL|image> --client <slug> --industry <industry> --allow-api');
 if(values.publish&&!values['confirm-public'])throw Error('--publish requires --confirm-public');
 if(!values['allow-api'])throw Error('Paid LLM calls require explicit --allow-api. No request made.');
 const client=slug.parse(values.client),cfg=llmConfig(),key=process.env.OPENAI_API_KEY;if(!key)throw Error('Set OPENAI_API_KEY in .env');
 if(values.publish)await new GitHubRepository(pagesConfig(),process.env.FACTORY_GITHUB_TOKEN||'').checkPages();
 if(!values['skip-ingest']){const r=await ingest({root,client,input:values.input!,config:crawlerConfigSchema.parse({...crawler,...(values['max-pages']?{maxPages:Number(values['max-pages'])}:{})}),refresh:values.refresh});if(r.manifest.status!=='success')throw Error('T1 partial; resolve ingestion errors before T2');}
 const llm=new OpenAiLlm(root,cfg,key,join(root,'clients',client,'reports','costs.json'));
 const result=await generate(root,client,values.industry,llm,cfg,values.refresh);
 const quality=[];for(const v of result.variants){quality.push(await runQuality(root,client,v.variant,{llm,llmCfg:cfg,repair:true,refresh:values.refresh}));}
 if(values.publish&&quality.some(q=>q.status!=='passed'))throw Error('QC blocked publication; review quality reports');
 if(values.publish){const r=spawnSync(process.execPath,[resolve(root,'node_modules/tsx/dist/cli.mjs'),'scripts/deploy.ts','--client',client,'--variant','all','--confirm-public'],{cwd:root,stdio:'inherit'});if(r.status!==0)throw Error('Deployment not verified; check client deployments reports');}
 else for(const v of result.variants){const r=spawnSync(process.execPath,[resolve(root,'node_modules/tsx/dist/cli.mjs'),'scripts/run.ts','build','--client',client,'--variant',v.variant],{cwd:root,stdio:'inherit'});if(r.status!==0)throw Error('Build failed: '+v.variant);}
 console.log(JSON.stringify({status:values.publish?'published':'local-builds-ready',...result,preview:'Run npm run preview -- --client '+client+' --variant a',qc:quality,deployment:values.publish?'See clients/'+client+'/deployments':'Local only; opt in with --publish --confirm-public'},null,2));
}catch(e){console.error(String(e));process.exitCode=1;}
