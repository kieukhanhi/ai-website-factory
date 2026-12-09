import type {Page,Browser,Response} from 'playwright';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import type {AssetObservation,CrawlConfig} from '../../schemas/ingestion.schema';
const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
type Kind=AssetObservation['kind'];type Role=AssetObservation['role'];
type Box=NonNullable<AssetObservation['bbox']>;
export type Candidate={source:string,kind:Kind,role:Role,priority:number,placement?:AssetObservation['placement'],bannerScore?:number,sourceSectionIds?:string[],alt:string,viewport?:number,bbox?:Box,payload?:string,shot?:string};
type Raw=Omit<Candidate,'source'|'shot'|'viewport'> & {url:string};
export type ImageResponse={body:Buffer,mime:string};
const imageMime=/^image\/(?:png|jpeg|webp|gif|avif|bmp|tiff|svg\+xml)(?:;|$)/i;
export function isImageResponse(r:Response){return r.ok()&&r.request().resourceType()==='image'&&imageMime.test(r.headers()['content-type']||'');}
export async function readImageResponse(r:Response,cfg:CrawlConfig):Promise<ImageResponse|null>{
 const mime=(r.headers()['content-type']||'').split(';')[0].toLowerCase(),length=Number(r.headers()['content-length']);
 if(!imageMime.test(mime)||length>cfg.maxImageBytes)return null;
 try{const body=await r.body();return body.length&&body.length<=cfg.maxImageBytes?{body,mime}:null;}catch{return null;}
}
/** Browser observations, not HTML guesses. Only bounded, displayed images or explicit lazy/slide URLs. */
export async function discoverAssets(page:Page,cfg:CrawlConfig,viewport:number,shot:string,pageId?:string):Promise<Candidate[]>{
 const program=String.raw`(({limit,bytes,height,pageId,viewport,maxSections})=>{
 const found=[];let payloadChars=0;
 const clean=s=>String(s||'').replace(/[\u0000-\u001f<>]/g,'').slice(0,200);
 const box=e=>{const b=e.getBoundingClientRect();return {x:Math.round(b.left+scrollX),y:Math.round(b.top+scrollY),width:Math.round(b.width),height:Math.round(b.height)};};
 const shown=e=>{const b=box(e),s=getComputedStyle(e);return b.width>0&&b.height>0&&b.y<height&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 // Match the extractor's top-level section enumeration, using actual DOM containment.
 const main=document.querySelector('main,[role=main]')||document.body;
 const sectionVisible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const top=[...document.querySelectorAll('header,footer,main > section,main > article,main > div,[role=main] > section,[role=main] > div,body > section,body > article')].filter(sectionVisible);
 const sections=top.filter(e=>!top.some(other=>other!==e&&other.contains(e)&&!other.matches('header,footer'))).slice(0,maxSections);
 if(!sections.length)sections.push(main);
 const sourceSectionIds=e=>{if(!pageId)return [];const matches=sections.filter(n=>n===e||n.contains(e));const specific=matches.filter(n=>!matches.some(m=>m!==n&&n.contains(m)));return specific.length===1?[pageId+'-'+viewport+'-s'+(sections.indexOf(specific[0])+1)]:[];};
 const marker=e=>[e.id,e.getAttribute('class'),e.getAttribute('alt'),e.getAttribute('aria-label'),e.getAttribute('title'),e.getAttribute('src'),e.parentElement?.id,e.parentElement?.getAttribute('class')].filter(Boolean).join(' ').slice(0,2000);
 // A banner candidate requires evidence of an actual primary hero/slider region.
 // Image size, file name, metadata and promotional article cards are not sufficient.
 const contextMarker=e=>[e.id,e.getAttribute('class'),e.getAttribute('aria-roledescription')].filter(Boolean).join(' ').slice(0,1200);
 const editorial=e=>!!e.closest('article,[role=article]')||((()=>{
 for(let n=e;n&&n!==document.body;n=n.parentElement){
 if(/(?:^|[\s_-])(?:news|article|post|story|card|teaser|related)(?:$|[\s_-])/i.test(contextMarker(n)))return true;
 if(n.tagName==='MAIN')break;
 }return false;})());
 const primaryRegion=e=>{
 for(let n=e;n&&n!==document.body;n=n.parentElement){
 const m=contextMarker(n),b=box(n);
 const slide=/\b(?:swiper|slick|carousel|slider|slide)(?:[-_\s]|$)/i.test(m);
 const hero=/(?:^|[\s_-])(?:hero|banner|masthead|jumbotron)(?:$|[\s_-])/i.test(m);
 if((hero||slide)&&b.y<=innerHeight*1.1&&b.width>=Math.min(280,innerWidth*.7)&&b.height>=100){
 // Favor an explicit hero container, but allow a primary standalone slider.
 return {root:n,slide:slide||!!e.closest('.swiper-slide,.slick-slide,.carousel-item,[aria-roledescription=slide]'),box:b};
 }
 }return null;
 };
 const info=(e,url)=>{const b=box(e),head=!!e.closest('header,[role=banner],.site-header,#header,.navbar'),foot=!!e.closest('footer,[role=contentinfo]'),m=marker(e)+' '+String(url||'').slice(0,400);
 const explicit=/\b(?:logo|logotype|site[-_ ]?identity|site[-_ ]?branding)\b|(?:^|[-_])logo(?:[-_.]|$)/i.test(m);
 const brand=/\b(?:brand|branding|navbar-brand)\b/i.test(m);
 const icon=/\b(?:icon|social|facebook|twitter|instagram|avatar|menu|search|cart)\b/i.test(m);
 let home=false;try{const a=e.closest('a[href]');if(a){const u=new URL(a.href);home=u.origin===location.origin&&u.pathname==='/';}}catch{}
 if(!icon&&(explicit||((head||foot)&&(brand||home)&&b.width>=32)))return {role:'logo',priority:explicit&&head?120:explicit?110:head?100:85,placement:head?'header':foot?'footer':'content'};
 if(icon||(b.width>0&&b.height>0&&b.width<=32&&b.height<=32))return {role:'icon',priority:10,placement:head?'header':foot?'footer':'content'};
 if(head||foot)return {role:'image',priority:50,placement:head?'header':'footer'};
 if(editorial(e))return {role:'image',priority:50,placement:'article'};
 const region=primaryRegion(e);
 // Small decorative illustrations are not hero recommendations. Lazy slides
 // may be horizontally offscreen but must have meaningful box dimensions.
 if(region&&b.width>=Math.min(240,innerWidth*.6)&&b.height>=100&&b.y<=innerHeight*1.5){
 const bannerScore=Math.max(60,Math.min(100,Math.round(100-20*Math.max(0,region.box.y)/innerHeight-10*(1-Math.min(1,b.width/innerWidth)))));
 return {role:'banner',priority:70+Math.floor(bannerScore/10),placement:region.slide?'slider':'hero',bannerScore};
 }
 return {role:'image',priority:50,placement:'content'};
 };
 const add=(e,url,kind,payload)=>{if(!url&&!payload)return;if(found.length>=limit*8)return;let src=url||'';if(src&&!src.startsWith('data:')){try{const u=new URL(src,document.baseURI);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return;src=u.href;if(src.length>8192)return;}catch{return;}}
 const p=info(e,src),b=box(e),alt=clean(e.getAttribute('alt')||e.getAttribute('aria-label')||e.getAttribute('title'));if(src.startsWith('data:')){if(!/^data:image\/(?:png|jpeg|webp|gif|avif|bmp|tiff|svg\+xml)(?:;|,)/i.test(src))return;payload=src;src='';}
 if(payload){if(payload.length>bytes*1.4||payloadChars+payload.length>bytes*2)return;payloadChars+=payload.length;}
 found.push({url:src,kind,...p,alt,bbox:b,payload,sourceSectionIds:kind==='metadata'?[]:sourceSectionIds(e)});
 };
 const lazy=(e,attrs)=>{for(const a of attrs){const v=e.getAttribute(a);if(v&&v.trim())add(e,v.trim(),'lazy');}};
 const bg=(e,s)=>{for(const match of s.backgroundImage.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)){const u=(match[1]||match[2]||match[3]||'').trim();if(u)add(e,u,'background');}};
 // Prioritize likely logo and hero elements before the general DOM walk.
 const selectors='header img,header svg,header [class*=logo],header [id*=logo],[role=banner] img,[role=banner] svg,[class*=logo],[id*=logo],img[alt*=logo i],.hero,.banner,.slider,.carousel,.swiper-slide,.slick-slide,.carousel-item';
 const nodes=[...new Set([...document.querySelectorAll(selectors),document.body,...document.querySelectorAll('img,picture,svg'),...document.querySelectorAll('body *')])].slice(0,12000);
 for(const e of nodes){
 const visible=shown(e),slide=!!e.closest('.swiper-slide,.slick-slide,.carousel-item,[aria-roledescription=slide]');
 if(!visible&&!slide)continue;
 if(e instanceof HTMLImageElement){if(e.currentSrc||e.src)add(e,e.currentSrc||e.src,'img');lazy(e,['data-src','data-lazy-src','data-original','data-lazy','data-image']);for(const v of [e.getAttribute('data-srcset'),e.getAttribute('data-lazy-srcset')])if(v&&!v.startsWith('data:')){for(const t of v.split(',').slice(0,8))add(e,t.trim().split(/\s+/)[0],'lazy');}}
 if(e instanceof SVGSVGElement&&!e.ownerSVGElement&&visible){const p=info(e,'');if(p.role==='logo'||p.role==='banner'||(box(e).width>=80&&box(e).height>=40)){
 // Rasterize self-contained vector with computed paint styles in a separate offline browser.
 const clone=e.cloneNode(true),original=[e,...e.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];if(original.length<=1500){for(let i=0;i<original.length;i++){const cs=getComputedStyle(original[i]);for(const k of ['fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','opacity','color','font-family','font-size','font-weight','display','visibility']){let v=cs.getPropertyValue(k);v=v.replace(/url\(["']?[^)]*?#([^"')]+)["']?\)/g,'url(#$1)');if(v)copies[i].style.setProperty(k,v);}}clone.setAttribute('xmlns','http://www.w3.org/2000/svg');const b=box(e);clone.setAttribute('width',String(Math.max(1,b.width)));clone.setAttribute('height',String(Math.max(1,b.height)));add(e,'','inline-svg',new XMLSerializer().serializeToString(clone));}
 }}
 if(visible||slide){bg(e,getComputedStyle(e));if(visible){bg(e,getComputedStyle(e,'::before'));bg(e,getComputedStyle(e,'::after'));}lazy(e,['data-bg','data-background','data-background-image']);}
 }
 // Metadata candidates are lower priority, never selected as a logo merely because of a URL.
 for(const meta of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')){const url=meta.content;if(url){const before=found.length;add(document.body,url,'metadata');if(found.length>before){const last=found.at(-1);last.role='image';last.priority=25;last.placement='metadata';last.bannerScore=undefined;last.bbox=undefined;}}}
 return found.sort((a,b)=>b.priority-a.priority).slice(0,limit);
 })`;
 const raw=await page.evaluate<Raw[]>(program+'('+JSON.stringify({limit:Math.min(cfg.maxAssets*4,2000),bytes:cfg.maxImageBytes,height:cfg.maxHeight,pageId,viewport,maxSections:cfg.maxSections})+')');
 return raw.map(r=>{const {url,payload,...rest}=r;const source=url||page.url().split('#')[0]+'#factory-'+(r.kind==='inline-svg'?'svg':'data')+'-'+hash(payload||'').slice(0,24);return {...rest,source,payload,viewport,shot};});
}
/** Decode only image data URLs, never store their payload as a source string. */
export function decodeImageData(value:string,cfg:CrawlConfig):ImageResponse{
 const m=/^data:(image\/(?:png|jpeg|webp|gif|avif|bmp|tiff|svg\+xml))(?:;charset=[a-z0-9_-]+)?(;base64)?,(.*)$/is.exec(value);
 if(!m||value.length>cfg.maxImageBytes*1.4+200)throw Error('Unsupported data image');
 const body=m[2]?Buffer.from(m[3],'base64'):Buffer.from(decodeURIComponent(m[3]),'utf8');if(!body.length||body.length>cfg.maxImageBytes)throw Error('Data image budget exceeded');return {body,mime:m[1].toLowerCase()};
}
/** Use Chromium's SVG-as-image mode in an isolated offline context. No raw SVG file reaches assets. */
export async function vectorPng(browser:Browser,body:Buffer,cfg:CrawlConfig):Promise<Buffer>{
 const context=await browser.newContext({offline:true,serviceWorkers:'block',javaScriptEnabled:false,viewport:{width:800,height:600}});
 try{await context.route('**/*',r=>r.abort());const p=await context.newPage();const url='data:image/svg+xml;base64,'+body.toString('base64');
 await p.setContent('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><style>html,body{margin:0;background:transparent}img{display:block}</style><img src="'+url+'">',{waitUntil:'load',timeout:Math.min(cfg.timeoutMs,5000)});
 const img=p.locator('img'),size=await img.evaluate(e=>({w:(e as HTMLImageElement).naturalWidth,h:(e as HTMLImageElement).naturalHeight}));if(!size.w||!size.h)throw Error('SVG could not be decoded');
 const scale=Math.min(2,4096/Math.max(size.w,size.h),Math.sqrt(cfg.maxImagePixels/(size.w*size.h)));const w=Math.max(1,Math.round(size.w*scale)),h=Math.max(1,Math.round(size.h*scale));
 await p.setViewportSize({width:w,height:h});await img.evaluate((e,s)=>{(e as HTMLImageElement).style.width=s.w+'px';(e as HTMLImageElement).style.height=s.h+'px';},{w,h});const png=await img.screenshot({omitBackground:true,timeout:Math.min(cfg.timeoutMs,5000)});
 const stats=await sharp(png).stats();if(stats.channels.length===4&&stats.channels[3].max===0)throw Error('SVG raster is transparent/empty');return png;
 }finally{await context.close();}
}
function isRasterBytes(b:Buffer){
 return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
 (b[0]===255&&b[1]===216&&b[2]===255)||
 /^GIF8[79]a$/.test(b.subarray(0,6).toString('ascii'))||
 (b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WEBP')||
 (b.subarray(4,8).toString('ascii')==='ftyp'&&/^(avif|avis|heic|heix|mif1|msf1)$/.test(b.subarray(8,12).toString('ascii')))||
 b.subarray(0,2).toString('ascii')==='BM'||b.subarray(0,4).equals(Buffer.from([73,73,42,0]))||b.subarray(0,4).equals(Buffer.from([77,77,0,42]));
}
export async function normalizeAsset(browser:Browser,response:ImageResponse,cfg:CrawlConfig,role:Role){
 const vector=response.mime==='image/svg+xml';const raw=vector?await vectorPng(browser,response.body,cfg):response.body;
 // Reject disguised SVG/PDF or unknown raster formats before conversion.
 if(!isRasterBytes(raw))throw Error('Unsupported raster signature');const raster=sharp(raw,{limitInputPixels:cfg.maxImagePixels,failOn:'error'});const m=await raster.metadata();if(!['png','jpeg','webp','gif','heif','tiff','bmp'].includes(m.format||''))throw Error('Unsupported raster image');
 return {bytes:await raster.rotate().webp(vector||role==='logo'?{lossless:true}:{quality:85}).toBuffer(),method:vector?'svg-raster' as const:'raster' as const};
}
export async function renderedCrop(candidate:Candidate,cfg:CrawlConfig){
 if(!candidate.shot||!candidate.bbox||!['logo','banner'].includes(candidate.role))throw Error('No eligible rendered crop');
 const b=candidate.bbox,m=await sharp(candidate.shot).metadata(),x=Math.max(0,b.x),y=Math.max(0,b.y),w=Math.min(b.width,m.width!-x),h=Math.min(b.height,m.height!-y);if(w<8||h<8||w*h>cfg.maxImagePixels)throw Error('Invalid crop bounds');
 return sharp(await readFile(candidate.shot),{limitInputPixels:cfg.maxImagePixels}).extract({left:x,top:y,width:w,height:h}).webp({lossless:true}).toBuffer();
}
