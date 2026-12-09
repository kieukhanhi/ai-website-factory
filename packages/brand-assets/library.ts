import {readFile,writeFile,mkdir,lstat,rename,rm,appendFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {slug} from '../../schemas/primitives';
import {manifestSchema,type Asset,type AssetObservation} from '../../schemas/ingestion.schema';
import {sectionsSchema} from '../../schemas/sections.schema';
import {brandSchema} from '../../schemas/brand.schema';
import {assetMutationSchema,libraryAssetId,libraryStateSchema,type LibraryState,type AssetCategory} from '../../schemas/brand-library.schema';
import crawler from '../../config/crawler.json';
import config from '../../config/brand-assets.json';
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex'),encode=(v:unknown)=>JSON.stringify(v,null,2)+'\n';
const conflict=(message:string)=>Object.assign(Error(message),{status:409});
async function checkedDir(p:string,create=false){if(create)await mkdir(p,{recursive:true});const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Unsafe asset directory');return p;}
async function checkedFile(p:string,max:number){const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('Unsafe or oversized asset file');return readFile(p);}
async function atomic(p:string,v:unknown){const tmp=p+'.tmp-'+randomBytes(6).toString('hex');try{await writeFile(tmp,encode(v),{flag:'wx'});await rename(tmp,p);}finally{await rm(tmp,{force:true});}}
function checkAsset(a:Asset,prefix:string){libraryAssetId.parse(a.id);if(a.id!=='asset-'+a.sha256.slice(0,20)||a.file!==prefix+'/'+a.sha256+'.webp'||a.bytes>crawler.maxImageBytes)throw Error('Invalid asset identity');}
async function context(root:string,client:string){
 const c=slug.parse(client);if(c==='_example')throw Error('Sample client not supported');const base=await checkedDir(join(await checkedDir(join(root,'clients')),c)),ingestion=await checkedDir(join(base,'ingestion'));
 const m=await checkedFile(join(ingestion,'manifest.json'),25000000),b=await checkedFile(join(ingestion,'brand.json'),1000000);
 const manifest=manifestSchema.parse(JSON.parse(m.toString('utf8'))),brand=brandSchema.parse(JSON.parse(b.toString('utf8')));
 if(manifest.client!==c||manifest.status!=='success')throw conflict('Cần thu thập dữ liệu thành công của khách hàng');
 const sectionBytes=await checkedFile(join(ingestion,'sections.json'),25000000).catch(e=>{if(manifest.engineVersion==='0.2.4'||(e as NodeJS.ErrnoException).code!=='ENOENT')throw e;return undefined;});
 const sourceSections=sectionBytes?sectionsSchema.parse(JSON.parse(sectionBytes.toString('utf8'))):[];
 const sections=sourceSections.filter(s=>manifest.pages.some(p=>p.id===s.pageId&&s.viewport===(manifest.input.type==='url'?1440:p.screenshots[0]?.viewport))).map(s=>({id:s.id,pageId:s.pageId!,tag:s.tag,label:(s.text??'').replace(/[<>\u0000-\u001f]/g,' ').trim().slice(0,80)}));
 const sourceDigest=sha(encode({manifest:sha(m),brand:sha(b),...(manifest.engineVersion==='0.2.4'&&sectionBytes?{sections:sha(sectionBytes)}:{})})),folder=join(base,'brand-assets'),file=join(folder,'library.json');
 let stored:LibraryState|undefined;
 try{await checkedDir(folder);stored=libraryStateSchema.parse(JSON.parse((await checkedFile(file,2000000)).toString('utf8')));if(stored.client!==c)throw Error('Wrong library customer');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 const initial:LibraryState=stored??{schemaVersion:'1.0',client:c,sourceDigest,logoId:null,bannerIds:[],overrides:[],uploads:[]};
 const assets=new Map<string,{asset:Asset,origin:'crawl'|'upload',name:string,category:AssetCategory,pages:string[],alt:string,placement?:AssetObservation['placement'],bannerScore?:number,homeBannerScore?:number,sourceIds?:string[]}>();
 for(const a of manifest.assets){checkAsset(a,'assets');if(assets.has(a.id))throw Error('Duplicate crawler asset');assets.set(a.id,{asset:a,origin:'crawl',name:a.id,category:brand.logoAssetId===a.id?'logo':'other',pages:[],alt:''});}
 const priority:Record<AssetCategory,number>={logo:4,banner:3,product:2,company:2,team:2,other:1,icon:0};
 const skipped:{pageId:string,role:string,source:string,reason:string}[]=[];
 function displaySource(s:string){try{const u=new URL(s);if(!['http:','https:'].includes(u.protocol))return 'Nguồn ảnh';return u.origin+u.pathname;}catch{return s.slice(0,180);}}
 for(const p of manifest.pages){for(const id of p.assetIds){const item=assets.get(id);if(item&&!item.pages.includes(p.id))item.pages.push(p.id);}
 for(const o of p.assetObservations??[]){if(o.status==='skipped'&&(o.role==='logo'||o.role==='banner')&&skipped.length<100)skipped.push({pageId:p.id,role:o.role,source:displaySource(o.source),reason:o.reason??'Không tải được'});
 const item=o.assetId?assets.get(o.assetId):undefined;if(!item||o.status!=='captured')continue;const cat:AssetCategory=o.role==='image'?'other':o.role;if(priority[cat]>priority[item.category])item.category=cat;if(o.alt&&!item.alt)item.alt=o.alt;
 item.sourceIds=[...new Set([...(item.sourceIds??[]),...(o.sourceSectionIds??[]).filter(id=>sections.some(s=>s.id===id&&s.pageId===p.id))])].slice(0,600);
 const placement=['0.2.3','0.2.4'].includes(manifest.engineVersion)?(o.placement??(o.kind==='metadata'?'metadata':undefined)):undefined;
 const rank=(value:AssetObservation['placement'])=>value==='hero'||value==='slider'?4:value==='header'||value==='footer'?3:value==='article'||value==='content'?2:value==='metadata'?1:0;
 if(rank(placement)>rank(item.placement))item.placement=placement;
 if(o.role==='banner'&&(placement==='hero'||placement==='slider')&&o.bannerScore!==undefined){item.bannerScore=Math.max(item.bannerScore??0,o.bannerScore);if(p.type==='home')item.homeBannerScore=Math.max(item.homeBannerScore??0,o.bannerScore);}}}
 for(const a of initial.uploads){checkAsset(a,'uploads');const existing=assets.get(a.id);if(existing){if(existing.asset.sha256!==a.sha256)throw Error('Asset ID collision');continue;}assets.set(a.id,{asset:a,origin:'upload',name:a.name,category:'other',pages:[],alt:''});}
 const changed=initial.sourceDigest!==sourceDigest,valid=(id:string)=>assets.has(id);
 // Source refresh preserves uploaded files and classifications of surviving assets.
 // Explicit brand choices must be reconfirmed after a changed source snapshot.
 const normalized=libraryStateSchema.parse({...initial,sourceDigest,logoId:changed?null:initial.logoId&&valid(initial.logoId)?initial.logoId:null,bannerIds:changed?[]:initial.bannerIds.filter(valid),overrides:initial.overrides.filter(x=>valid(x.id)).map(x=>changed?{id:x.id,category:x.category,excluded:x.excluded}:x)});
 const view=()=>{const overrides=new Map(normalized.overrides.map(o=>[o.id,o]));const items=[...assets.values()].map(x=>{const o=overrides.get(x.asset.id);return {id:x.asset.id,name:x.name,origin:x.origin,category:o?.category??x.category,excluded:o?.excluded??false,width:x.asset.width,height:x.asset.height,bytes:x.asset.bytes,source:x.origin==='crawl'?displaySource(x.asset.source):'Tải lên thủ công',pages:x.pages,alt:x.alt,sourceIds:o?.sourceIds??x.sourceIds??[],sourceMapping:o?.sourceIds!==undefined?'manual' as const:(x.sourceIds?.length?'dom' as const:'unknown' as const),...(x.placement?{placement:x.placement}:{}),...(x.bannerScore!==undefined?{bannerScore:x.bannerScore}:{})};});
 const ranked=items.filter(x=>!x.excluded&&x.category==='banner'&&x.id!==normalized.logoId&&x.id!==brand.logoAssetId&&(assets.get(x.id)?.homeBannerScore??0)>0).sort((a,b)=>(assets.get(b.id)!.homeBannerScore??0)-(assets.get(a.id)!.homeBannerScore??0)||b.width*b.height-a.width*a.height||a.id.localeCompare(b.id));
 // Query-driven responsive image variants of the same source path are one
 // suggestion, not multiple slides. Keep every original asset selectable.
 const seenSources=new Set<string>(),suggestedBannerIds:string[]=[];
 for(const x of ranked){const raw=assets.get(x.id)!.asset.source;const key=/#factory-(?:svg|data)-[a-f0-9]+$/.test(raw)?raw:x.source;if(seenSources.has(key))continue;seenSources.add(key);suggestedBannerIds.push(x.id);if(suggestedBannerIds.length>=12)break;}
 return {client:c,sections,suggestedBannerIds,revision:sha(encode(normalized)),sourceChanged:changed,sourceDigest,logoId:normalized.logoId,bannerIds:normalized.bannerIds, suggestedLogoId:brand.logoAssetId&&valid(brand.logoAssetId)?brand.logoAssetId:null,items,skipped,warnings:brand.warnings??[],colors:brand.colors,fonts:brand.fonts,engineVersion:manifest.engineVersion};};
 return {base,ingestion,folder,file,normalized,assets,sections,view};
}
export async function listAssets(root:string,client:string){return (await context(root,client)).view();}
export async function assetImage(root:string,client:string,id:string,thumb:boolean){
 const c=await context(root,client),x=c.assets.get(libraryAssetId.parse(id));if(!x)throw Object.assign(Error('Không tìm thấy ảnh'),{status:404});
 const folder=x.origin==='crawl'?await checkedDir(join(c.ingestion,'assets')):await checkedDir(join(await checkedDir(c.folder),'uploads'));
 const b=await checkedFile(join(folder,x.asset.sha256+'.webp'),crawler.maxImageBytes);if(b.length!==x.asset.bytes||sha(b)!==x.asset.sha256)throw conflict('Ảnh đã thay đổi hoặc hỏng');
 if(!thumb)return b;
 return sharp(b,{limitInputPixels:crawler.maxImagePixels}).resize({width:config.thumbnailWidth,height:config.thumbnailHeight,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();
}
function rasterSignature(b:Buffer){return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b[0]===255&&b[1]===216&&b[2]===255||b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'||b.subarray(4,8).toString()==='ftyp'&&/^(avif|avis|mif1)$/.test(b.subarray(8,12).toString());}
export async function mutateAssets(root:string,input:unknown){
 const p=assetMutationSchema.parse(input),c=await context(root,p.client);if(c.view().revision!==p.revision)throw conflict('Kho ảnh đã thay đổi; tải lại trước khi lưu');
 const folder=await checkedDir(c.folder,true),lock=join(folder,'.lock');try{await mkdir(lock);}catch{throw conflict('Kho ảnh đang được cập nhật');}
 try{
 const latest=await context(root,p.client);if(latest.view().revision!==p.revision)throw conflict('Kho ảnh đã thay đổi; tải lại trước khi lưu');
 const s=structuredClone(latest.normalized),op=p.operation;const known=(id:string)=>{if(!latest.assets.has(id))throw conflict('Ảnh không thuộc khách hàng');};
 const override=(id:string)=>{let o=s.overrides.find(o=>o.id===id);if(!o){o={id,excluded:false};s.overrides.push(o);}return o;};
 const eligible=(id:string)=>{known(id);if(s.overrides.some(o=>o.id===id&&o.excluded))throw conflict('Khôi phục ảnh trước khi chọn');};
 if(op.type==='logo'){if(op.id){eligible(op.id);await assetImage(root,p.client,op.id,false);override(op.id).category='logo';}s.logoId=op.id;}
 if(op.type==='banners'){if(new Set(op.ids).size!==op.ids.length||op.ids.length>config.maxBanners)throw conflict('Banner trùng hoặc quá giới hạn');for(const id of op.ids){eligible(id);await assetImage(root,p.client,id,false);if(id===s.logoId)throw conflict('Logo chính không thể đồng thời là banner');override(id).category='banner';}s.bannerIds=op.ids;}
 if(op.type==='category'){known(op.id);if((s.logoId===op.id&&op.category!=='logo')||(s.bannerIds.includes(op.id)&&op.category!=='banner'))throw conflict('Bỏ chọn logo/banner trước khi đổi nhóm');override(op.id).category=op.category;}
 if(op.type==='assign'){eligible(op.id);const a=latest.assets.get(op.id)!;if(op.sourceIds?.some(id=>!latest.sections.some(s=>s.id===id&&(a.origin==='upload'||a.pages.includes(s.pageId)))))throw conflict('Section không thuộc trang nguồn của ảnh');const o=override(op.id);if(op.sourceIds===null)delete o.sourceIds;else o.sourceIds=[...op.sourceIds].sort();}
 if(op.type==='exclude'){known(op.id);override(op.id).excluded=op.excluded;if(op.excluded){if(s.logoId===op.id)s.logoId=null;s.bannerIds=s.bannerIds.filter(id=>id!==op.id);}}
 if(op.type==='upload'){
 const raw=Buffer.from(op.base64,'base64');if(!raw.length||raw.length>crawler.maxImageBytes||!rasterSignature(raw))throw Object.assign(Error('Chỉ nhận PNG, JPEG, WebP, AVIF tối đa 10 MB'),{status:400});
 const image=sharp(raw,{limitInputPixels:crawler.maxImagePixels,failOn:'error'});const meta=await image.metadata();if(!['png','jpeg','webp','heif'].includes(meta.format??'')||!meta.width||!meta.height||meta.height>crawler.maxHeight||(meta.pages??1)>1)throw Object.assign(Error('Ảnh không hợp lệ hoặc ảnh động chưa hỗ trợ'),{status:400});
 const b=await image.rotate().webp({lossless:true}).toBuffer();if(b.length>crawler.maxImageBytes)throw Object.assign(Error('Ảnh sau chuẩn hóa vượt 10 MB'),{status:400});
 const digest=sha(b),id='asset-'+digest.slice(0,20),existing=latest.assets.get(id);
 if(existing&&existing.asset.sha256!==digest)throw Error('Asset ID collision');
 if((s.logoId===id&&op.category!=='logo')||(s.bannerIds.includes(id)&&op.category!=='banner'))throw conflict('Bỏ chọn logo/banner trước khi đổi nhóm');
 if(!s.uploads.some(x=>x.id===id)){
 if(s.uploads.length>=config.maxUploads||s.uploads.reduce((n,a)=>n+a.bytes,0)+b.length>config.maxUploadTotalBytes)throw conflict('Kho ảnh tải lên đã đạt giới hạn');
 const output=await checkedDir(join(folder,'uploads'),true),file=join(output,digest+'.webp'),m=await sharp(b).metadata();
 try{await writeFile(file,b,{flag:'wx'});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||!(await checkedFile(file,crawler.maxImageBytes)).equals(b))throw e;}
 s.uploads.push({id,source:'upload',name:op.name,file:'uploads/'+digest+'.webp',width:m.width!,height:m.height!,bytes:b.length,sha256:digest});
 }
 const o=override(id);o.category=op.category;o.excluded=false;
 }
 if(s.logoId&&s.bannerIds.includes(s.logoId))throw conflict('Logo chính không thể đồng thời là banner');
 const valid=libraryStateSchema.parse(s);const fresh=await context(root,p.client);if(fresh.view().revision!==p.revision)throw conflict('Nguồn hoặc kho ảnh đã thay đổi; tải lại');if(encode(valid)!==encode(latest.normalized)||latest.view().sourceChanged){await atomic(latest.file,valid);const reports=await checkedDir(join(c.base,'reports'));await appendFile(join(reports,'factory.log'),encode({stage:'brand-assets',event:op.type,time:new Date().toISOString(),revision:sha(encode(valid))}));}
 return (await context(root,p.client)).view();
 }finally{await rm(lock,{recursive:true,force:true});}
}

/** Snapshot for manual exchange. All image reads are pinned to this exact catalog and validated bytes. */
export async function exchangeAssets(root:string,client:string){
 const c=await context(root,client),v=c.view(),items=v.items.filter(x=>!x.excluded).map(x=>{
 const a=c.assets.get(x.id)!.asset;return {id:x.id,src:'images/'+x.id+'.webp',thumbnail:'asset-thumbnails/'+x.id+'.png',width:x.width,height:x.height,bytes:x.bytes,sha256:a.sha256,category:x.category,origin:x.origin,pages:x.pages,name:x.name,alt:x.alt,source:x.source,sourceIds:x.sourceIds,sourceMapping:x.sourceMapping,...(x.placement?{placement:x.placement}:{}),...(x.bannerScore!==undefined?{bannerScore:x.bannerScore}:{})};
 });
 const available=new Set(items.map(x=>x.id));if(v.logoId&&!available.has(v.logoId)||v.bannerIds.some(id=>!available.has(id)))throw Error('Lựa chọn thương hiệu không hợp lệ');
 const selection={revision:v.revision,logoId:v.logoId,bannerIds:v.bannerIds,suggestedLogoId:v.suggestedLogoId&&available.has(v.suggestedLogoId)?v.suggestedLogoId:null,...(['0.2.3','0.2.4'].includes(v.engineVersion)?{suggestedBannerIds:v.suggestedBannerIds.filter(id=>available.has(id))}:{}),items};
 const read=async(id:string)=>{if(!available.has(id))throw Error('Ảnh đã loại hoặc không thuộc kho');const x=c.assets.get(id)!;const folder=x.origin==='crawl'?await checkedDir(join(c.ingestion,'assets')):await checkedDir(join(await checkedDir(c.folder),'uploads'));const b=await checkedFile(join(folder,x.asset.sha256+'.webp'),crawler.maxImageBytes);if(b.length!==x.asset.bytes||sha(b)!==x.asset.sha256)throw conflict('Ảnh đã thay đổi hoặc hỏng');return b;};
 const assertCurrent=async()=>{if((await listAssets(root,client)).revision!==v.revision)throw conflict('Kho ảnh đã thay đổi. Hãy Export lại.');};
 return {selection,read,assertCurrent};
}
