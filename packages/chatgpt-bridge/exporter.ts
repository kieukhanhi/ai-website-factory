import {readFile,writeFile,mkdir,rename,rm,lstat,stat,realpath,appendFile} from 'node:fs/promises';
import {join,dirname,sep} from 'node:path';import {createHash,randomBytes} from 'node:crypto';import sharp from 'sharp';import {zodToJsonSchema} from 'zod-to-json-schema';
import {loadEvidence,safeFile} from '../analysis';import {registry} from '../../design-system/registry';import {presetSchema} from '../../schemas/preset.schema';import {tokensSchema} from '../../schemas/tokens.schema';
import {customerSchema,exportManifestSchema,designResponseSchema,bundlePath,exportIdSchema,type Customer,type ExportManifest} from '../../schemas/chatgpt-export.schema';
import rules from '../../config/variant-rules.json';import defaultRecipe from '../../config/industry-recipes/default.json';import medical from '../../config/industry-recipes/medical.json';import restaurant from '../../config/industry-recipes/restaurant.json';import technology from '../../config/industry-recipes/technology.json';import cfg from '../../config/chatgpt-export.json';import {zip} from './zip';
const recipes={corporate:defaultRecipe,medical,restaurant,technology,other:defaultRecipe};
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const pageId=/^p[0-9]{3}$/;const sourceId=/^[A-Za-z0-9_-]{1,100}$/;const assetId=/^asset-[a-f0-9]{20}$/;
export function redactText(s:string){for(const key of [process.env.OPENAI_API_KEY,process.env.FACTORY_GITHUB_TOKEN])if(key)s=s.split(key).join('[REDACTED]');return s.replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|github_pat_[A-Za-z0-9_]{12,}|ghp_[A-Za-z0-9]{12,})\b/g,'[REDACTED]');}
export const redactJson=(v:unknown):unknown=>typeof v==='string'?redactText(v):Array.isArray(v)?v.map(redactJson):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,redactJson(x)])):v;
async function checkedDir(parent:string,name:string){const path=join(parent,name);await mkdir(path,{recursive:true});const s=await lstat(path);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Unsafe export directory');return path;}
async function boundedRead(dir:string,path:string,limit:number){const f=await safeFile(dir,path);if((await stat(f)).size>limit)throw Error('Export file exceeds size limit: '+path);return readFile(f);}
async function png(dir:string,path:string){if(!/\.png$/i.test(path))throw Error('Only PNG screenshots allowed');const b=await boundedRead(dir,path,cfg.maxImageBytes);if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid PNG '+path);const meta=await sharp(b,{limitInputPixels:40000000}).metadata();if(meta.format!=='png')throw Error('Invalid screenshot '+path);return b;}
export type ExportReport={exportId:string,inputHash:string,files:number,bytes:number,archive:string,cached:boolean};
export async function readBundle(root:string,client:string,id:string){const c=customerSchema.shape.client.parse(client),key=exportIdSchema.parse(id);const base=join(root,'clients',c,'exports');const folder=join(base,key);if(await realpath(folder)!==join(await realpath(base),key)||(await lstat(folder)).isSymbolicLink())throw Error('Unsafe export folder');const m=exportManifestSchema.parse(JSON.parse(await readFile(await safeFile(folder,'bundle/manifest.json'),'utf8')));if(m.exportId!==key||m.customer.client!==c)throw Error('Export identity mismatch');return {folder,manifest:m};}
export async function createExport(root:string,raw:Customer):Promise<ExportReport>{
 const customer=customerSchema.parse(raw),dir=join(root,'clients',customer.client);if((await lstat(dir)).isSymbolicLink()||(await lstat(join(root,'clients'))).isSymbolicLink())throw Error('Unsafe client');
 const ingestion=join(dir,'ingestion'),e=await loadEvidence(ingestion);if(e.manifest.client!==customer.client||e.manifest.input.hash!==customer.inputHash)throw Error('Dữ liệu đã thay đổi; thu thập lại trước khi Export');
 const out=await checkedDir(dir,'exports'),reports=await checkedDir(dir,'reports'),lock=join(out,'.export.lock');await mkdir(lock);
 let stage:string|undefined;
 try{const files=new Map<string,Buffer>();let bytes=0;
 const add=(path:string,b:Buffer)=>{bundlePath.parse(path);if(files.has(path))throw Error('Duplicate export file '+path);bytes+=b.length;if(bytes>cfg.maxBytes||files.size>=cfg.maxFiles)throw Error('Gói Export vượt giới hạn; thu thập ít trang hơn');files.set(path,b);};
 const json=(path:string,v:unknown)=>add(path,encode(redactJson(v)));
 const manifest=e.manifest,recipe=recipes[customer.industry],primary=manifest.input.type==='url';
 const allowedVariants=recipe.presets.slice(0,primary?3:1).map((p,i)=>({variant:(['a','b','c'] as const)[i],preset:presetSchema.parse(p)}));
 const pageList:ExportManifest['pages']=[],assetPages:unknown[]=[],pageCatalog:unknown[]=[],sectionList:unknown[]=[],seenPages=new Set<string>(),seenSections=new Set<string>();
 const assets=new Map(manifest.assets.map(a=>[a.id,a]));if(assets.size!==manifest.assets.length)throw Error('Duplicate asset ID');
 for(const a of manifest.assets){if(!assetId.test(a.id)||a.file!=='assets/'+a.sha256+'.webp')throw Error('Invalid asset reference');const b=await boundedRead(ingestion,a.file,cfg.maxImageBytes);if(sha(b)!==a.sha256||b.length!==a.bytes)throw Error('Asset integrity mismatch '+a.id);}
 for(const [i,p] of manifest.pages.entries()){
 if(!pageId.test(p.id)||seenPages.has(p.id))throw Error('Invalid page ID');seenPages.add(p.id);const route=i===0?'/':'/'+p.id+'/',viewport=primary?1440:p.screenshots[0]?.viewport;if(!viewport)throw Error('Missing screenshot');const expected=primary?[1440,768,390]:[viewport];if(p.screenshots.length!==expected.length||expected.some(w=>!p.screenshots.some(s=>s.viewport===w)))throw Error('Missing expected screenshot');
 const shots=[];for(const s of p.screenshots){const source='screenshots/'+p.id+'/'+(primary?s.viewport:'reference')+'.png';if(s.file!==source)throw Error('Invalid screenshot reference');const b=await png(ingestion,source);const meta=await sharp(b).metadata();if(meta.width!==s.width||meta.height!==s.height)throw Error('Screenshot dimensions changed');add(source,b);shots.push({...s,file:source});}
 const content='content/'+p.id+'.md';if(p.text){if(p.text!=='pages/'+p.id+'/content.md')throw Error('Only extracted markdown allowed');const b=await boundedRead(ingestion,p.text,cfg.maxTextBytes);add(content,Buffer.from(redactText(b.toString('utf8'))));}else add(content,Buffer.from('Không có text DOM; chỉ có ảnh tham chiếu. Nội dung cần khách hàng xác nhận.\n'));
 const sections=e.sections.filter(s=>s.pageId===p.id);const relevant=sections.filter(s=>s.viewport===viewport);
 for(const s of sections){if(!sourceId.test(s.id)||seenSections.has(s.id))throw Error('Invalid or duplicate section ID');seenSections.add(s.id);if(s.crop){const path='sections/'+(primary?s.id:p.id+'-'+s.id.split('-s').at(-1))+'.png';if(s.crop!==path)throw Error('Invalid section crop path');add(path,await png(ingestion,path));}sectionList.push(s);}
 if(!relevant.length)throw Error('No analysis sections '+p.id);if(!primary&&relevant.some(s=>!s.crop))throw Error('Missing screenshot crop');
 const usable=p.assetIds.map(id=>{const a=assets.get(id);if(!a)throw Error('Unknown asset '+id);return {src:'images/'+a.id+'.webp',width:a.width,height:a.height,source:a.source,sha256:a.sha256};});
 const allowedImages=['images/office.svg','images/team.svg',...usable.map(a=>a.src)];const heroExpected=usable.some(a=>a.width>=rules.hero.minImageWidth)?rules.hero.withImage:rules.hero.withoutImage;
 pageList.push({sourceId:p.id,route,analysisViewport:viewport,sourceIds:relevant.map(s=>s.id),allowedImages});pageCatalog.push({id:p.id,route,title:p.title,url:p.url,type:p.type,text:content,screenshots:shots,assetIds:p.assetIds,warnings:p.warnings});assetPages.push({sourceId:p.id,allowedImages,heroExpected,assets:usable});
 }
 if(seenSections.size!==e.sections.length)throw Error('Orphan section measurements');
 json('brand.json',e.brand);json('sitemap.json',e.sitemap);json('sections.json',sectionList);json('page-catalog.json',pageCatalog);
 json('asset-catalog.json',{pages:assetPages,placeholders:['images/office.svg','images/team.svg'],note:'Assets remain on local machine; use exact src values only. Placeholder assets need client confirmation.'});
 json('variant-rules.json',{...rules,recipe});
 json('component-catalog.json',registry.map(r=>({id:r.id,type:r.type,variant:r.variant,defaults:r.defaults,propsSchema:zodToJsonSchema(r.schema,{$refStrategy:'none'}),thumbnail:'thumbnails/'+r.id+'.png'})));
 const tokens=[];for(const p of presetSchema.options){const t=tokensSchema.parse(JSON.parse(await boundedRead(root,'design-system/tokens/'+p+'.json',cfg.maxTextBytes).then(b=>b.toString('utf8'))));if(t.id!==p)throw Error('Preset mismatch');tokens.push(t);}
 json('design-tokens.json',tokens);json('output-schema.json',zodToJsonSchema(designResponseSchema,{$refStrategy:'none'}));
 for(const r of registry)add('thumbnails/'+r.id+'.png',await png(join(root,'design-system/thumbnails'),r.id+'.png'));
 const template=(await boundedRead(root,'prompts/chatgpt-design.md',cfg.maxTextBytes)).toString('utf8');if(!template.includes('{{DATA}}'))throw Error('Invalid export prompt template');
 const descriptors=()=>[...files].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,b])=>({path,bytes:b.length,sha256:sha(b)}));
 const warnings=[...manifest.warnings,'Review customer content and images for confidential information before manually uploading to ChatGPT.','Only asset references are exported; original assets stay local.'];
 const metadata={schemaVersion:'1.0' as const,customer,inputType:manifest.input.type,pages:pageList,variants:allowedVariants,warnings};
 const id=sha(encode({metadata: redactJson(metadata),files:descriptors(),promptHash:sha(template)}));
 add('PROMPT.md',Buffer.from(template.replace('{{DATA}}',()=>JSON.stringify({schemaVersion:'1.0',exportId:id,client:customer.client,industry:customer.industry,inputType:manifest.input.type}))));
 const m=exportManifestSchema.parse({...redactJson(metadata) as typeof metadata,exportId:id,files:descriptors()});add('manifest.json',encode(m));
 const archive=zip(files),target=join(out,id);if(archive.length>cfg.maxBytes+cfg.maxFiles*300)throw Error('ZIP exceeds configured limit');
 // Recheck source after preparing export, no output if ingestion changed.
 const now=await loadEvidence(ingestion);if(JSON.stringify(now)!==JSON.stringify(e))throw Error('Ingestion changed during export');
 let cached=false;try{const prior=await readBundle(root,customer.client,id);const old=await readFile(await safeFile(prior.folder,'bundle.zip'));if(!old.equals(archive))throw Error('Existing export archive has changed');for(const [p,b] of files)if(!(await readFile(await safeFile(prior.folder,'bundle/'+p))).equals(b))throw Error('Existing export file changed: '+p);cached=true;}catch(err){if((err as NodeJS.ErrnoException).code!=='ENOENT')throw err;stage=join(out,'.stage-'+randomBytes(8).toString('hex'));await mkdir(stage);for(const [path,b] of files){const file=join(stage,'bundle',path);await mkdir(dirname(file),{recursive:true});await writeFile(file,b,{flag:'wx'});}await writeFile(join(stage,'bundle.zip'),archive,{flag:'wx'});await rename(stage,target);stage=undefined;}
 const report={exportId:id,inputHash:customer.inputHash,files:files.size,bytes:archive.length,archive:'exports/'+id+'/bundle.zip',cached};
 await writeFile(join(reports,'chatgpt-export.json'),JSON.stringify(report,null,2));await appendFile(join(reports,'factory.log'),JSON.stringify({stage:'chatgpt-export',event:cached?'cache-hit':'complete',exportId:id,time:new Date().toISOString()})+'\n');return report;
 }finally{if(stage)await rm(stage,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
