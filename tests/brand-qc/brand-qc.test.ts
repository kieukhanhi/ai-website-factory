import {it,expect} from 'vitest';
import {chromium} from 'playwright';
import {mkdir,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';import {existsSync} from 'node:fs';import sharp from 'sharp';
import {root} from '../../packages/shared/load';import {fixture} from '../ingestion/fixtures';import {ingest} from '../../packages/ingestion';import {crawlerConfigSchema} from '../../schemas/ingestion.schema';import cfgRaw from '../../config/crawler.json';
import {listAssets,mutateAssets,assetImage} from '../../packages/brand-assets/library';
import {createExport,readBundle} from '../../packages/chatgpt-bridge/exporter';import {verifyExport,validateDesign} from '../../packages/chatgpt-bridge/validator';import {importDesign} from '../../packages/chatgpt-bridge/importer';import {buildImported,previewFolder,getBuildReport,runAstro} from '../../packages/chatgpt-bridge/builder';import {designResponseSchema,type ExportManifest} from '../../schemas/chatgpt-export.schema';import {registry} from '../../design-system/registry';import {sectionSchema} from '../../schemas/page.schema';import {startAdmin,type Runner} from '../../packages/admin/server';
const cfg=crawlerConfigSchema.parse({...cfgRaw,maxPages:2,settleMs:400,maxScrollSteps:6,timeoutMs:12000});
const pic=(id:string)=>({src:'images/'+id+'.webp',alt:'Ảnh doanh nghiệp'});
const make=(id:string,component:string,props:object)=>{const r=registry.find(x=>x.id===component)!;return sectionSchema.parse({id,type:r.type,variant:r.variant,props:{...structuredClone(r.defaults),...props}});};
async function upload(root:string,client:string,name:string,category:string,color:{r:number,g:number,b:number},width:number,height:number){
 const raw=await sharp({create:{width,height,channels:4,background:{...color,alpha:.5}}}).png().toBuffer(),v=await listAssets(root,client),next=await mutateAssets(root,{client,revision:v.revision,operation:{type:'upload',name,category,base64:raw.toString('base64')}});return next.items.find(a=>a.name===name)!.id;
}
function design(m:ExportManifest,logo:string,banners:string[],product:string){
 const isImage=m.inputType==='image';return designResponseSchema.parse({schemaVersion:'1.0',client:m.customer.client,exportId:m.exportId,analysis:m.pages.map(p=>({sourceId:p.sourceId,result:{industry:m.customer.industry,tone:'friendly',summary:'Fixture only',sections:p.sourceIds.map(sourceId=>({sourceId,type:'about',confidence:.9,summary:'Fixture'}))}})),componentMatches:isImage?m.pages.flatMap(p=>p.sourceIds.map(sourceId=>({sourceId,result:{scores:registry.map(r=>({componentId:r.id,score:r.id==='about-image-left'?100:0}))}}))):[],variants:m.variants.map(v=>({...v,pages:m.pages.map(p=>({sourceId:p.sourceId,plan:{title:'Brand exchange '+v.variant,sections:[
 {sourceIds:[],section:make('S900','header-standard',{brand:'Doanh nghiệp thử',logo:pic(logo),links:[{label:'Trang chủ',href:'/'}],cta:{label:'Xem',href:'#S901'}})},
 ...(p.route==='/'?[{sourceIds:[],section:banners.length>1?make('S901','hero-slider',{slides:banners.map(id=>({image:pic(id)})),cta:{label:'Xem',href:'#S902'}}):make('S901','hero-centered',{image:pic(banners[0]),cta:{label:'Xem',href:'#S902'}})}]:[]),
 {sourceIds:[],section:make('S902','products-grid',{items:[{title:'Sản phẩm thật',description:'Thông tin thử nghiệm',image:pic(product)}]})},
 ...p.sourceIds.map((id,i)=>({sourceIds:[id],section:make('S'+(i+1),'about-image-left',{image:pic(product)})})),
 {sourceIds:[],section:make('S903','footer-compact',{brand:'Doanh nghiệp thử',logo:pic(logo),links:[{label:'Trang chủ',href:'/'}]})}
 ].map(x=>{if(p.route!=='/'&&x.section.type==='header')x.section.props.cta.href='#S902';return x;})}}))}))});
}

import {startQc,importQcReview,requireManualPublish,qcBundle,readQc} from '../../packages/chatgpt-bridge/manual-qc';import {capture} from '../../packages/quality-control/capture';import {auditBrand} from '../../packages/chatgpt-bridge/brand-qc';import {pageSchema,type Page} from '../../schemas/page.schema';import type {QcSession} from '../../schemas/manual-qc.schema';import {publishManual} from '../../packages/chatgpt-bridge/publisher';
async function pagesFor(s:QcSession){const dir=join(root,'clients',s.client,'manual-builds',s.buildId,'recipes',s.variant);const out:Page[]=[pageSchema.parse(JSON.parse(await readFile(join(dir,'page.json'),'utf8')))];const m=(await readBundle(root,s.client,s.exportId)).manifest;for(const p of m.pages.slice(1))out.push(pageSchema.parse(JSON.parse(await readFile(join(dir,'pages',p.sourceId+'.json'),'utf8'))));return out;}
async function review(s:QcSession){return {schemaVersion:'1.0',client:s.client,buildId:s.buildId,variant:s.variant,qcId:s.qcId,pages:(await pagesFor(s)).map(p=>({route:p.route,review:{sections:p.sections.map(x=>({id:x.id,layout:100,component:100,content:100,differences:[]}))}}))};}
it('real rendered QC on A/B/C: detect hidden logo, distorted/mobile logo, wrong slide order and replaced image bytes, never publish failed QC',async()=>{
 const client='brand-qc-'+process.pid,fx=await fixture('tech'),base=join(root,'clients',client);try{
 const r=await ingest({root,client,input:fx.origin,config:cfg},fx.origin),customer={client,name:'Brand QC',industry:'technology' as const,inputHash:r.manifest.input.hash};
 const logo=await upload(root,client,'logo.png','logo',{r:18,g:122,b:107},180,48),a=await upload(root,client,'banner-a.png','banner',{r:12,g:80,b:120},800,300),b=await upload(root,client,'banner-b.png','banner',{r:120,g:80,b:20},600,220),product=await upload(root,client,'product.png','product',{r:30,g:120,b:60},400,300);
 const mutate=async(operation:unknown)=>mutateAssets(root,{client,revision:(await listAssets(root,client)).revision,operation});await mutate({type:'logo',id:logo});await mutate({type:'banners',ids:[b,a]});
 const assigned=(await listAssets(root,client)).sections.find(s=>s.pageId==='p001')!.id;await mutate({type:'assign',id:product,sourceIds:[assigned]});
 const exp=await createExport(root,customer),m=(await readBundle(root,client,exp.exportId)).manifest,d=design(m,logo,[b,a],product),ir=await importDesign(root,{client,exportId:exp.exportId,text:JSON.stringify(d)},customer.inputHash);expect(ir.status).toBe('validated');
 const evidence=await verifyExport(root,client,exp.exportId,customer.inputHash);expect(evidence.brand.selection.items.find(a=>a.id===product)?.sourceIds).toEqual([assigned]);
 const checked=await validateDesign(JSON.stringify(d),evidence);expect(checked.ok).toBe(true);if(checked.ok){const mismatch=checked.candidate.mapping.find(x=>x.variant==='c'&&x.sourceIds.length>0&&!x.sourceIds.includes(assigned))!;expect(mismatch).toBeDefined();expect(checked.candidate.flags).toContainEqual({...mismatch,kind:'needsClientConfirm'});}
 const request={client,exportId:exp.exportId,revision:ir.accepted!.revision};
 // Deliberate renderer faults *before* build digest is recorded; exercise real DOM, not a mocked QC score.
 const build=await buildImported(root,request,customer.inputHash,()=>{},async(r,e,l)=>{expect(e.OPENAI_API_KEY).toBeUndefined();await runAstro(r,e,l);const dir=e.FACTORY_OUT_DIR!,file=join(dir,'index.html');let html=await readFile(file,'utf8');
 if(e.FACTORY_VARIANT==='a'){html=html.replace('</head>','<style>@media(max-width:400px){header [data-brand-logo]{visibility:hidden}}footer [data-brand-logo]{width:100px!important;height:20px!important;object-fit:fill!important}</style></head>');await writeFile(file,html);}
 if(e.FACTORY_VARIANT==='b'){const first='/'+pic(b).src,second='/'+pic(a).src;html=html.replaceAll('src="'+first+'"','src="TEMP_BANNER"').replaceAll('src="'+second+'"','src="'+first+'"').replaceAll('src="TEMP_BANNER"','src="'+second+'"');await writeFile(file,html);await sharp({create:{width:400,height:300,channels:4,background:'#dd2233'}}).webp({lossless:true}).toFile(join(dir,pic(product).src));}
 });
 const badA=await startQc(root,client,'a'),badB=await startQc(root,client,'b'),good=await startQc(root,client,'c');
 expect(good.brandQc?.critical,JSON.stringify(good.brandQc)).toEqual([]);expect(good.brandQc?.captures).toBe(6);expect(good.brandQc?.logoConfirmed).toBe(true);expect(good.brandQc?.bannerCount).toBe(2);expect(good.brandQc?.placeholderReferences).toBe(0);expect(good.brandQc?.realReferences).toBeGreaterThan(0);expect(good.brandQc?.warnings.some(s=>s.includes(product)&&s.includes('không khớp section nguồn'))).toBe(true);
 expect(badA.brandQc?.critical.some(s=>s.includes('@390')&&s.includes('bị ẩn'))).toBe(true);expect(badA.brandQc?.critical.some(s=>s.includes('tỷ lệ'))).toBe(true);
 expect(badB.brandQc?.critical.some(s=>s.includes('thiếu hoặc sai ảnh'))).toBe(true);expect(badB.brandQc?.critical.some(s=>s.includes('file ảnh đã bị thay thế'))).toBe(true);
 for(const s of [badA,badB]){const reviewed=await importQcReview(root,client,s.qcId,JSON.stringify(await review(s)));expect(reviewed.status).toBe('needs-human');expect(reviewed.reviewed?.critical).toEqual(expect.arrayContaining(s.brandQc!.critical));await expect(requireManualPublish(root,client,s.qcId,build.buildId,s.variant)).rejects.toThrow('QC phải đạt');}
 const bundle=await qcBundle(root,good);expect(bundle.includes(Buffer.from('brand-qc.json'))).toBe(true);
 const ctx=await verifyExport(root,client,exp.exportId,customer.inputHash),pages=await pagesFor(good),dir=await previewFolder(root,client,build,'c');
 const shots=join(base,'audit-fixture'),cap=await capture(dir,pages,shots);
 const unconfirmed={...ctx.brand,selection:{...ctx.brand.selection,logoId:null}};const noLogo=await auditBrand(dir,pages,cap,unconfirmed,'url');expect(noLogo.critical.some(s=>s.includes('chưa xác nhận logo'))).toBe(true);
 const image=await auditBrand(dir,pages,cap,unconfirmed,'image');expect(image.warnings.some(s=>s.includes('chưa xác nhận logo'))).toBe(true);
 const missing=await auditBrand(dir,pages,cap.slice(1),ctx.brand,'url');expect(missing.critical.some(s=>s.includes('thiếu hoặc trùng'))).toBe(true);
 await mkdir(join(root,'test-results'),{recursive:true});await writeFile(join(root,'test-results/brand-qc-report.json'),JSON.stringify({badA:badA.brandQc,badB:badB.brandQc,good:good.brandQc},null,2));await writeFile(join(root,'test-results/brand-qc-mobile.png'),await readFile(join(shots,'home-390.png')));
 // Old/edited session cannot become eligible simply by setting a score/status.
 const path=join(base,'manual-qc',badA.qcId,'session.json'),original=await readFile(path,'utf8'),edited=JSON.parse(original);edited.status='passed';edited.brandQc.critical=[];edited.local.critical=[];edited.reviewed.critical=[];edited.reviewed.score=100;await writeFile(path,JSON.stringify(edited));await expect(requireManualPublish(root,client,badA.qcId,build.buildId,'a')).rejects.toThrow('QC thương hiệu');await writeFile(path,original);
 }finally{await fx.close();await rm(base,{recursive:true,force:true});}
});
