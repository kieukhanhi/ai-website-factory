import {sectionImages} from '../../schemas/section-images';
import {readFile,lstat,stat} from 'node:fs/promises';import {join} from 'node:path';import {createHash} from 'node:crypto';import {isDeepStrictEqual} from 'node:util';import {zodToJsonSchema} from 'zod-to-json-schema';
import {loadEvidence,safeFile} from '../analysis';import {readBundle,redactJson,redactText} from './exporter';import {designResponseSchema,type ExportManifest} from '../../schemas/chatgpt-export.schema';import {siteSpecSchema,type SiteSpec} from '../../schemas/site-spec.schema';import {pageSchema,type Page} from '../../schemas/page.schema';import {presetSchema} from '../../schemas/preset.schema';import {tokensSchema} from '../../schemas/tokens.schema';import {registry} from '../../design-system/registry';import {z} from 'zod';import type {ImportIssue} from '../../schemas/chatgpt-import.schema';import rules from '../../config/variant-rules.json';import defaultRecipe from '../../config/industry-recipes/default.json';import medical from '../../config/industry-recipes/medical.json';import restaurant from '../../config/industry-recipes/restaurant.json';import technology from '../../config/industry-recipes/technology.json';import cfg from '../../config/chatgpt-import.json';import exportCfg from '../../config/chatgpt-export.json';
const recipes={corporate:defaultRecipe,medical,restaurant,technology,other:defaultRecipe};
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const encode=(x:unknown)=>JSON.stringify(x,null,2)+'\n';
const norm=(x:string)=>x.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
const ids=registry.map(r=>r.id as string),fallback=rules.fallback as Record<string,string>;
const sameSet=(a:string[],b:string[])=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
const requireMatch=(ok:boolean,msg:string)=>{if(!ok)throw Error('Export không còn hợp lệ: '+msg+'. Hãy thu thập/Export lại.');};
export async function verifyExport(root:string,client:string,exportId:string,inputHash:string){
 const base=join(root,'clients',client);for(const p of [join(root,'clients'),base,join(base,'ingestion'),join(base,'exports')])requireMatch(!(await lstat(p)).isSymbolicLink(),'unsafe directory');
 const b=await readBundle(root,client,exportId),m=b.manifest,ingestion=join(base,'ingestion'),e=await loadEvidence(ingestion);
 requireMatch(m.customer.inputHash===inputHash&&e.manifest.input.hash===inputHash&&e.manifest.client===client&&m.inputType===e.manifest.input.type,'customer/input hash');
 requireMatch(m.files.length<=exportCfg.maxFiles&&new Set(m.files.map(f=>f.path)).size===m.files.length,'file list');
 const files=new Map<string,Buffer>();let total=0;
 for(const d of m.files){const file=await safeFile(b.folder,'bundle/'+d.path);total+=d.bytes;requireMatch(total<=exportCfg.maxBytes&&(await stat(file)).size===d.bytes,'file size');const bytes=await readFile(file);requireMatch(sha(bytes)===d.sha256,'file checksum '+d.path);files.set(d.path,bytes);}
 const get=(p:string)=>{const x=files.get(p);if(!x)throw Error('Export missing '+p);return x;};
 const template=await readFile(join(root,'prompts/chatgpt-design.md'),'utf8');
 const metadata={schemaVersion:m.schemaVersion,customer:m.customer,inputType:m.inputType,pages:m.pages,variants:m.variants,warnings:m.warnings};
 const descriptors=m.files.filter(x=>x.path!=='PROMPT.md').sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 requireMatch(sha(encode({metadata,files:descriptors,promptHash:sha(template)}))===exportId,'export ID or prompt version');
 const eq=(p:string,value:unknown)=>requireMatch(isDeepStrictEqual(JSON.parse(get(p).toString('utf8')),redactJson(value)),p);
 eq('brand.json',e.brand);eq('sitemap.json',e.sitemap);
 const ordered=e.manifest.pages.flatMap(p=>e.sections.filter(s=>s.pageId===p.id));eq('sections.json',ordered);
 eq('output-schema.json',zodToJsonSchema(designResponseSchema,{$refStrategy:'none'}));
 eq('component-catalog.json',registry.map(r=>({id:r.id,type:r.type,variant:r.variant,defaults:r.defaults,propsSchema:zodToJsonSchema(r.schema,{$refStrategy:'none'}),thumbnail:'thumbnails/'+r.id+'.png'})));
 const recipe=recipes[m.customer.industry];eq('variant-rules.json',{...rules,recipe});const tokens=[];for(const p of presetSchema.options)tokens.push(tokensSchema.parse(JSON.parse(await readFile(join(root,'design-system/tokens',p+'.json'),'utf8'))));eq('design-tokens.json',tokens);
 const expectedVariants=recipe.presets.slice(0,m.inputType==='url'?3:1).map((p,i)=>({variant:['a','b','c'][i],preset:p}));requireMatch(isDeepStrictEqual(m.variants,expectedVariants),'variant/preset list');
 requireMatch(m.pages.length===e.manifest.pages.length,'page count');
 const pageCatalog=[],assetPages=[];for(const [i,p] of e.manifest.pages.entries()){const mp=m.pages[i],viewport=m.inputType==='url'?1440:p.screenshots[0].viewport,route=i===0?'/':'/'+p.id+'/';const sections=e.sections.filter(s=>s.pageId===p.id&&s.viewport===viewport);
 requireMatch(mp.sourceId===p.id&&mp.route===route&&mp.analysisViewport===viewport&&isDeepStrictEqual(mp.sourceIds,sections.map(s=>s.id)),'source IDs/route');
 const assets=p.assetIds.map(id=>{const a=e.manifest.assets.find(a=>a.id===id);if(!a)throw Error('Missing asset');return a;});
 const allowedImages=['images/office.svg','images/team.svg',...assets.map(a=>'images/'+a.id+'.webp')];requireMatch(isDeepStrictEqual(mp.allowedImages,allowedImages),'asset allowlist');
 assetPages.push({sourceId:p.id,allowedImages,heroExpected:assets.some(a=>a.width>=rules.hero.minImageWidth)?rules.hero.withImage:rules.hero.withoutImage,assets:assets.map(a=>({src:'images/'+a.id+'.webp',width:a.width,height:a.height,source:a.source,sha256:a.sha256}))});
 const content='content/'+p.id+'.md',actual=p.text?redactText(await readFile(await safeFile(ingestion,p.text),'utf8')):'Không có text DOM; chỉ có ảnh tham chiếu. Nội dung cần khách hàng xác nhận.\n';
 requireMatch(get(content).toString('utf8')===actual,'source text changed');
 for(const s of p.screenshots)requireMatch(sha(await readFile(await safeFile(ingestion,s.file)))===sha(get(s.file)),'screenshot changed');
 pageCatalog.push({id:p.id,route,title:p.title,url:p.url,type:p.type,text:content,screenshots:p.screenshots,assetIds:p.assetIds,warnings:p.warnings});
 }
 eq('page-catalog.json',pageCatalog);eq('asset-catalog.json',{pages:assetPages,placeholders:['images/office.svg','images/team.svg'],note:'Assets remain on local machine; use exact src values only. Placeholder assets need client confirmation.'});
 for(const s of ordered)if(s.crop)requireMatch(sha(await readFile(await safeFile(ingestion,s.crop)))===sha(get(s.crop)),'crop changed');
 for(const a of e.manifest.assets){const file=await safeFile(ingestion,a.file);requireMatch((await stat(file)).size===a.bytes&&sha(await readFile(file))===a.sha256,'original asset changed');}
 for(const p of ['images/office.svg','images/team.svg'])await safeFile(join(root,'apps/renderer/public'),p);
 return {manifest:m,evidence:e,ingestion};
}
export type VerifiedExport=Awaited<ReturnType<typeof verifyExport>>;
export type Candidate={siteSpec:SiteSpec,variants:{variant:string,preset:string,pages:Page[]}[],mapping:{variant:string,route:string,sectionId:string,sourceIds:string[]}[],flags:{variant:string,route:string,sectionId:string,sourceIds:string[],kind:'missingComponent'|'needsClientConfirm'}[],matches:{sourceId:string,componentId:string,score:number,missing:boolean}[]};
export type Validation={ok:true,candidate:Candidate,design:z.infer<typeof designResponseSchema>}|{ok:false,issues:ImportIssue[]};
export async function validateDesign(text:string,ctx:VerifiedExport):Promise<Validation>{
 const issues:ImportIssue[]=[];const add=(path:string,code:string,message:string)=>{if(issues.length<cfg.maxIssues)issues.push({path:path.slice(0,500),code,message});};
 let raw:unknown;try{raw=JSON.parse(text.replace(/^\uFEFF/,''));}catch{return {ok:false,issues:[{path:'$',code:'invalid_json',message:'JSON không hợp lệ. Chỉ gửi file JSON, không dùng khối Markdown.'}]};}
 const parsed=designResponseSchema.safeParse(raw);if(!parsed.success){for(const issue of parsed.error.issues)add(issue.path.map(p=>typeof p==='number'?String(p):/^[A-Za-z0-9_-]+$/.test(p)?p:'?').join('.')||'$',issue.code,'Sai schema: '+issue.code);return {ok:false,issues};}
 const d=parsed.data,m=ctx.manifest,e=ctx.evidence;
 const visit=(v:unknown,path:string)=>{if(typeof v==='string'&&/[<>]/.test(v))add(path,'markup','Không cho phép HTML hoặc markup');else if(Array.isArray(v))v.forEach((x,i)=>visit(x,path+'.'+i));else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v))visit(x,path+'.'+k);};visit(d,'$');
 if(d.client!==m.customer.client)add('client','customer','Không đúng mã khách hàng đã Export');if(d.exportId!==m.exportId)add('exportId','export_id','Không đúng exportId hiện tại');
 const pages=m.pages.map(p=>p.sourceId),sources=m.pages.flatMap(p=>p.sourceIds);
 if(!sameSet(d.analysis.map(p=>p.sourceId),pages))add('analysis','page_coverage','Mỗi trang nguồn phải có đúng một kết quả phân tích');
 for(const [i,a] of d.analysis.entries()){const p=m.pages.find(p=>p.sourceId===a.sourceId);if(!p||!sameSet(a.result.sections.map(s=>s.sourceId),p.sourceIds))add('analysis.'+i+'.result.sections','source_coverage','Phải phân loại đúng mỗi sourceId của trang một lần');}
 const matches:Candidate['matches']=[];if(m.inputType==='url'){if(d.componentMatches.length)add('componentMatches','unexpected_matches','Nhánh URL yêu cầu mảng rỗng');}
 else{if(!sameSet(d.componentMatches.map(x=>x.sourceId),sources))add('componentMatches','match_coverage','Mỗi section ảnh phải có đúng một bộ điểm');for(const [i,x] of d.componentMatches.entries()){if(!sameSet(x.result.scores.map(s=>s.componentId),ids)){add('componentMatches.'+i+'.result.scores','component_scores','Phải chấm đủ mọi component ID đúng một lần');continue;}const top=[...x.result.scores].sort((a,b)=>b.score-a.score||a.componentId.localeCompare(b.componentId))[0];matches.push({sourceId:x.sourceId,componentId:top.componentId,score:top.score,missing:top.score<60});}}
 if(!sameSet(d.variants.map(v=>v.variant),m.variants.map(v=>v.variant)))add('variants','variant_coverage','Thiếu, trùng hoặc thừa phương án');
 for(const [vi,v] of d.variants.entries()){const vp='variants.'+vi,expected=m.variants.find(x=>x.variant===v.variant);if(!expected||v.preset!==expected.preset)add(vp+'.preset','preset','Preset phải đúng manifest của phương án');if(!sameSet(v.pages.map(p=>p.sourceId),pages))add(vp+'.pages','page_coverage','Mỗi phương án phải có đủ trang đúng một lần');
 for(const [pi,p] of v.pages.entries()){const pp=vp+'.pages.'+pi,mp=m.pages.find(x=>x.sourceId===p.sourceId);if(!mp){add(pp,'source_page','Trang không thuộc gói Export');continue;}const classifications=d.analysis.find(x=>x.sourceId===p.sourceId)?.result.sections??[],original=e.manifest.pages.find(x=>x.id===p.sourceId)!;const seen:string[]=[];const sectionIds=p.plan.sections.map(x=>x.section.id);
 if(new Set(sectionIds).size!==sectionIds.length)add(pp+'.plan.sections','duplicate_section','ID section không được trùng trong trang');
 if(/[<>]/.test(p.plan.title)||!p.plan.title.trim())add(pp+'.plan.title','title','Tiêu đề trang phải là text');
 for(const [si,item] of p.plan.sections.entries()){const sp=pp+'.plan.sections.'+si,s=item.section,props=s.props;seen.push(...item.sourceIds);if(m.inputType==='image'&&item.sourceIds.length>1)add(sp+'.sourceIds','image_source_count','Mỗi section chỉ đại diện tối đa một khối ảnh');
 for(const id of item.sourceIds){const cls=classifications.find(x=>x.sourceId===id);if(!mp.sourceIds.includes(id)||!cls){add(sp+'.sourceIds','unknown_source','Source ID không thuộc trang hoặc viewport');continue;}if(m.inputType==='image'){const best=matches.find(x=>x.sourceId===id);if(!best||best.componentId!==s.type+'-'+s.variant)add(sp,'visual_match','Phải dùng component có điểm khớp cao nhất');}else{const type=registry.some(r=>r.type===cls.type)?cls.type:fallback[cls.type]||'about';if(s.type!==type)add(sp,'component_type','Component không khớp phân loại hoặc fallback');}}
 for(const ref of sectionImages(s))if(!mp.allowedImages.includes(ref.image.src))add(sp+'.section.props.'+ref.path+'.src','asset','Ảnh không thuộc danh mục trang');
 if(m.inputType==='url'&&s.type==='hero'){const hasImage=e.manifest.assets.some(a=>original.assetIds.includes(a.id)&&a.width>=rules.hero.minImageWidth);if(s.variant==='slider'){const eligible=new Set(e.manifest.assets.filter(a=>original.assetIds.includes(a.id)&&a.width>=rules.hero.minImageWidth).map(a=>'images/'+a.id+'.webp'));const refs=sectionImages(s);if(refs.length<rules.hero.sliderMinImages||new Set(refs.map(r=>r.image.src)).size!==refs.length||refs.some(r=>!eligible.has(r.image.src)))add(sp,'hero_rule','Slider cần ít nhất hai ảnh thật khác nhau đủ chiều rộng');}else if(s.variant!==(hasImage?rules.hero.withImage:rules.hero.withoutImage))add(sp,'hero_rule','Sai quy tắc biến thể hero');}
 if(m.inputType==='url'&&s.type==='services'&&s.variant!==(s.props.items.length<=rules.services.listAtOrBelow?'list':'grid-3'))add(sp,'services_rule','Sai biến thể services theo số lượng');
 for(const link of [...('links' in props?props.links:[]),...('cta' in props?[props.cta]:[])])if(!m.pages.some(x=>x.route===link.href)&&!(link.href.startsWith('#')&&sectionIds.includes(link.href.slice(1))))add(sp+'.section.props','link','Chỉ cho phép route trong manifest hoặc anchor section cùng trang');
 }
 if(!sameSet(seen,mp.sourceIds))add(pp+'.plan.sections','source_coverage','Mỗi sourceId phải được đại diện đúng một lần');
 if(m.inputType==='image'&&!isDeepStrictEqual(seen,mp.sourceIds))add(pp+'.plan.sections','source_order','Phải giữ thứ tự các khối ảnh');
 }}
 if(issues.length)return {ok:false,issues};
 const specPages:SiteSpec['pages']=[];for(const p of m.pages){const a=d.analysis.find(x=>x.sourceId===p.sourceId)!.result,original=e.manifest.pages.find(x=>x.id===p.sourceId)!;specPages.push({sourceId:p.sourceId,route:p.route,title:original.title,content:original.text?await readFile(await safeFile(ctx.ingestion,original.text),'utf8'):'',summary:a.summary,sections:p.sourceIds.map(id=>a.sections.find(s=>s.sourceId===id)!),measurements:e.sections.filter(s=>s.pageId===p.sourceId&&s.viewport===p.analysisViewport)});}
 const siteSpec=siteSpecSchema.parse({schemaVersion:'1.0',industry:m.customer.industry,tone:d.analysis.find(x=>x.sourceId===m.pages[0].sourceId)!.result.tone,brand:e.brand,sitemap:e.sitemap,inputType:m.inputType,pages:specPages});
 const candidate:Candidate={siteSpec,variants:[],mapping:[],flags:[],matches};
 for(const v of m.variants){const input=d.variants.find(x=>x.variant===v.variant)!,output:Page[]=[];let next=1;for(const p of specPages){const plan=input.pages.find(x=>x.sourceId===p.sourceId)!.plan;const idMap=new Map(plan.sections.map(x=>[x.section.id,'S'+next++]));const original=e.manifest.pages.find(x=>x.id===p.sourceId)!;const realAssets=new Set(original.assetIds.map(id=>'images/'+id+'.webp'));
 const sections=plan.sections.map(item=>{const s=structuredClone(item.section);s.id=idMap.get(s.id)!;const props=s.props;for(const link of [...('links' in props?props.links:[]),...('cta' in props?[props.cta]:[])])if(link.href.startsWith('#'))link.href='#'+idMap.get(link.href.slice(1))!;
 const mapping={variant:v.variant,route:p.route,sectionId:s.id,sourceIds:item.sourceIds};candidate.mapping.push(mapping);
 const values=Object.entries(props).filter(([k])=>!['image','logo','links','cta','imageFit'].includes(k)).flatMap(([,value])=>typeof value==='string'?[value]:Array.isArray(value)?value.flatMap(x=>Object.values(x).filter(y=>typeof y==='string') as string[]):[]);
 if(s.needsClientConfirm||m.inputType==='image'||!item.sourceIds.length||values.some(x=>!norm(p.content).includes(norm(x)))||sectionImages(s).some(r=>!realAssets.has(r.image.src))){s.needsClientConfirm=true;candidate.flags.push({...mapping,kind:'needsClientConfirm'});}
 for(const id of item.sourceIds){const cls=p.sections.find(x=>x.sourceId===id)!;if(m.inputType==='image'?matches.find(x=>x.sourceId===id)!.missing:!registry.some(r=>r.type===cls.type))candidate.flags.push({...mapping,sourceIds:[id],kind:'missingComponent'});}return s;});
 const page=pageSchema.safeParse({schemaVersion:'1.0',client:m.customer.client,variant:v.variant,preset:v.preset,route:p.route,title:plan.title,sections});if(!page.success){add('variants.'+v.variant+'.'+p.sourceId,'page_schema','Trang chuẩn hóa không hợp lệ');return {ok:false,issues};}output.push(page.data);
 }candidate.variants.push({variant:v.variant,preset:v.preset,pages:output});}
 return {ok:true,candidate,design:d};
}
