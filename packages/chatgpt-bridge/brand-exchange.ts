import sharp from 'sharp';
import {exchangeAssets} from '../brand-assets/library';
import rules from '../../config/variant-rules.json';
import type {Section} from '../../schemas/page.schema';
import {sectionImages} from '../../schemas/section-images';
export const eligibleHeroAsset=(a:{category:string,placement?:string})=>a.category!=='logo'&&a.category!=='icon'&&a.placement!=='metadata'&&a.placement!=='article';
export const placeholders=['images/office.svg','images/team.svg'];
export async function brandExchange(root:string,client:string){
 const snapshot=await exchangeAssets(root,client),{selection}=snapshot;
 const forPage=(id:string)=>{const assets=selection.items.filter(a=>a.origin==='upload'||a.pages.includes(id)||a.id===selection.logoId||selection.bannerIds.includes(a.id));return {sourceId:id,allowedImages:[...placeholders,...assets.map(a=>a.src)],heroExpected:assets.some(a=>a.width>=rules.hero.minImageWidth&&eligibleHeroAsset(a))?rules.hero.withImage:rules.hero.withoutImage,assets};};
 const catalog=(ids:string[])=>({pages:ids.map(forPage),placeholders,note:'Use exact src from allowedImages. Asset thumbnails are included by ID; full assets remain local. Placeholders need client confirmation.'});
 const thumbnail=async(id:string)=>sharp(await snapshot.read(id),{limitInputPixels:40000000}).resize({width:480,height:300,fit:'inside',withoutEnlargement:true}).png().toBuffer();
 return {...snapshot,forPage,catalog,thumbnail};
}
export type BrandExchange=Awaited<ReturnType<typeof brandExchange>>;
type Issue=(path:string,code:string,message:string)=>void;
export function validateBrandSections(exchange:BrandExchange,sections:Section[],route:string,path:string,add:Issue){
 const {logoId,bannerIds}=exchange.selection;
 const firstHero=sections.find(s=>s.type==='hero');for(const s of sections.filter(s=>s.type==='hero'))for(const ref of sectionImages(s)){const a=exchange.selection.items.find(a=>a.src===ref.image.src);if(a&&(a.placement==='metadata'||a.placement==='article')&&!(route==='/'&&s.id===firstHero?.id&&bannerIds.includes(a.id)))add(path,'banner_context','Hero không được dùng ảnh bài viết/Open Graph chưa được xác nhận: '+ref.image.src);}
 for(const section of sections){if(section.type!=='header'&&section.type!=='footer')continue;const logo=section.props.logo;if(logo&&!exchange.selection.items.some(a=>a.src===logo.src&&a.category==='logo'))add(path,'brand_logo','Logo phải thuộc nhóm Logo trong kho ảnh, không dùng ảnh mẫu');}
 if(logoId){const src='images/'+logoId+'.webp';for(const type of ['header','footer'] as const){const matching=sections.filter(s=>s.type===type);if(!matching.length)add(path,'brand_logo','Thiếu '+type+' dùng logo đã xác nhận: '+src);for(const s of matching)if(!('logo'in s.props)||s.props.logo?.src!==src)add(path,'brand_logo','Section '+s.id+' phải dùng đúng logo '+src);}}
 if(route==='/'&&bannerIds.length){const h=sections.find(s=>s.type==='hero'),expected=bannerIds.map(id=>'images/'+id+'.webp');if(!h){add(path,'brand_banner','Thiếu Hero sử dụng banner đã chọn');return;}const actual=sectionImages(h).map(r=>r.image.src);if(expected.length!==actual.length||expected.some((x,i)=>actual[i]!==x)||(expected.length>1&&h.variant!=='slider')||(h.variant==='split-image'&&h.props.imageFit!=='contain'))add(path,'brand_banner','Hero đầu tiên phải dùng đủ banner đã chọn, đúng thứ tự: '+expected.join(', '));}
}

/** Source membership is deterministic evidence, not visual/semantic similarity.
 * Confirmed global logo/banner selections retain their F01 priority. */
export function assetContextIssues(exchange:BrandExchange,section:Section,sourceIds:string[],route:string,firstHeroId?:string){
 const issues:string[]=[];
 for(const ref of sectionImages(section)){
  const a=exchange.selection.items.find(x=>x.src===ref.image.src);if(!a)continue;
  if(ref.path==='logo'&&a.id===exchange.selection.logoId||route==='/'&&section.id===firstHeroId&&exchange.selection.bannerIds.includes(a.id))continue;
  if(a.sourceIds.length&&!sourceIds.some(id=>a.sourceIds.includes(id)))issues.push('Ảnh '+a.id+' không khớp section nguồn ('+ref.path+'): '+a.sourceIds.join(', '));
 }
 return issues;
}
