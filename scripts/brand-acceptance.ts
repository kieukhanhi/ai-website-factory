import {mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {root} from '../packages/shared/load';
import {ingest} from '../packages/ingestion';
import {crawlerConfigSchema,type Section as SourceSection} from '../schemas/ingestion.schema';
import cfgRaw from '../config/crawler.json';
import {sectionsSchema} from '../schemas/sections.schema';
import {listAssets,mutateAssets,assetImage} from '../packages/brand-assets/library';
import {createExport,readBundle} from '../packages/chatgpt-bridge/exporter';
import {verifyExport,validateDesign} from '../packages/chatgpt-bridge/validator';
import {importDesign} from '../packages/chatgpt-bridge/importer';
import {buildImported,previewFolder,runAstro} from '../packages/chatgpt-bridge/builder';
import {startQc,qcBundle,requireManualPublish} from '../packages/chatgpt-bridge/manual-qc';
import {compareImages} from '../packages/quality-control/metrics';
import {registry} from '../design-system/registry';
import {sectionSchema,type Section} from '../schemas/page.schema';
import {designResponseSchema,type Customer,type ExportManifest} from '../schemas/chatgpt-export.schema';
import {sectionImages} from '../schemas/section-images';
const targets={w3c:{url:'https://www.w3.org/',name:'W3C',industry:'technology'},nps:{url:'https://www.nps.gov/',name:'National Park Service',industry:'other'},nasa:{url:'https://www.nasa.gov/',name:'NASA',industry:'other'},image:{url:'',name:'Harbor Studio (synthetic reference)',industry:'corporate'}} as const;
const target=process.argv[2] as keyof typeof targets;if(!Object.hasOwn(targets,target))throw Error('Use w3c, nps, nasa or image');
const t=targets[target],client='acceptance-'+target,base=join(root,'clients',client),out=join(root,'test-results','brand-acceptance',target);
if(process.env.OPENAI_API_KEY||process.env.FACTORY_GITHUB_TOKEN||process.env.GH_TOKEN||process.env.GITHUB_TOKEN)throw Error('Acceptance runner must not receive API or deploy credentials');
const report:Record<string,unknown>={target,source:t.url||'Self-authored reference image (not customer data)',scope:'one homepage; 1440/768/390; no model API; deterministic baseline recipe; no manual visual review; no publication',status:'started',startedAt:new Date().toISOString()};
await mkdir(out,{recursive:true});await mkdir(base,{recursive:true});
const save=async()=>writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
const clean=(s:unknown,n:number,fallback='Source text unavailable — confirm content')=>String(s??'').replace(/[<>]/g,'').replace(/\s+/g,' ').trim().slice(0,n)||fallback;
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const pic=(src:string,alt:string)=>({src,alt:clean(alt,180,'Source image')});
const make=(id:string,component:string,props:object,flag=true)=>{const r=registry.find(x=>x.id===component);if(!r)throw Error('Component not found');return sectionSchema.parse({id,type:r.type,variant:r.variant,props:{...structuredClone(r.defaults),...props},needsClientConfirm:flag});};
type Item={sourceIds:string[],section:Section};
async function mutate(operation:unknown){const v=await listAssets(root,client);return mutateAssets(root,{client,revision:v.revision,operation});}
async function upload(name:string,category:string,bytes:Buffer){const v=await mutate({type:'upload',name,category,base64:bytes.toString('base64')});const a=v.items.find(x=>x.name===name);if(!a)throw Error('Upload not recorded');return a.id;}
const sourceImage=async(s:string)=>sharp(Buffer.from(s)).png().toBuffer();
async function reference(){
 // Independently authored test image, not a screenshot of the factory renderer.
 const logo=await sourceImage('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="64"><rect x="4" y="4" width="56" height="56" rx="12" fill="#16766b"/><path d="M16 44 32 15 48 44Z" fill="white"/><text x="72" y="41" font-family="Arial" font-size="28" fill="#123a44">Harbor</text></svg>');
 const banner=await sourceImage('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420"><rect width="800" height="420" fill="#cce8e2"/><circle cx="650" cy="90" r="55" fill="#ffd998"/><path d="M0 360 190 130 370 320 540 140 800 390V420H0Z" fill="#16766b"/><path d="M0 380 210 260 410 395 650 240 800 340V420H0Z" fill="#245365"/></svg>');
 const photo=await sourceImage('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="320"><rect width="560" height="320" fill="#e6f1ed"/><rect x="70" y="45" width="420" height="240" rx="22" fill="#245365"/><rect x="105" y="80" width="350" height="170" rx="10" fill="#cce8e2"/><circle cx="280" cy="165" r="60" fill="#16766b"/></svg>');
 const page=await sourceImage('<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="1040"><rect width="1440" height="1040" fill="#ffffff"/><rect y="100" width="1440" height="480" fill="#e8f5f0"/><rect y="580" width="1440" height="350" fill="#ffffff"/><rect y="930" width="1440" height="110" fill="#123a44"/><g font-family="Arial" fill="#123a44"><text x="1010" y="58" font-size="22">Home     Studio     Contact</text><text x="72" y="230" font-size="22">HARBOR STUDIO</text><text x="72" y="300" font-size="49" font-weight="bold">Design for everyday life</text><text x="72" y="353" font-size="24">A thoughtful space for your ideas.</text><rect x="72" y="390" width="190" height="54" rx="10" fill="#16766b"/><text x="93" y="424" fill="white" font-size="20">Explore studio</text><text x="720" y="680" font-size="38" font-weight="bold">Our studio</text><text x="720" y="733" font-size="23">Simple forms, considered details.</text><text x="720" y="770" font-size="23">A sample layout for acceptance testing.</text><text x="72" y="995" fill="white" font-size="22">Harbor Studio — test reference only</text></g></svg>');
 const image=await sharp(page).composite([{input:logo,left:72,top:18},{input:await sharp(banner).resize(650,341).toBuffer(),left:718,top:169},{input:photo,left:72,top:595}]).png().toBuffer();
 const path=join(base,'reference.png');await writeFile(path,image);await copyFile(path,join(out,'reference.png'));return {path,logo,banner,photo};
}
let phase='ingestion';
try{
 const ref=target==='image'?await reference():undefined;
 const cfg=crawlerConfigSchema.parse({...cfgRaw,maxPages:1,maxScrollSteps:20,timeoutMs:30000});
 let ing:Awaited<ReturnType<typeof ingest>>;try{ing=await ingest({root,client,input:ref?.path||t.url,config:cfg,refresh:true});}catch(e){if(target==='image'||!String(e).includes('Full-page screenshot exceeds configured image limits'))throw e;report.initialIngestionFailure=String(e);report.retryConfig={maxHeight:30000,maxImagePixels:80000000};await save();ing=await ingest({root,client,input:t.url,config:crawlerConfigSchema.parse({...cfg,maxHeight:30000,maxImagePixels:80000000}),refresh:true});}const m=ing.manifest;
 const sections=sectionsSchema.parse(JSON.parse(await readFile(join(ing.directory,'sections.json'),'utf8')));
 const v0=await listAssets(root,client);
 const observations=m.pages.flatMap(p=>p.assetObservations??[]);
 const breakdown=Object.fromEntries(['logo','banner','image','icon'].map(role=>[role,{captured:observations.filter(o=>o.role===role&&o.status==='captured').length,skipped:observations.filter(o=>o.role===role&&o.status==='skipped').length}]));
 const skipped=observations.filter(o=>o.status==='skipped'&&(o.role==='logo'||o.role==='banner')).map(o=>({role:o.role,reason:o.reason??'unknown'}));
 report.ingestion={status:m.status,pages:m.pages.length,assets:m.assets.length,sections:sections.length,sourceSections:sections.filter(s=>s.viewport===(target==='image'?1440:1440)).length,viewports:m.pages[0].screenshots.map(s=>s.viewport),suggestedLogoId:v0.suggestedLogoId,observations:breakdown,skippedBrand:skipped.slice(0,20),warnings:[...m.warnings,...v0.warnings].slice(0,20),runtime:m.pages[0].runtime};
 for(const shot of m.pages[0].screenshots){await sharp(join(ing.directory,shot.file)).resize({width:Math.min(shot.width,1440),height:5000,fit:'inside',withoutEnlargement:true}).png().toFile(join(out,'source-'+shot.viewport+'.png'));}
 await save();phase='asset-selection';
 let logoId=v0.suggestedLogoId,banners:string[]=[];
 if(ref){logoId=await upload('reference-logo.png','logo',ref.logo);banners=[await upload('reference-banner.png','banner',ref.banner)];await upload('reference-studio.png','company',ref.photo);}
 else {
 // This is a test-only selection of crawler candidates, not proof of human/customer approval.
 banners=v0.suggestedBannerIds.slice(0,2);
 }
 if(logoId)await mutate({type:'logo',id:logoId});if(banners.length)await mutate({type:'banners',ids:banners});
 const lib=await listAssets(root,client);report.selection={method:ref?'known synthetic source assets':'test-only crawler suggestion and up to two context-ranked homepage hero/slider candidates; human verification outstanding',logoId:lib.logoId,bannerIds:lib.bannerIds,logo:lib.items.find(a=>a.id===lib.logoId),banners:lib.items.filter(a=>lib.bannerIds.includes(a.id)),uploads:lib.items.filter(a=>a.origin==='upload').length};
 for(const id of [lib.logoId,...lib.bannerIds].filter((x):x is string=>!!x)){await sharp(await assetImage(root,client,id,false)).resize({width:480,height:300,fit:'inside',withoutEnlargement:true}).png().toFile(join(out,id+'.png'));}
 phase='export';const customer:Customer={client,name:t.name,industry:t.industry,inputHash:m.input.hash},exp=await createExport(root,customer),bundle=await readBundle(root,client,exp.exportId),ctx=await verifyExport(root,client,exp.exportId,customer.inputHash);
 report.export={id:exp.exportId,files:exp.files,bytes:exp.bytes,thumbnails:bundle.manifest.files.filter(x=>x.path.startsWith('asset-thumbnails/')).length,verified:true};await copyFile(join(bundle.folder,'bundle.zip'),join(out,'chatgpt-export.zip'));await save();
 phase='recipe';
 const em=bundle.manifest,p=em.pages[0],measurements=sections.filter(s=>s.pageId===p.sourceId&&s.viewport===p.analysisViewport),byId=new Map(measurements.map(s=>[s.id,s]));
 const title=clean(m.pages[0].title,100,t.name),brandName=clean(t.name,60);
 const available=ctx.brand.forPage(p.sourceId).assets,real=available.filter(a=>a.category!=='logo'&&a.category!=='icon'&&!banners.includes(a.id)).sort((a,b)=>b.width*b.height-a.width*a.height);
 const candidate=(i:number,ids:string[]=[])=>{const matched=real.filter(a=>a.sourceIds.some(id=>ids.includes(id)));const unknown=real.filter(a=>!a.sourceIds.length);const pool=matched.length?matched:unknown.length?unknown:real;const a=pool[i%Math.max(1,pool.length)]??available.find(a=>a.category!=='logo'&&a.category!=='icon');return pic(a?.src??'images/office.svg',a?.alt||'Image for source section — confirm context');};
 const heroCandidate=available.find(a=>a.width>=400&&a.category!=='logo'&&a.category!=='icon'&&a.placement!=='metadata'&&a.placement!=='article');
 const logo=logoId?pic('images/'+logoId+'.webp',brandName+' logo'):undefined;
 const link={label:'Home',href:'/'};
 const texts=(ids:string[],max:number)=>clean(ids.map(id=>byId.get(id)?.text||'').join(' '),max);
 const heading=(ids:string[],fallback:string)=>clean(ids.map(id=>byId.get(id)?.text||'').find(x=>x.trim())?.split(/\n/)[0],100,fallback);
 let matches:{sourceId:string,result:{scores:{componentId:string,score:number}[]}}[]=[];
 if(ref){for(const s of measurements){const scores=[];for(const c of registry){const cmp=await compareImages(join(ing.directory,s.crop!),join(root,'design-system/thumbnails',c.id+'.png'));scores.push({componentId:c.id,score:Math.round(50*(1-cmp.pixelMismatch)+50*cmp.ssim)});}matches.push({sourceId:s.id,result:{scores}});}}
 const best=(id:string)=>[...(matches.find(x=>x.sourceId===id)?.result.scores??[])].sort((a,b)=>b.score-a.score||a.componentId.localeCompare(b.componentId))[0]?.componentId;
 const plan=(variant:string)=>{
 const items:Item[]=[];let next=1;
 const add=(component:string,ids:string[],props:object)=>{items.push({sourceIds:ids,section:make('S'+next++,component,props)});};
 const header=(ids:string[])=>add('header-standard',ids,{brand:brandName,logo,links:[link],cta:{label:'Explore',href:'/'}});
 const footer=(ids:string[])=>add('footer-compact',ids,{brand:brandName,logo,links:[link],copyright:clean(texts(ids,130),130,brandName)});
 const hero=(ids:string[],kind?:string,selected=true)=>{const props={eyebrow:brandName,title:ref?'Design for everyday life':heading(ids,title),description:ref?'A thoughtful space for your ideas.':texts(ids,280),cta:{label:'Explore',href:'/'}};
 if(selected&&banners.length>1)add('hero-slider',ids,{...props,slides:banners.map(id=>({image:pic('images/'+id+'.webp','Selected source banner')}))});
 else if(selected&&banners.length===1){const image=pic('images/'+banners[0]+'.webp','Selected source banner');add(variant==='b'?'hero-split-image':'hero-centered',ids,{...props,image,...(variant==='b'?{imageFit:'contain'}:{})});}
 else{const c=kind??('hero-'+ctx.brand.forPage(p.sourceId).heroExpected);if(c==='hero-slider')add(c,ids,{...props,slides:[{image:candidate(0)},{image:candidate(1)}]});else add(c,ids,{...props,...(c==='hero-split-image'?{image:heroCandidate?pic(heroCandidate.src,heroCandidate.alt||'Hero illustration'):candidate(0),imageFit:'contain'}:{})});}};
 const block=(c:string,ids:string[],i:number)=>{const text=ref?'Sample layout; content needs confirmation.':texts(ids,650),name=ref?'Our studio':heading(ids,'Source section '+(i+1)),image=candidate(i,ids);
 if(c==='header-standard')header(ids);else if(c==='footer-compact')footer(ids);else if(c.startsWith('hero-'))hero(ids,c,false);
 else if(c.startsWith('services-'))add(c,ids,{title:name,description:clean(text,240),items:[{title:clean(name,80),description:clean(text,260),image}]});
 else if(c==='products-grid')add(c,ids,{title:name,description:clean(text,240),items:[{title:clean(name,80),description:clean(text,260),image}]});
 else if(c==='contact-information')add(c,ids,{title:name,description:clean(text,240),email:'test@example.invalid',phone:'00000',address:'Test reference only — confirm address'});
 else add('about-image-left',ids,{eyebrow:brandName,title:name,description:text,image});};
 if(ref){header([]);hero([]);for(const [i,id] of p.sourceIds.entries())block(best(id)!,[id],i);footer([]);}
 else {
 const headerIds=p.sourceIds.filter(id=>byId.get(id)?.tag.toLowerCase()==='header'),footerIds=p.sourceIds.filter(id=>byId.get(id)?.tag.toLowerCase()==='footer'),body=p.sourceIds.filter(id=>!headerIds.includes(id)&&!footerIds.includes(id));
 const chunks=(a:string[],n:number)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,(i+1)*n));
 header(headerIds.slice(0,20));const main=body.shift();hero(main?[main]:[]);
 const remaining=[...headerIds.slice(20),...body,...footerIds.slice(20)];const size=Math.max(1,Math.ceil(remaining.length/32));
 for(const [i,ids] of chunks(remaining,size).entries())block('about-image-left',ids,i);footer(footerIds.slice(0,20));
 }
 return {title,sections:items};
 };
 const plans=em.variants.map(v=>({...v,pages:[{sourceId:p.sourceId,plan:plan(v.variant)}]}));
 const first=plans[0].pages[0].plan;const classification=p.sourceIds.map(id=>({sourceId:id,type:first.sections.find(x=>x.sourceIds.includes(id))?.section.type??'unknown',confidence:ref?0.4:0.5,summary:clean(byId.get(id)?.text,1200,'Source block; heuristic mapping only')}));
 const design=designResponseSchema.parse({schemaVersion:'1.0',exportId:exp.exportId,client,analysis:[{sourceId:p.sourceId,result:{industry:t.industry,tone:'unreviewed deterministic baseline',summary:'Test-only rule-based recipe; not a ChatGPT design or semantic assessment.',sections:classification}}],componentMatches:matches,variants:plans});
 await writeFile(join(out,'baseline-design.json'),JSON.stringify(design,null,2));const validation=await validateDesign(JSON.stringify(design),ctx);if(!validation.ok){report.validation=validation.issues;throw Error('Baseline recipe rejected');}
 report.recipe={method:'deterministic source-text / measured thumbnail baseline (not LLM)',variants:plans.length,sections:plans.map(v=>({variant:v.variant,count:v.pages[0].plan.sections.length})),flags:validation.candidate.flags.reduce((acc,x)=>({...acc,[x.kind]:(acc[x.kind]??0)+1}),{} as Record<string,number>),matchScores:matches.length?matches.map(x=>({sourceId:x.sourceId,best:best(x.sourceId),score:Math.max(...x.result.scores.map(s=>s.score))})):[]};
 phase='import';const ir=await importDesign(root,{client,exportId:exp.exportId,text:JSON.stringify(design)},customer.inputHash);report.import={status:ir.status,issues:ir.issues};if(ir.status!=='validated'||!ir.accepted)throw Error('Import did not validate');await save();
 phase='build';const b=await buildImported(root,{client,exportId:exp.exportId,revision:ir.accepted.revision},customer.inputHash,console.log,async(r,e,l)=>{if(e.OPENAI_API_KEY||e.FACTORY_GITHUB_TOKEN||e.GITHUB_TOKEN||e.GH_TOKEN)throw Error('Credential in renderer');await runAstro(r,e,l);});
 report.build={id:b.buildId,variants:b.variants};await save();phase='qc';
 const results:Record<string,unknown>[]=[];report.qc=results;
 for(const v of b.variants){try{const q=await startQc(root,client,v.variant);const folder=join(base,'manual-qc',q.qcId);
 for(const width of [1440,768,390])await copyFile(join(folder,'shots','home-'+width+'.png'),join(out,'demo-'+v.variant+'-'+width+'.png'));
 const refs=validation.candidate.variants.find(x=>x.variant===v.variant)!.pages.flatMap(p=>p.sections.flatMap(sectionImages));
 const dir=await previewFolder(root,client,b,v.variant);const unique=[...new Set(refs.map(x=>x.image.src))];let hashes=0;
 for(const src of unique){const asset=ctx.brand.selection.items.find(a=>a.src===src);if(asset&&sha(await readFile(join(dir,src)))===asset.sha256)hashes++;}
 let gate='unexpected-pass';try{await requireManualPublish(root,client,q.qcId,b.buildId,v.variant);}catch(e){gate=String(e);}
 results.push({variant:v.variant,preset:v.preset,status:q.status,localScore:q.local.score,dimensions:q.local.dimensions,critical:q.local.critical,brand:q.brandQc,uniqueAssets:unique.length,exactSourceAssets:hashes,publishGate:gate,review:'not performed'});
 await writeFile(join(out,'qc-'+v.variant+'.json'),JSON.stringify(q,null,2));try{await writeFile(join(out,'qc-'+v.variant+'.zip'),await qcBundle(root,q));}catch(e){results[results.length-1].qcBundleError=String(e);}
 await save();}catch(e){results.push({variant:v.variant,error:String(e)});await save();}}
 report.status=results.length===b.variants.length&&results.every(x=>!x.error&&x.publishGate!=='unexpected-pass')?'baseline-complete':'baseline-partial';
 }catch(e){report.status='failed';report.failedPhase=phase;report.error=String(e);}
 finally{report.finishedAt=new Date().toISOString();await save();console.log('BRAND_ACCEPTANCE_RESULT '+JSON.stringify(report));}
 if(report.status!=='baseline-complete')process.exitCode=1;
