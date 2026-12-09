import {spawnSync} from 'node:child_process';import {existsSync,mkdirSync,appendFileSync,renameSync,rmSync} from 'node:fs';import {resolve} from 'node:path';import {parseArgs} from 'node:util';import {root,loadPage,loadTokens} from '../packages/shared/load';import {slug,variantId} from '../schemas/primitives';import config from '../config/factory.json';import {registry} from '../design-system/registry';
let report:string|undefined;
function log(event:string,details:object={}){if(report)appendFileSync(report,JSON.stringify({time:new Date().toISOString(),event,...details})+'\n');}
try{
 const env=resolve(root,'.env');if(existsSync(env))process.loadEnvFile(env);
 const cmd=process.argv[2];if(!['dev','build','preview','validate','stories'].includes(cmd))throw Error('Unknown command');
 const {values}=parseArgs({args:process.argv.slice(3),options:{client:{type:'string'},variant:{type:'string'},base:{type:'string'},port:{type:'string'},review:{type:'boolean'}}});
 const client=slug.parse(values.client||config.defaultClient),variant=variantId.parse(values.variant||config.defaultVariant);
 const base=values.base||'/';if(!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base))throw Error('Invalid base path');
 const port=values.port||'4321';if(!/^\d{1,5}$/.test(port)||+port<1||+port>65535)throw Error('Invalid port');
 const dir=resolve(root,'clients',client,'reports');mkdirSync(dir,{recursive:true});report=resolve(dir,'factory.log');log('start',{cmd,variant});
 const page=loadPage(client,variant);loadTokens(page.preset,client,variant);console.log('Validated '+client+'/'+variant);
 if(cmd==='validate'){log('success',{cmd});process.exit(0);}
 const isBuild=cmd==='build'||cmd==='stories';
 const target=cmd==='stories'?resolve(root,'.storybook-preview'):resolve(root,'clients',client,'builds',variant),out=isBuild?target+'.stage-'+process.pid:target;
 if(cmd==='preview'&&!existsSync(target))throw Error('Build first');
 const args=[resolve(root,'node_modules/astro/astro.js'),cmd==='stories'?'build':cmd,'--root',resolve(root,'apps/renderer')];
 if(cmd==='dev'||cmd==='preview')args.push('--host','127.0.0.1','--port',port);
 const result=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',env:{...process.env,FACTORY_ROOT:root,FACTORY_PUBLIC_DIR:existsSync(resolve(root,'clients',client,'variants',variant,'public'))?resolve(root,'clients',client,'variants',variant,'public'):resolve(root,'apps/renderer/public'),FACTORY_CLIENT:client,FACTORY_VARIANT:variant,FACTORY_OUT_DIR:out,FACTORY_BASE:cmd==='stories'?'/factory-preview/':base,FACTORY_STORIES:cmd==='stories'?'1':'0',FACTORY_REVIEW:values.review?'1':process.env.FACTORY_REVIEW||'0'}});
 if(result.error||result.status!==0){if(isBuild)rmSync(out,{force:true,recursive:true});throw result.error||Error('Astro exited '+result.status);}
 if(cmd==='stories'){for(const item of registry){if(!existsSync(resolve(out,'component-preview',item.id,'index.html'))){rmSync(out,{force:true,recursive:true});throw Error('Missing component preview: '+item.id);}}}
 if(isBuild){mkdirSync(resolve(target,'..'),{recursive:true});const backup=target+'.backup-'+process.pid;if(existsSync(target))renameSync(target,backup);try{renameSync(out,target)}catch(e){if(existsSync(backup))renameSync(backup,target);throw e}rmSync(backup,{force:true,recursive:true});console.log('Output: '+target);}
 log('success',{cmd});
}catch(e){console.error(e);log('failure',{message:String(e)});process.exitCode=1;}
