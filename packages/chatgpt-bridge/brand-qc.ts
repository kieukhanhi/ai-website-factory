import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {safeFile} from '../analysis';
import {sectionImages} from '../../schemas/section-images';
import type {Page} from '../../schemas/page.schema';
import {brandQcSchema,renderedImageSchema,type BrandQc} from '../../schemas/brand-qc.schema';
import type {Capture} from '../quality-control/capture';
import {assetContextIssues,type BrandExchange} from './brand-exchange';
import cfg from '../../config/brand-qc.json';
import quality from '../../config/quality.json';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
/** Evidence-based check of rendered image instances and exact original asset bytes.
 * No model score may override a critical brand fault. */
export async function auditBrand(buildDir:string,pages:Page[],captures:Capture[],brand:BrandExchange,inputType:'url'|'image',extraWidth?:number,mapping?:{route:string,sectionId:string,sourceIds:string[]}[]):Promise<BrandQc>{
 const selection=brand.selection,assets=new Map(selection.items.map(a=>['/'+a.src,a])),critical:string[]=[],warnings:string[]=[];
 const issue=(s:string)=>critical.push(s),logo=selection.logoId?'images/'+selection.logoId+'.webp':null;
 if(!logo){const message='Thương hiệu: chưa xác nhận logo chính trong kho tài nguyên';if(inputType==='url'&&cfg.requireConfirmedLogoForUrl)issue(message);else warnings.push(message);}
 const widths=[...new Set([...quality.viewports,...(extraWidth?[extraWidth]:[])])],keys=captures.map(c=>c.route+'@'+c.viewport),expected=pages.flatMap(p=>widths.map(w=>p.route+'@'+w));
 if(keys.length!==expected.length||new Set(keys).size!==keys.length||expected.some(k=>!keys.includes(k)))issue('Thương hiệu: thiếu hoặc trùng dữ liệu đo trang / viewport');
 let references=0,realReferences=0,placeholderReferences=0;const verified=new Map<string,boolean>(),visiblePixels=new Map<string,boolean>();
 for(const c of captures){const p=pages.find(p=>p.route===c.route),key=c.route+'@'+c.viewport;if(!p)continue;
 const checked=renderedImageSchema.array().safeParse(c.images);if(!checked.success){issue(key+': thiếu dữ liệu kiểm tra ảnh đã render');continue;}const images=checked.data;
 for(const i of images)if(!p.sections.some(s=>s.id===i.sectionId))issue(key+': ảnh ngoài section đã khai báo');
 if(logo)for(const type of ['header','footer'])if(!p.sections.some(s=>s.type===type))issue(key+': thiếu '+type+' chứa logo');
 const firstHero=p.sections.find(s=>s.type==='hero');
 if(p.route==='/'&&selection.bannerIds.length&&!firstHero)issue(key+': thiếu Hero chứa banner');
 for(const s of p.sections){const refs=sectionImages(s),actual=images.filter(i=>i.sectionId===s.id),label=key+' '+s.id+' ('+s.type+')';
 if(refs.length!==actual.length)issue(label+': số ảnh render khác công thức ('+actual.length+'/'+refs.length+')');
 if(logo&&(s.type==='header'||s.type==='footer')&&(refs.length!==1||refs[0]?.image.src!==logo))issue(label+': sai logo đã xác nhận');
 if(p.route==='/'&&s.id===firstHero?.id&&selection.bannerIds.length){const wanted=selection.bannerIds.map(id=>'images/'+id+'.webp');if(refs.length!==wanted.length||wanted.some((src,i)=>refs[i]?.image.src!==src))issue(label+': thiếu hoặc sai thứ tự banner đã xác nhận');}
 for(const [index,ref] of refs.entries()){references++;const a=actual[index],src='/'+ref.image.src,asset=assets.get(src),isLogo=ref.path==='logo',isBanner=p.route==='/'&&s.id===firstHero?.id&&selection.bannerIds.some(id=>ref.image.src==='images/'+id+'.webp'),protectedImage=isLogo||isBanner;
 if(asset)realReferences++;else if(['images/office.svg','images/team.svg'].includes(ref.image.src)){placeholderReferences++;if(protectedImage)issue(label+': ảnh mẫu thay ảnh thương hiệu');}else issue(label+': ảnh không thuộc kho tài nguyên hợp lệ '+ref.image.src);
 if(!a||a.src!==src){issue(label+': thiếu hoặc sai ảnh '+ref.path+' — '+ref.image.src);continue;}
 if(!a.loaded||a.width<=0||a.height<=0||a.visibleRatio<cfg.minVisibleRatio||!a.alt.trim())issue(label+': ảnh không tải được, bị ẩn/cắt hoặc thiếu alt '+ref.path);
 if(isLogo&&!a.logo)issue(label+': thiếu dấu nhận diện logo');
 if(protectedImage){
 if(a.altered)issue(label+': ảnh thương hiệu bị hiệu ứng/biến đổi CSS');
 const ratio=a.naturalWidth/Math.max(1,a.naturalHeight),renderRatio=a.width/Math.max(1,a.height),error=Math.abs(renderRatio/Math.max(.0001,ratio)-1);
 const fitScale=Math.min(a.width/Math.max(1,a.naturalWidth),a.height/Math.max(1,a.naturalHeight),a.fit==='scale-down'?1:Infinity),displayWidth=['contain','scale-down'].includes(a.fit)?a.naturalWidth*fitScale:a.width,displayHeight=['contain','scale-down'].includes(a.fit)?a.naturalHeight*fitScale:a.height;
 if(isLogo&&(displayWidth<cfg.minLogoWidth||displayHeight<cfg.minLogoHeight))issue(label+': logo quá nhỏ');
 if(a.fit==='none'&&(a.naturalWidth>a.width+1||a.naturalHeight>a.height+1))issue(label+': ảnh thương hiệu bị cắt do object-fit none');
 // contain/scale-down preserves proportions even with letterboxing; cover may crop.
 if(!['contain','scale-down'].includes(a.fit)&&error>cfg.aspectTolerance)issue(label+': ảnh thương hiệu bị kéo giãn hoặc cắt sai tỷ lệ');
 if(s.variant==='slider'&&(!a.slider||!a.sliderAccessible))issue(label+': banner không thể truy cập trong slider');
 }
 if(asset){if(a.naturalWidth!==asset.width||a.naturalHeight!==asset.height)issue(label+': kích thước ảnh gốc không khớp '+ref.path);
 if(!verified.has(src)){try{const bytes=await readFile(await safeFile(buildDir,asset.src));verified.set(src,bytes.length===asset.bytes&&sha(bytes)===asset.sha256);}catch{verified.set(src,false);}}
 if(!verified.get(src))issue(label+': file ảnh đã bị thay thế hoặc sửa nội dung '+ref.path);
 else if(protectedImage){if(!visiblePixels.has(src)){const stats=await sharp(await safeFile(buildDir,asset.src),{limitInputPixels:40000000}).stats();visiblePixels.set(src,stats.channels.length<4||stats.channels[3].max>0);}if(!visiblePixels.get(src))issue(label+': file thương hiệu hoàn toàn trong suốt');}
 }
 }
 }
 }
 if(mapping)for(const p of pages){const first=p.sections.find(s=>s.type==='hero')?.id;for(const s of p.sections){const ids=mapping.find(m=>m.route===p.route&&m.sectionId===s.id)?.sourceIds??[];for(const message of assetContextIssues(brand,s,ids,p.route,first))warnings.push(p.route+' '+s.id+': '+message);}}
 if(placeholderReferences)warnings.push('Còn '+placeholderReferences+' lượt hiển thị ảnh mẫu (tính theo trang/viewport); cần khách hàng xác nhận.');
 return brandQcSchema.parse({version:cfg.version,libraryRevision:selection.revision,logoConfirmed:!!logo,bannerCount:selection.bannerIds.length,captures:captures.length,references,realReferences,placeholderReferences,critical:[...new Set(critical)],warnings:[...new Set(warnings)]});
}
export function withBrand<T extends {critical:string[]}>(score:T,brand:BrandQc):T{return {...score,critical:[...new Set([...score.critical,...brand.critical])]};}
