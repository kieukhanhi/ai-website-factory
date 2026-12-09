import {readFile,realpath,stat} from 'node:fs/promises';import {resolve,sep,join} from 'node:path';import sharp from 'sharp';
import {manifestSchema,sitemapSchema} from '../../schemas/ingestion.schema';import {brandSchema} from '../../schemas/brand.schema';import {sectionsSchema} from '../../schemas/sections.schema';import {analysisResultSchema,siteSpecSchema,type SiteSpec} from '../../schemas/site-spec.schema';import {prompt} from '../llm/prompts';import type {LLM} from '../llm';import type {LlmConfig} from '../llm/config';import {z} from 'zod';
export async function safeFile(dir:string,path:string){const base=await realpath(dir),file=await realpath(resolve(base,path));if(!file.startsWith(base+sep)||!(await stat(file)).isFile())throw Error('Unsafe input file');return file;}
export async function loadEvidence(dir:string){const read=async(p:string)=>JSON.parse(await readFile(await safeFile(dir,p),'utf8'));const manifest=manifestSchema.parse(await read('manifest.json'));if(manifest.status!=='success')throw Error('T1 must succeed before T2');return {manifest,brand:brandSchema.parse(await read('brand.json')),sitemap:sitemapSchema.parse(await read('sitemap.json')),sections:sectionsSchema.parse(await read('sections.json'))};}
export async function visionImage(file:string,cfg:LlmConfig){return sharp(file,{limitInputPixels:40000000}).resize({width:cfg.maxImageWidth,height:2400,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).png().toBuffer();}
export async function analyze(root:string,dir:string,industry:string,llm:LLM,cfg:LlmConfig):Promise<SiteSpec>{
 const e=await loadEvidence(dir),pages:SiteSpec['pages']=[];let tone='';
 for(const p of e.manifest.pages){
 const viewport=e.manifest.input.type==='url'?1440:p.screenshots[0].viewport;
 const sections=e.sections.filter(s=>s.pageId===p.id&&s.viewport===viewport),content=p.text?await readFile(await safeFile(dir,p.text),'utf8'):'';
 const shots=[...p.screenshots.map(x=>({path:x.file,label:'page-'+x.viewport})),...sections.filter(s=>s.crop).map(s=>({path:s.crop!,label:s.id}))].slice(0,cfg.maxImagesPerCall);
 const images=await Promise.all(shots.map(async s=>visionImage(await safeFile(dir,s.path),cfg)));
 const ids=new Set(sections.map(s=>s.id));const schema=analysisResultSchema.superRefine((value,ctx)=>{const seen=new Set(value.sections.map(s=>s.sourceId));if(seen.size!==ids.size||value.sections.length!==ids.size||[...seen].some(x=>!ids.has(x)))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Classify every source section ID exactly once'});});
 // Explicit field allowlist. Never read source.html/rendered.html or send raw HTML.
 const data={industry,title:p.title,sourceId:p.id,content:content.slice(0,cfg.maxTextCharsPerPage),brand:e.brand,sections:sections.map(({id,tag,bbox,background,text,images,buttons,links,fontFamily,fontSize})=>({id,tag,bbox,background,text:text?.slice(0,2400)??null,images,buttons,links,fontFamily,fontSize})),imageLabels:shots.map(x=>x.label)};
 const result=await llm.generateJson(await prompt(root,'analyze-site',data),schema,images);
 if(!tone)tone=result.tone;
 pages.push({sourceId:p.id,route:p===e.manifest.pages[0]?'/':'/'+p.id+'/',title:p.title,content,summary:result.summary,sections:sections.map(s=>result.sections.find(x=>x.sourceId===s.id)!),measurements:sections});
 }
 return siteSpecSchema.parse({schemaVersion:'1.0',industry,tone,brand:e.brand,sitemap:e.sitemap,inputType:e.manifest.input.type,pages});
}
