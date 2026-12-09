import {sectionImages} from '../../schemas/section-images';
import {readFile,mkdir,writeFile,cp,copyFile} from 'node:fs/promises';import {join} from 'node:path';import {z} from 'zod';
import {registry} from '../../design-system/registry';import {pageSchema,type Page} from '../../schemas/page.schema';import {presetSchema,type Preset} from '../../schemas/preset.schema';import {planSchema,matchSchema} from '../../schemas/composition.schema';import type {SiteSpec} from '../../schemas/site-spec.schema';import type {Manifest} from '../../schemas/ingestion.schema';import type {LLM} from '../llm';import type {LlmConfig} from '../llm/config';import {prompt} from '../llm/prompts';import {safeFile,visionImage} from '../analysis';
import rules from '../../config/variant-rules.json';import defaultRecipe from '../../config/industry-recipes/default.json';import medical from '../../config/industry-recipes/medical.json';import restaurant from '../../config/industry-recipes/restaurant.json';import technology from '../../config/industry-recipes/technology.json';
const recipes:Record<string,typeof defaultRecipe>={default:defaultRecipe,medical,restaurant,technology,corporate:defaultRecipe};
const fallback=rules.fallback as Record<string,string>;
export type Match={sourceId:string,componentId:string,score:number|null,missing:boolean};
const normalized=(s:string)=>s.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
export async function matchScreenshot(root:string,dir:string,spec:SiteSpec,llm:LLM,cfg:LlmConfig){
 const result:Match[]=[];
 const ids=registry.map(r=>r.id);const thumbnails=await Promise.all(registry.map(async r=>visionImage(await safeFile(join(root,'design-system/thumbnails'),r.id+'.png'),cfg)));
 for(const p of spec.pages)for(const s of p.sections){const crop=p.measurements.find(x=>x.id===s.sourceId)?.crop;if(!crop)throw Error('Missing source crop for '+s.sourceId);
 const check=matchSchema.superRefine((v,ctx)=>{if(v.scores.length!==ids.length||new Set(v.scores.map(x=>x.componentId)).size!==ids.length||v.scores.some(x=>!(ids as readonly string[]).includes(x.componentId)))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Each candidate ID must have exactly one score'});});
 const v=await llm.generateJson(await prompt(root,'match-component',{sourceId:s.sourceId,type:s.type,candidates:ids}),check,[await visionImage(await safeFile(dir,crop),cfg),...thumbnails]);
 const best=[...v.scores].sort((a,b)=>b.score-a.score||a.componentId.localeCompare(b.componentId))[0];result.push({sourceId:s.sourceId,componentId:best.componentId,score:best.score,missing:best.score<cfg.matchThreshold});
 }return result;
}
export async function compose(root:string,dir:string,stage:string,client:string,spec:SiteSpec,manifest:Manifest,llm:LLM,cfg:LlmConfig){
 const recipe=recipes[spec.industry.toLowerCase()]||defaultRecipe;
 const matches=spec.inputType==='image'?await matchScreenshot(root,dir,spec,llm,cfg):[];
 const variants=spec.inputType==='image'?['a'] as const:['a','b','c'] as const;
 const flags:{variant:string,route:string,sectionId:string,sourceIds:string[],kind:string}[]=[],summary:{variant:string,preset:Preset,pages:number,sourceSections:number,matchedSections:number,matchPercent:number|null}[]=[];
 for(const [vi,variant] of variants.entries()){
 const preset=presetSchema.parse(recipe.presets[vi]);const out=join(stage,variant);await mkdir(join(out,'pages'),{recursive:true});await cp(join(root,'apps/renderer/public'),join(out,'public'),{recursive:true});
 let next=1,matched=0,total=0;
 const allowedRoutes=spec.pages.map(p=>p.route);
 for(const p of spec.pages){
 const original=manifest.pages.find(x=>x.id===p.sourceId)!;const assets=manifest.assets.filter(a=>original.assetIds.includes(a.id));const candidates=assets.filter(a=>a.width>=rules.hero.minImageWidth);const assetMap=new Map(assets.map(a=>['images/'+a.id+'.webp',a]));
 const allowedImages=['images/office.svg','images/team.svg',...assetMap.keys()];const allowed=new Set(p.sections.map(s=>s.sourceId));total+=allowed.size;
 const forced=p.sections.map(s=>{const visual=matches.find(x=>x.sourceId===s.sourceId);if(visual)return {sourceId:s.sourceId,componentId:visual.componentId,missing:visual.missing};const type=registry.some(r=>r.type===s.type)?s.type:fallback[s.type]||'about';return {sourceId:s.sourceId,type,missing:type!==s.type};});
 const schema=planSchema.superRefine((plan,ctx)=>{
 const seen=new Set<string>();const sectionIds=new Set(plan.sections.map(x=>x.section.id));const add=(message:string)=>ctx.addIssue({code:z.ZodIssueCode.custom,message});
 if(sectionIds.size!==plan.sections.length)add('Duplicate section ID');
 for(const item of plan.sections){const s=item.section;if(spec.inputType==='image'&&item.sourceIds.length>1)add('One output section per screenshot source');for(const id of item.sourceIds){if(!allowed.has(id)||seen.has(id))add('Unknown or duplicate source ID '+id);seen.add(id);const rule=forced.find(f=>f.sourceId===id);if(rule&&('componentId' in rule?rule.componentId!==s.type+'-'+s.variant:rule.type!==s.type))add('Source match mismatch '+id);}
 for(const ref of sectionImages(s))if(!allowedImages.includes(ref.image.src))add('Unknown image path: '+ref.path);
 if(spec.inputType==='url'&&s.type==='hero'){const expected=candidates.length?rules.hero.withImage:rules.hero.withoutImage;if(s.variant==='slider'){const eligible=new Set(candidates.map(a=>'images/'+a.id+'.webp')),refs=sectionImages(s);if(refs.length<rules.hero.sliderMinImages||new Set(refs.map(r=>r.image.src)).size!==refs.length||refs.some(r=>!eligible.has(r.image.src)))add('Slider needs at least two distinct real wide images');}else if(s.variant!==expected)add('Hero variant rule: '+expected);}
 if(spec.inputType==='url'&&s.type==='services'){const expected=s.props.items.length<=rules.services.listAtOrBelow?'list':rules.services.otherwise;if(s.variant!==expected)add('Services variant rule: '+expected);}
 const props=s.props;for(const link of [...('links' in props?props.links:[]),...('cta' in props?[props.cta]:[])])if(!allowedRoutes.includes(link.href)&&!(link.href.startsWith('#')&&sectionIds.has(link.href.slice(1))))add('Link not in allowlist');
 }if(seen.size!==allowed.size)add('Every source section must be represented exactly once');
 if(spec.inputType==='image'){const order=plan.sections.flatMap(s=>s.sourceIds);const expected=p.sections.map(s=>s.sourceId);if(order.join('|')!==expected.join('|'))add('Screenshot source order must be preserved');}
 });
 const input={mode:spec.inputType,industry:spec.industry,tone:spec.tone,preset,recipe:recipe.sections,route:p.route,allowedRoutes,brand:spec.brand,title:p.title,content:p.content.slice(0,cfg.maxTextCharsPerPage),summary:p.summary,sections:p.sections,forced,registry:registry.map(r=>({id:r.id,type:r.type,variant:r.variant,defaults:r.defaults})),allowedImages,sourceAssets:assets.map(a=>({src:'images/'+a.id+'.webp',width:a.width,height:a.height,source:a.source})),variantRules:rules,heroExpected:candidates.length?rules.hero.withImage:rules.hero.withoutImage,placeholderContact:{email:'demo@example.com',phone:'0900 000 000',address:'Thông tin địa chỉ chờ khách hàng xác nhận'}};
 const plan=await llm.generateJson(await prompt(root,'compose-page',input),schema);
 const idMap=new Map<string,string>();for(const item of plan.sections){if(idMap.has(item.section.id))throw Error('Duplicate temporary section ID');idMap.set(item.section.id,'S'+next++);}
 const realText=normalized(p.content);
 const sections=plan.sections.map(item=>{const s=structuredClone(item.section),old=s.id;s.id=idMap.get(old)!;const props=s.props;
 const links=[...('links' in props?props.links:[]),...('cta' in props?[props.cta]:[])];for(const link of links){if(link.href.startsWith('#'))link.href='#'+idMap.get(link.href.slice(1))!;}
 const values=Object.entries(props).filter(([k])=>!['image','logo','links','cta','imageFit'].includes(k)).flatMap(([,v])=>typeof v==='string'?[v]:Array.isArray(v)?v.flatMap(x=>Object.values(x).filter(y=>typeof y==='string') as string[]):[]);
 const unverified=spec.inputType==='image'||!item.sourceIds.length||values.some(x=>!realText.includes(normalized(x)))||sectionImages(s).some(r=>!assetMap.has(r.image.src));
 if(s.needsClientConfirm||unverified){s.needsClientConfirm=true;flags.push({variant,route:p.route,sectionId:s.id,sourceIds:item.sourceIds,kind:'needsClientConfirm'});}
 for(const id of item.sourceIds){const miss=forced.find(x=>x.sourceId===id)?.missing;if(miss)flags.push({variant,route:p.route,sectionId:s.id,sourceIds:[id],kind:'missingComponent'});else matched++;}
 return s;});
 const page:Page=pageSchema.parse({schemaVersion:'1.0',client,variant,preset,route:p.route,title:plan.title,sections});
 for(const s of page.sections)for(const {image} of sectionImages(s)){const a=assetMap.get(image.src);if(a){await mkdir(join(out,'public/images'),{recursive:true});await copyFile(await safeFile(dir,a.file),join(out,'public',image.src));}}
 await writeFile(join(out,p.route==='/'?'page.json':'pages/'+p.sourceId+'.json'),JSON.stringify(page,null,2));
 }
 summary.push({variant,preset,pages:spec.pages.length,sourceSections:total,matchedSections:matched,matchPercent:total?Math.round(matched/total*10000)/100:null});
 }
 return {variants:summary,flags,matches,libraryTypes:[...new Set(registry.map(r=>r.type))],libraryVariants:registry.length};
}
