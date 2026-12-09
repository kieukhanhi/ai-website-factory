import {createHash} from 'node:crypto';import {mkdir,readFile,writeFile,rename,rm,appendFile,stat,lstat} from 'node:fs/promises';import {join,resolve,basename} from 'node:path';import {slug} from '../../schemas/primitives';import {manifestSchema,sitemapSchema,crawlerConfigSchema,type CrawlConfig,type Manifest} from '../../schemas/ingestion.schema';import {brandSchema} from '../../schemas/brand.schema';import {sectionsSchema} from '../../schemas/sections.schema';import {crawl,CrawlBlocked} from './crawler';import {ingestImage} from './image-analyzer';import {normalizeUrl} from './network';
export const engineVersion='0.2.0';
const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
const json=(data:unknown)=>JSON.stringify(data,null,2)+'\n';
export async function ingest(options:{root:string,client:string,input:string,config:CrawlConfig,refresh?:boolean},testOrigin?:string){
 const client=slug.parse(options.client),cfg=crawlerConfigSchema.parse(options.config),dir=resolve(options.root,'clients',client),reports=join(dir,'reports'),out=join(dir,'ingestion'),lock=join(dir,'.ingestion.lock');
 await mkdir(dir,{recursive:true});for(const p of [dir,resolve(options.root,'clients')])if((await lstat(p)).isSymbolicLink())throw Error('Symlink client paths are not supported');
 await mkdir(reports,{recursive:true});try{await mkdir(lock);}catch{throw Error('Client ingestion locked; check for an active run before removing .ingestion.lock');}
 const stage=join(dir,'ingestion.stage-'+process.pid),backup=join(dir,'ingestion.backup-'+process.pid);
 const log=async(event:string,details:object={})=>appendFile(join(reports,'factory.log'),JSON.stringify({time:new Date().toISOString(),stage:'T1',event,...details})+'\n');
 try{
 const isUrl=/^https?:\/\//i.test(options.input);if(!isUrl&&/^[a-z]+:\/\//i.test(options.input))throw Error('Unsupported URL scheme');
 const source=isUrl?normalizeUrl(options.input).href:basename(options.input);let buffer:Buffer|undefined;
 if(!isUrl){const file=resolve(options.input);if(!/\.(png|jpe?g|webp|avif)$/i.test(file))throw Error('Supported screenshot formats: PNG, JPEG, WebP, AVIF');if((await stat(file)).size>cfg.maxImageBytes)throw Error('Input image exceeds byte limit');buffer=await readFile(file);}
 const inputHash=digest(json({engineVersion,cfg,source,bytes:buffer?digest(buffer):null}));
 await log('start',{type:isUrl?'url':'image',source,inputHash});
 if(!options.refresh){try{const existing=manifestSchema.parse(JSON.parse(await readFile(join(out,'manifest.json'),'utf8')));if(existing.status==='success'&&existing.input.hash===inputHash){sitemapSchema.parse(JSON.parse(await readFile(join(out,'sitemap.json'),'utf8')));brandSchema.parse(JSON.parse(await readFile(join(out,'brand.json'),'utf8')));const sections=sectionsSchema.parse(JSON.parse(await readFile(join(out,'sections.json'),'utf8')));const files=[...existing.pages.flatMap(p=>[p.html,p.renderedHtml,p.text,...p.screenshots.map(s=>s.file)]),...existing.assets.map(a=>a.file),...sections.map(s=>s.crop)].filter((p):p is string=>!!p);await Promise.all(files.map(p=>stat(join(out,p))));await log('cache-hit');return {manifest:existing,directory:out,cached:true};}}catch{/* missing or invalid cache, rebuild */}}
 await mkdir(stage,{recursive:false});
 const result=isUrl?await crawl(source,stage,cfg,testOrigin):await ingestImage(buffer!,source,stage,cfg);
 const web=isUrl?result as Awaited<ReturnType<typeof crawl>>:undefined;
 const manifest:Manifest=manifestSchema.parse({schemaVersion:'1.0',engineVersion,client,input:{type:isUrl?'url':'image',source,hash:inputHash},status:web?.failedPages.length?'partial':'success',pages:result.pages,assets:result.assets,warnings:web?.warnings??result.brand.warnings??[],failedPages:web?.failedPages??[]});
 const sitemap=sitemapSchema.parse(web?.sitemap??{schemaVersion:'1.0',source,pages:[],edges:[]});
 await Promise.all([writeFile(join(stage,'manifest.json'),json(manifest)),writeFile(join(stage,'sitemap.json'),json(sitemap)),writeFile(join(stage,'brand.json'),json(brandSchema.parse(result.brand))),writeFile(join(stage,'sections.json'),json(sectionsSchema.parse(result.sections)))]);
 let had=false;try{await rename(out,backup);had=true;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 try{await rename(stage,out);}catch(e){if(had)await rename(backup,out);throw e;}if(had)await rm(backup,{recursive:true,force:true});
 await writeFile(join(reports,'ingestion.json'),json({status:manifest.status,pages:manifest.pages.length,sections:result.sections.length,assets:manifest.assets.length,warnings:manifest.warnings,failedPages:manifest.failedPages}));await log('complete',{status:manifest.status});return {manifest,directory:out,cached:false};
 }catch(e){const failure={status:'failed',reason:String(e),fallback:e instanceof CrawlBlocked?'screenshot':null};await writeFile(join(reports,'ingestion.json'),json(failure));await log('failure',failure);throw e;}finally{await rm(stage,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
