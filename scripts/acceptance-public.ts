import {mkdir,readFile,writeFile,copyFile,rm,stat,readdir} from 'node:fs/promises';import {join} from 'node:path';import {createHash} from 'node:crypto';import {z} from 'zod';import sharp from 'sharp';
import {root} from '../packages/shared/load';import {ingest} from '../packages/ingestion';import {crawlerConfigSchema,type Section as SourceSection} from '../schemas/ingestion.schema';import crawler from '../config/crawler.json';import {createExport,readBundle} from '../packages/chatgpt-bridge/exporter';import {verifyExport,validateDesign,type VerifiedExport} from '../packages/chatgpt-bridge/validator';import {importDesign} from '../packages/chatgpt-bridge/importer';import {buildImported,previewFolder} from '../packages/chatgpt-bridge/builder';import {startQc,requireManualPublish,qcBundle} from '../packages/chatgpt-bridge/manual-qc';import {designResponseSchema,type Customer} from '../schemas/chatgpt-export.schema';import {sectionSchema,type Section} from '../schemas/page.schema';import {semanticType} from '../schemas/site-spec.schema';import {registry} from '../design-system/registry';import {compareImages} from '../packages/quality-control/metrics';import rules from '../config/variant-rules.json';import rubric from '../config/rubric.json';
const targets={w3c:{url:'https://www.w3.org/',name:'W3C',industry:'technology'},nps:{url:'https://www.nps.gov/',name:'National Park Service',industry:'other'},nasa:{url:'https://www.nasa.gov/',name:'NASA',industry:'other'}} as const;
type Key=keyof typeof targets;type Semantic=z.infer<typeof semanticType>;type Design=z.infer<typeof designResponseSchema>;
const key=process.argv[2] as Key;if(!(key in targets))throw Error('Usage: tsx scripts/acceptance-public.ts w3c|nps|nasa');
if(process.env.OPENAI_API_KEY||process.env.FACTORY_GITHUB_TOKEN||process.env.GH_TOKEN)throw Error('Acceptance harness requires no API or deployment credentials');
const out=join(root,'test-results','acceptance-'+key);await mkdir(out,{recursive:true});const cfg=crawlerConfigSchema.parse({...crawler,maxPages:1,timeoutMs:30000,maxScrollSteps:12});const encode=(v:unknown)=>JSON.stringify(v,null,2)+'\n';const clean=(s:string|null|undefined,max:number,fallback:string)=>{const t=(s||'').replace(/[<>]/g,'').replace(/\s+/g,' ').trim();return (t||fallback).slice(0,max).trim();};
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const types=new Set(registry.map(r=>r.type as string));const fallback=rules.fallback as Record<string,string>;
function classify(s:SourceSection,index:number,firstBody:number):Semantic{
 const tag=s.tag.toLowerCase(),t=(s.text||'').slice(0,150).toLowerCase();
 if(tag==='header'||tag==='nav')return 'header';if(tag==='footer')return 'footer';
 if(index===firstBody)return 'hero';
 if(/\b(news|latest|updates|stories|events|press release)\b/.test(t))return 'news';
 if(/\b(products|shop|store)\b/.test(t))return 'products';
 if(/\b(services|resources|explore|visit|discover|programs|topics)\b/.test(t))return 'services';
 if(/\b(faq|frequently asked)\b/.test(t))return 'faq';
 if(/\b(team|staff|leadership)\b/.test(t))return 'team';
 if(/\b(contact|email us)\b/.test(t))return 'unknown';
 return 'about';
}
function makeSection(componentId:string,id:string,title:string,text:string,brand:string,image:string,anchor:string,needs=true):Section{
 const link={label:'Explore',href:anchor};const imageProp={src:image,alt:'Illustration — verify source relevance'};
 const t=clean(title,100,'Content to confirm'),body=clean(text,650,'Content to confirm'),eyebrow=clean(brand,70,'Reference');
 let props:unknown;
 switch(componentId){
 case 'header-standard':props={brand:clean(brand,60,'Reference'),links:[{label:'Home',href:'/'},link],cta:link};break;
 case 'footer-compact':props={brand:clean(brand,60,'Reference'),copyright:clean(text,130,'Content to confirm'),links:[{label:'Home',href:'/'}]};break;
 case 'hero-centered':props={eyebrow,title:t,description:clean(body,280,'Content to confirm'),cta:link};break;
 case 'hero-split-image':props={eyebrow,title:t,description:clean(body,280,'Content to confirm'),cta:link,image:imageProp};break;
 case 'about-image-left':props={eyebrow,title:t,description:body,image:imageProp};break;
 case 'services-list':case 'services-grid-3':{const chunks=body.match(/.{1,240}(?:\s|$)|.{1,240}/g)||[body];const count=componentId==='services-grid-3'?3:Math.min(2,chunks.length);const items=Array.from({length:count},(_,i)=>({title:clean(chunks[i]||t,80,'Content to confirm'),description:clean(chunks[i]||'Content to confirm',260,'Content to confirm')}));props={title:t,description:clean(body,240,'Content to confirm'),items};break;}
 case 'contact-information':props={title:t,description:clean(body,240,'Content to confirm'),email:'confirm@example.invalid',phone:'00000',address:'Address to confirm'};break;
 default:throw Error('Unknown component '+componentId);
 }
 const r=registry.find(r=>r.id===componentId)!;return sectionSchema.parse({id,type:r.type,variant:r.variant,props,needsClientConfirm:needs});
}
async function baseline(ctx:VerifiedExport):Promise<Design>{
 const m=ctx.manifest,e=ctx.evidence,isImage=m.inputType==='image',analysis:Design['analysis']=[],plans=new Map<string,Design['variants'][number]['pages'][number]['plan']>(),componentMatches:Design['componentMatches']=[];
 for(const p of m.pages){const src=e.sections.filter(s=>s.pageId===p.sourceId&&s.viewport===p.analysisViewport);const first=src.findIndex(s=>!['header','nav','footer'].includes(s.tag.toLowerCase()));const original=e.manifest.pages.find(x=>x.id===p.sourceId)!;const large=e.manifest.assets.filter(a=>original.assetIds.includes(a.id)&&a.width>=400).sort((a,b)=>b.width*b.height-a.width*a.height);const image=large[0]?'images/'+large[0].id+'.webp':p.allowedImages.find(x=>x.endsWith('.webp'))||'images/office.svg';
 const classes:{sourceId:string,type:Semantic,confidence:number,summary:string}[]=[],items:Design['variants'][number]['pages'][number]['plan']['sections']=[];
 for(let i=0;i<src.length;i++){const s=src[i];let type:Semantic,componentId:string;
 if(isImage){
 const scores=[];for(const r of registry){const cmp=await compareImages(join(ctx.ingestion,s.crop!),join(root,'design-system/thumbnails',r.id+'.png'));scores.push({componentId:r.id,score:Math.round(50*(1-cmp.pixelMismatch)+50*cmp.ssim)});}
 const top=[...scores].sort((a,b)=>b.score-a.score||a.componentId.localeCompare(b.componentId))[0];componentMatches.push({sourceId:s.id,result:{scores}});componentId=top.componentId;type='unknown';
 }else{type=classify(s,i,first);const actual=types.has(type)?type:fallback[type]||'about';componentId=actual==='hero'?(large.length?'hero-split-image':'hero-centered'):actual==='services'?'services-list':actual==='header'?'header-standard':actual==='footer'?'footer-compact':'about-image-left';}
 classes.push({sourceId:s.id,type,confidence:0.5,summary:isImage?'Pixel-only baseline; text and semantics not verified.':clean(s.text,1000,'No extracted text')});
 const previous=items.at(-1);
 // URL: group adjacent same-type source blocks, respecting the exchange cap and avoiding
 // redundant section repetitions. Image source order remains 1:1.
 if(!isImage&&previous&&previous.section.type===registry.find(r=>r.id===componentId)!.type&&previous.sourceIds.length<20&&componentId!=='hero-centered'&&componentId!=='hero-split-image'){
 previous.sourceIds.push(s.id);const all=src.filter(x=>previous.sourceIds.includes(x.id)).map(x=>x.text||'').join(' ');const old=previous.section;previous.section=makeSection(componentId,old.id,clean(all,100,original.title),all,m.customer.name,image,'#'+old.id);continue;
 }
 const id='S'+(items.length+1),text=isImage?'Text to confirm from reference image':clean(s.text,650,'Content to confirm'),title=isImage?'Reference section '+(i+1):clean(s.text,100,original.title||m.customer.name);
 items.push({sourceIds:[s.id],section:makeSection(componentId,id,title,text,m.customer.name,image,'#'+id)});
 }
 analysis.push({sourceId:p.sourceId,result:{industry:m.customer.industry,tone:'Diagnostic baseline, not vision',summary:isImage?'Image-only diagnostic; no OCR or visual assessment.':clean(src.map(s=>s.text||'').join(' '),1500,original.title),sections:classes}});
 plans.set(p.sourceId,{title:clean(original.title,120,m.customer.name),sections:items});
 }
 return designResponseSchema.parse({schemaVersion:'1.0',client:m.customer.client,exportId:m.exportId,analysis,componentMatches,variants:m.variants.map(v=>({...v,pages:m.pages.map(p=>({sourceId:p.sourceId,plan:structuredClone(plans.get(p.sourceId)!)}))}))});
}
type Report={case:string,source:string,mode:'url'|'image',status:string,stage:string,elapsedMs?:number,errors:string[],[key:string]:unknown};
const reports:Report[]=[];
async function runCase(client:string,input:string,name:string,industry:Customer['industry'],mode:'url'|'image'){
 const t=Date.now(),report:Report={case:client,source:mode==='url'?input:'Real W3C captured screenshot',mode,status:'running',stage:'T1',errors:[]};reports.push(report);const dest=join(out,client);await mkdir(dest,{recursive:true});
 try{
 const r=await ingest({root,client,input,config:cfg,refresh:true});const m=r.manifest;const e=JSON.parse(await readFile(join(r.directory,'sections.json'),'utf8')) as SourceSection[];const brand=JSON.parse(await readFile(join(r.directory,'brand.json'),'utf8'));
 report.ingestion={status:m.status,pages:m.pages.length,screenshots:m.pages.flatMap(p=>p.screenshots.map(s=>({viewport:s.viewport,width:s.width,height:s.height}))),assets:m.assets.length,sections:e.length,analysisSections:e.filter(s=>s.viewport===(mode==='url'?1440:m.pages[0].screenshots[0].viewport)).length,warnings:m.warnings.length,warningSamples:m.warnings.slice(0,8),colors:brand.colors,fonts:brand.fonts,desktopRuntime:m.pages[0].runtime?.find(x=>x.viewport===1440)};
 for(const p of m.pages)for(const s of p.screenshots){const b=await readFile(join(r.directory,s.file));const info=await sharp(b).metadata();if(info.width!==s.width||info.height!==s.height)throw Error('Screenshot dimensions mismatch');await copyFile(join(r.directory,s.file),join(dest,'source-'+s.viewport+'.png'));}
 if(m.status!=='success')throw Error('T1 partial '+JSON.stringify(m.failedPages));
 report.stage='Export';const exp=await createExport(root,{client,name,industry,inputHash:m.input.hash});report.export={id:exp.exportId,files:exp.files,bytes:exp.bytes};const bundle=await readBundle(root,client,exp.exportId);await copyFile(join(bundle.folder,'bundle','manifest.json'),join(dest,'manifest.json'));const ctx=await verifyExport(root,client,exp.exportId,m.input.hash);
 report.stage='Import baseline';const d=await baseline(ctx),text=encode(d);await writeFile(join(dest,'factory-design-baseline.json'),text);const v=await validateDesign(text,ctx);if(!v.ok)throw Error('Baseline invalid '+JSON.stringify(v.issues));
 report.classifications=d.analysis.flatMap(a=>a.result.sections).reduce<Record<string,number>>((acc,s)=>(acc[s.type]=(acc[s.type]||0)+1,acc),{});
 report.flags={missingComponent:v.candidate.flags.filter(x=>x.kind==='missingComponent').length,needsClientConfirm:v.candidate.flags.filter(x=>x.kind==='needsClientConfirm').length,componentMatches:v.candidate.matches.map(x=>({score:x.score,componentId:x.componentId,missing:x.missing}))};
 const ir=await importDesign(root,{client,exportId:exp.exportId,text},m.input.hash);if(ir.status!=='validated'||!ir.accepted)throw Error('Import rejected '+JSON.stringify(ir.issues));report.import={status:ir.status,variants:ir.accepted.variants,pages:ir.accepted.pages,sections:ir.accepted.sections,revision:ir.accepted.revision};
 await writeFile(join(root,'clients',client,'reports','intake.json'),encode({client,name,industry,mode,source:report.source,action:'chatgpt',evidence:{inputHash:m.input.hash,pages:m.pages.length,screenshots:m.pages.flatMap(p=>p.screenshots).length,sections:e.length,assets:m.assets.length},exported:exp,importReport:ir,status:'success',stage:'Validated baseline',log:'',updatedAt:new Date().toISOString(),variants:[],publish:{}}));
 report.stage='Build';const b=await buildImported(root,{client,exportId:exp.exportId,revision:ir.accepted.revision},m.input.hash);report.build={id:b.buildId,variants:b.variants};report.stage='QC';const results:unknown[]=[];report.qc=results;
 for(const vr of b.variants){
 try{const q=await startQc(root,client,vr.variant);const p=join(root,'clients',client,'manual-qc',q.qcId);const captures=JSON.parse(await readFile(join(p,'captures.json'),'utf8'));const metrics=captures.captures.map((c:any)=>({route:c.route,viewport:c.viewport,overflow:c.overflow,brokenImages:c.brokenImages,brokenLinks:c.brokenLinks,missingAlt:c.missingAlt,errors:c.errors,noindex:c.noindex,headingCount:c.headingCount,contrastSamples:c.contrastSamples,contrastPass:c.contrastPass}));
 for(const c of captures.captures)await copyFile(join(p,'shots',c.screenshot),join(dest,vr.variant+'-'+c.screenshot));
 // Upper bound is mathematical, not a vision score: the maximum additional weight
 // from all subjective dimensions (URL 22.75, image 27.75). Cap at 100.
 const bonus=mode==='url'?(.35*rubric.layout+.35*rubric.components+.35*rubric.content):(.20*rubric.layout+.60*rubric.components+.65*rubric.content);
 let gated=false;try{await requireManualPublish(root,client,q.qcId,q.buildId,vr.variant);}catch{gated=true;}if(!gated)throw Error('Provisional QC must not pass publication gate');
 results.push({variant:vr.variant,preset:vr.preset,qcId:q.qcId,status:q.status,provisionalScore:q.local.score,optimisticMaximum:Math.min(100,Math.round((q.local.score+bonus)*100)/100),dimensions:q.local.dimensions,critical:q.local.critical,details:q.local.details,metrics,publicationBlocked:gated});
 }catch(error){const message=error instanceof Error?error.message:String(error);results.push({variant:vr.variant,status:'failed',error:message});report.errors.push('QC '+vr.variant+': '+message);}
 }
 report.status=report.errors.length?'partial':'measured';report.stage='Complete (provisional; manual visual review outstanding)';
 }catch(error){report.status='failed';report.errors.push(error instanceof Error?error.message:String(error));}
 finally{report.elapsedMs=Date.now()-t;await writeFile(join(dest,'report.json'),encode(report));console.log('ACCEPTANCE_RESULT '+JSON.stringify(report));}
 return report;
}
const target=targets[key];const first=await runCase('uat-'+key,target.url,target.name,target.industry,'url');
if(key==='w3c'){
 try{const src=join(out,'uat-w3c','source-1440.png'),b=await readFile(src);const meta=await sharp(b).metadata();const image=join(out,'reference-w3c.png');await sharp(b).extract({left:0,top:0,width:meta.width!,height:Math.min(meta.height!,2400)}).png().toFile(image);await runCase('uat-reference',image,'W3C reference screenshot','technology','image');}catch(e){reports.push({case:'uat-reference',source:'W3C screenshot',mode:'image',status:'blocked',stage:'Reference capture',errors:[String(e)]});}
}
await writeFile(join(out,'summary.json'),encode({method:'Real public inputs, diagnostic baseline JSON (no model/vision response), provisional scores only; no publishing',reports}));console.log('ACCEPTANCE_SUMMARY '+JSON.stringify(reports.map(({case:c,status,stage,errors,qc})=>({case:c,status,stage,errors,qc:Array.isArray(qc)?qc.map((q:any)=>({variant:q.variant,score:q.provisionalScore,max:q.optimisticMaximum,status:q.status,critical:q.critical,error:q.error})):[]}))));
if(reports.some(r=>r.status!=='measured'))process.exitCode=1;
