// Test-only deterministic exchange fixture. Never use as a production AI generator.
import {readFile} from 'node:fs/promises';import {join} from 'node:path';import {z} from 'zod';import {registry} from '../../design-system/registry';import {designResponseSchema} from '../../schemas/chatgpt-export.schema';import {sectionSchema,type Section as RenderSection} from '../../schemas/page.schema';import {semanticType} from '../../schemas/site-spec.schema';import type {VerifiedExport} from '../../packages/chatgpt-bridge/validator';import type {Section} from '../../schemas/ingestion.schema';import {compareImages,ratioSimilarity} from '../../packages/quality-control/metrics';import sharp from 'sharp';import rules from '../../config/variant-rules.json';
type Kind=z.infer<typeof semanticType>;type Design=z.infer<typeof designResponseSchema>;
const clean=(v:string|null|undefined,n:number,fallback:string)=>{const t=(v||'').replace(/[<>]/g,' ').replace(/\s+/g,' ').trim();return (t.length>n?t.slice(0,n).replace(/\s+\S*$/,'')||t.slice(0,n):t)||fallback;};
const fallback=rules.fallback as Record<string,string>;
export async function baseline(root:string,ctx:VerifiedExport):Promise<Design>{
 const m=ctx.manifest,e=ctx.evidence,photo=m.inputType==='image';const analysis:Design['analysis']=[],componentMatches:Design['componentMatches']=[],plans=new Map<string,Design['variants'][number]['pages'][number]['plan']>();
 const thumbnails=photo?await Promise.all(registry.map(async r=>{const file=join(root,'design-system/thumbnails',r.id+'.png'),meta=await sharp(file).metadata();return {r,file,ratio:meta.height!/meta.width!};})):[]; 
 for(const page of m.pages){
 const p=e.manifest.pages.find(p=>p.id===page.sourceId)!,sections=page.sourceIds.map(id=>e.sections.find(s=>s.id===id)!);let heroSeen=false;
 const sourceTitle=photo?'Northstar Studio':clean(p.title,100,m.customer.name),brand=clean(m.customer.name,60,'Demo');
 const classes:{sourceId:string,type:Kind,confidence:number,summary:string}[]=[],groups:{kind:Kind,ids:string[],source:Section[],component?:string}[]=[];
 for(const [index,s] of sections.entries()){
 let kind:Kind='about';let chosen:string|undefined;
 if(photo){const scores=await Promise.all(thumbnails.map(async t=>{const x=await compareImages(join(ctx.ingestion,s.crop!),t.file);return {componentId:t.r.id,score:Math.round(.35*100*(1-x.pixelMismatch)+.35*100*x.ssim+.30*ratioSimilarity(s.bbox.height/s.bbox.width,t.ratio))};}));const top=[...scores].sort((a,b)=>b.score-a.score||a.componentId.localeCompare(b.componentId))[0];componentMatches.push({sourceId:s.id,result:{scores}});chosen=top.componentId;kind=registry.find(r=>r.id===chosen)!.type;
 }else{const tag=s.tag.toLowerCase(),t=(s.text||'').slice(0,500);if(/header|nav/.test(tag)&&index<3)kind='header';else if(/footer/.test(tag))kind='footer';else if(!heroSeen){kind='hero';heroSeen=true;}else if(/\b(news|latest|press release|blog|events)\b/i.test(t))kind='news';else if(/\b(faq|frequently asked|questions and answers)\b/i.test(t))kind='faq';else if(/\b(products|services|programs|resources|activities|explore)\b/i.test(t))kind='services';else if(!s.text?.trim())kind='unknown';else kind='about';}
 classes.push({sourceId:s.id,type:kind,confidence:photo?0.25:0.5,summary:clean(s.text,300,photo?'Synthetic screenshot band; no OCR':'No extracted text')});
 const previous=groups.at(-1);if(!photo&&previous?.kind===kind&&kind!=='hero'&&previous.ids.length<20){previous.ids.push(s.id);previous.source.push(s);}else groups.push({kind,ids:[s.id],source:[s],component:chosen});
 }
 const navigation=m.pages.slice(0,6).map(x=>({label:x.route==='/'?'Home':clean(e.manifest.pages.find(p=>p.id===x.sourceId)?.title,60,'Page'),href:x.route}));
 const items=groups.map((g,i)=>{
 const id='S'+(i+1),next='S'+Math.min(i+2,groups.length),type=registry.some(r=>r.type===g.kind)?g.kind:fallback[g.kind]||'about';const text=g.source.map(s=>s.text||'').join('\n');
 const first=clean(text.split('\n').find(x=>x.trim()),90,sourceTitle),body=clean(text,650,photo?'Independent synthetic reference. Content must be confirmed.':'No extractable text; confirm content.');
 const assets=e.manifest.assets.filter(a=>p.assetIds.includes(a.id)).sort((a,b)=>b.width*b.height-a.width*a.height);
 const a=assets.length?assets[(i+assets.length)%assets.length]:undefined;
 const large=assets.find(a=>a.width>=rules.hero.minImageWidth);
 const img=(asset=a)=>({src:asset?'images/'+asset.id+'.webp':'images/office.svg',alt:clean(first,180,'Reference illustration')});
 const cta={label:'Explore',href:'#'+next};let props:unknown,variant:string;
 const selected=photo?registry.find(r=>r.id===g.component):undefined;
 if(type==='header'){variant='standard';props={brand,links:navigation,cta};}
 else if(type==='footer'){variant='compact';props={brand,copyright:clean(text,130,'Demo reference — confirm content'),links:navigation};}
 else if(type==='hero'){variant=selected?.variant||(large?'split-image':'centered');props={eyebrow:brand,title:clean(photo?'Northstar Studio':first,100,sourceTitle),description:clean(body,280,'Reference'),cta,...(variant==='split-image'?{image:img(large)}:{})};}
 else if(type==='services'){const lines=text.split(/\n+/).map(t=>clean(t,260,'')).filter(Boolean);const entries=(lines.length?lines.slice(0,6):['Design','Research','Build']).map(t=>({title:clean(t,80,'Overview'),description:clean(t,260,'Confirm content')}));variant=selected?.variant||(entries.length<=rules.services.listAtOrBelow?'list':'grid-3');props={title:clean(first,100,sourceTitle),description:clean(body,240,'Reference'),items:entries};}
 else if(type==='contact'){variant='information';const r=registry.find(r=>r.id==='contact-information')!;props={...r.defaults,title:'Contact — synthetic fixture only'};}
 else{variant='image-left';props={eyebrow:brand,title:clean(first,100,sourceTitle),description:body,image:img()};}
 return {sourceIds:g.ids,section:sectionSchema.parse({id,type,variant,props,needsClientConfirm:true})};});
 analysis.push({sourceId:page.sourceId,result:{industry:m.customer.industry,tone:'Test-only deterministic baseline',summary:'Public-source extraction or synthetic screenshot; not a ChatGPT vision analysis.',sections:classes}});
 plans.set(page.sourceId,{title:clean(sourceTitle,120,'Demo'),sections:items});
 }
 return designResponseSchema.parse({schemaVersion:'1.0',client:m.customer.client,exportId:m.exportId,analysis,componentMatches,variants:m.variants.map(v=>({...v,pages:m.pages.map(p=>({sourceId:p.sourceId,plan:plans.get(p.sourceId)!}))}))});
}
