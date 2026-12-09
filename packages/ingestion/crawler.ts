import {chromium,type Page,type Response} from 'playwright';
import sharp from 'sharp';import {createHash} from 'node:crypto';import {mkdir,writeFile} from 'node:fs/promises';import {join} from 'node:path';
import {normalizeUrl,sameSite,startProxy,target} from './network';import {extract} from './extractor';import {palette} from './image-analyzer';
import {discoverAssets,isImageResponse,readImageResponse,decodeImageData,normalizeAsset,renderedCrop,type Candidate,type ImageResponse} from './brand-assets';
import type {Asset,Brand,CrawlConfig,Manifest,Section,Sitemap,NavLink,AssetObservation} from '../../schemas/ingestion.schema';
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const reason=(e:unknown)=>String(e).slice(0,500);
function ranked(o:Record<string,number>){return Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([value,count])=>({value,count}));}
function rgbHex(s:string){const m=/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(s);if(!m||m[4]==='0')return null;return '#'+m.slice(1,4).map(v=>Number(v).toString(16).padStart(2,'0')).join('').toUpperCase();}
async function settle(page:Page,cfg:CrawlConfig){
 await page.waitForLoadState('domcontentloaded');await page.evaluate(()=>{for(const i of document.querySelectorAll('img[loading=lazy]'))if(i instanceof HTMLImageElement)i.loading='eager';});await page.waitForLoadState('networkidle',{timeout:Math.min(3500,cfg.timeoutMs)}).catch(()=>{});
 for(let i=0;i<cfg.maxScrollSteps;i++){const done=await page.evaluate(()=>{window.scrollBy(0,Math.max(300,innerHeight*.8));return scrollY+innerHeight>=Math.max(document.body.scrollHeight,document.documentElement.scrollHeight)-5;});await page.waitForTimeout(Math.min(150,cfg.settleMs));if(done)break;}
 await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(cfg.settleMs);await page.evaluate(()=>Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,2000))]));
}
export class CrawlBlocked extends Error{constructor(message:string){super(message);this.name='CrawlBlocked';}}
export async function crawl(input:string,out:string,cfg:CrawlConfig,testOrigin?:string){
 const initial=normalizeUrl(input);await target(initial,testOrigin);
 const proxy=await startProxy(cfg,testOrigin);
 let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
 const assets:Asset[]=[],byUrl=new Map<string,Asset>(),warnings:string[]=[],failedPages:Manifest['failedPages']=[],pages:Manifest['pages']=[],sections:Section[]=[],sitePages:Sitemap['pages']=[],edges:Sitemap['edges']=[];
 let brand:Brand|undefined,totalBytes=0;
 await mkdir(join(out,'assets'),{recursive:true});await mkdir(join(out,'sections'),{recursive:true});
 try{
 browser=await chromium.launch({headless:true,proxy:{server:proxy.url},args:['--proxy-bypass-list=<-loopback>','--disable-quic','--disable-background-networking','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
 const context=await browser.newContext({viewport:{width:1440,height:cfg.viewportHeight},serviceWorkers:'block',acceptDownloads:false,ignoreHTTPSErrors:false});
 await context.route('**/*',async route=>{const req=route.request();try{if(!['GET','HEAD'].includes(req.method()))return await route.abort();const u=normalizeUrl(req.url());if(req.isNavigationRequest()&&!sameSite(initial,u))return await route.abort();await route.continue();}catch{await route.abort().catch(()=>{});}});
 await context.routeWebSocket('**/*',ws=>ws.close());
 const queue:{url:string,type:Manifest['pages'][number]['type']}[]=[{url:initial.href,type:'home'}],seen=new Set<string>([initial.href]);let attempts=0;
 while(queue.length&&attempts<cfg.maxPages){const item=queue.shift()!;attempts++;const id='p'+String(attempts).padStart(3,'0');const page=await context.newPage();const pageWarnings:string[]=[],localSections:Section[]=[],screenshots:Manifest['pages'][number]['screenshots']=[],localAssets=new Set<string>();const runtime:NonNullable<Manifest['pages'][number]['runtime']>=[];const scripts=new Set<string>();const responses=new Map<string,Promise<ImageResponse|null>>(),candidates=new Map<string,Candidate>();const assetObservations:AssetObservation[]=[];let requested:string|undefined,requestedResponse:Promise<ImageResponse|null>|undefined,payloadChars=0;const imageSources=new Set<string>();let pendingBytes=0;let nav:NavLink[]=[],finalUrl=item.url,title='',html='',renderedHtml='',markdown='';
 page.setDefaultTimeout(cfg.timeoutMs);page.setDefaultNavigationTimeout(cfg.timeoutMs);
 page.on('response',r=>{
 if(r.ok()&&r.request().resourceType()==='script')scripts.add(r.url());if(!isImageResponse(r))return;
 if(requested===r.url()){requestedResponse=readImageResponse(r,cfg);return;}
 if(responses.has(r.url())||byUrl.has(r.url())||responses.size>=Math.min(2000,cfg.maxAssets*3))return;
 responses.set(r.url(),readImageResponse(r,cfg).then(result=>{if(!result||pendingBytes+result.body.length>cfg.maxAssetTotalBytes)return null;pendingBytes+=result.body.length;return result;}));});
 async function retryImage(url:string){
 requested=url;requestedResponse=undefined;
 try{
 await page.evaluate(async({url,timeout})=>{await new Promise<void>(resolve=>{const i=new Image(),t=setTimeout(resolve,timeout);i.onload=i.onerror=()=>{clearTimeout(t);resolve();};i.src=url;});},{url,timeout:Math.min(cfg.timeoutMs,3000)});
 const response=requestedResponse?await requestedResponse:null;if(response)return response;
 // An already-decoded responsive image can be served from the document image cache
 // without a new network response. Re-fetch with the browser's normal CORS and proxy,
 // streaming within the same image/timeout budget. No direct Node network or bot bypass.
 const fallback=await page.evaluate(async({url,limit,timeout})=>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{const r=await fetch(url,{method:'GET',cache:'reload',credentials:'same-origin',signal:controller.signal});
 if(!r.ok||!r.body||Number(r.headers.get('content-length'))>limit)return null;
 const mime=(r.headers.get('content-type')||'').split(';')[0].toLowerCase();if(!/^image\/(?:png|jpeg|webp|gif|avif|bmp|tiff|svg\+xml)$/.test(mime))return null;
 const reader=r.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();return null;}chunks.push(value);}
 const all=new Uint8Array(size);let offset=0;for(const part of chunks){all.set(part,offset);offset+=part.length;}
 const pieces:string[]=[];for(let i=0;i<all.length;i+=16384)pieces.push(String.fromCharCode(...all.subarray(i,i+16384)));return {mime,base64:btoa(pieces.join(''))};
 }catch{return null;}finally{clearTimeout(timer);controller.abort();}
 },{url,limit:cfg.maxImageBytes,timeout:Math.min(cfg.timeoutMs,5000)}).catch(()=>null);
 if(!fallback)return null;const body=Buffer.from(fallback.base64,'base64');return body.length&&body.length<=cfg.maxImageBytes?{body,mime:fallback.mime}:null;
 }finally{requested=undefined;requestedResponse=undefined;}
}

 try{
 for(const width of cfg.viewports){scripts.clear();await page.setViewportSize({width,height:cfg.viewportHeight});const response=await page.goto(item.url,{waitUntil:'domcontentloaded',timeout:cfg.timeoutMs});if(!response||response.status()>=400)throw Error('HTTP '+(response?.status()??'no response'));await settle(page,cfg);
 const stats=await page.evaluate(`(()=>({scriptElements:document.scripts.length,inlineScriptElements:[...document.scripts].filter(s=>!s.src).length,scriptResourceBytes:performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script').reduce((n,r)=>n+(r.encodedBodySize||0),0)}))()` ) as {scriptElements:number,inlineScriptElements:number,scriptResourceBytes:number};runtime.push({viewport:width,loadedScriptUrls:scripts.size,...stats});
 const data=await extract(page,cfg,id,width);for(const u of data.imageUrls){if(u.startsWith('http:')||u.startsWith('https:'))imageSources.add(u);}
 if(!sameSite(initial,normalizeUrl(page.url())))throw Error('Cross-domain navigation blocked');
 if(/^(just a moment|access denied|attention required|verify you are human)/i.test(data.title)||/captcha|challenge-platform/.test(new URL(page.url()).pathname))throw Error('Bot challenge detected');
 if(data.height>cfg.maxHeight||data.height*width>cfg.maxImagePixels)throw Error('Full-page screenshot exceeds configured image limits');
 const dir='screenshots/'+id;await mkdir(join(out,dir),{recursive:true});const file=dir+'/'+width+'.png';const shot=await page.screenshot({path:join(out,file),fullPage:true,animations:'disabled',timeout:cfg.timeoutMs});const m=await sharp(shot).metadata();screenshots.push({viewport:width,width:m.width!,height:m.height!,file});
 for(const candidate of await discoverAssets(page,cfg,width,join(out,file),id)){const old=candidates.get(candidate.source);if(old){const ids=[...new Set([...(old.sourceSectionIds??[]),...(candidate.sourceSectionIds??[])])].slice(0,600);old.sourceSectionIds=ids;candidate.sourceSectionIds=ids;if(old.priority>=candidate.priority)continue;}const length=candidate.payload?.length||0;if(payloadChars-(old?.payload?.length||0)+length>cfg.maxAssetTotalBytes*1.5){pageWarnings.push('Inline/data asset budget reached');continue;}if(!old&&candidates.size>=Math.min(cfg.maxAssets*6,3000)){pageWarnings.push('Asset discovery budget reached');continue;}payloadChars+=length-(old?.payload?.length||0);candidates.set(candidate.source,candidate);if(!candidate.payload)imageSources.add(candidate.source);}
 for(const s of data.sections){const b=s.bbox;const x=Math.max(0,b.x),y=Math.max(0,b.y),w=Math.min(b.width,m.width!-x),h=Math.min(b.height,m.height!-y);if(w>0&&h>0){const crop='sections/'+s.id+'.png';await sharp(shot).extract({left:x,top:y,width:w,height:h}).png().toFile(join(out,crop));s.crop=crop;}localSections.push(s);}
 // Drain in-flight image bodies before the next navigation invalidates the response.
 await Promise.race([Promise.all([...responses.values()]),page.waitForTimeout(Math.min(cfg.timeoutMs,3500))]);
 if(width===1440){finalUrl=page.url();title=data.title;nav=data.links;html=await response.text();renderedHtml=await page.content();markdown=data.markdown;if(!brand){const pixels=await palette(shot,cfg);const styles=ranked(data.colors);brand={name:title.replace(/[<>]/g,'').slice(0,120)||initial.hostname,colors:[...new Set([...styles.map(x=>rgbHex(x.value)).filter((x):x is string=>!!x),...pixels.map(x=>x.color)])].slice(0,20),fonts:ranked(data.fonts).map(x=>x.value),source:'computed-style+pixels',pixelPalette:pixels,computedColors:styles,computedFonts:ranked(data.fonts),fontSizes:ranked(data.sizes),warnings:['Color and font frequency are measured candidates, not verified brand choices.']};}}
 }
 // Prioritize logo/banner candidates, then other observed images, then network-only responses.
 for(const url of imageSources)if(!candidates.has(url)&&url.length<=8192&&candidates.size<3500)candidates.set(url,{source:url,kind:'img',role:'image',priority:40,alt:''});
 for(const url of responses.keys())if(!candidates.has(url)&&url.length<=8192&&candidates.size<3500)candidates.set(url,{source:url,kind:'network',role:'image',priority:20,alt:''});
 let retries=0;const logoCandidates:{id:string,priority:number}[]=[];
 for(const candidate of [...candidates.values()].sort((a,b)=>b.priority-a.priority)){
 const {source,kind,role,placement,bannerScore,viewport,bbox,alt}=candidate;const sourceSectionIds=candidate.sourceSectionIds?.filter(id=>localSections.some(s=>s.id===id));const obs:AssetObservation={source,kind,role,placement,bannerScore,sourceSectionIds,viewport,bbox,alt,status:'skipped'};
 try{
 let asset=byUrl.get(source);let method:AssetObservation['method']='reused';
 if(!asset){if(assets.length>=cfg.maxAssets||totalBytes>=cfg.maxAssetTotalBytes)throw Error('Asset budget reached');
 let result:ImageResponse|null=null;let bytes:Buffer;
 try{if(candidate.payload)result=kind==='inline-svg'?{body:Buffer.from(candidate.payload),mime:'image/svg+xml'}:decodeImageData(candidate.payload,cfg);else result=await responses.get(source)||null;
 if(!result&&!candidate.payload&&kind!=='network'&&retries<Math.min(cfg.maxAssets,40)){retries++;result=await retryImage(source);}
 if(!result)throw Error('Image response unavailable');const normalized=await normalizeAsset(browser!,result,cfg,role);bytes=normalized.bytes;method=candidate.payload&&kind!=='inline-svg'&&normalized.method==='raster'?'data-raster':normalized.method;
 }catch(e){if(kind!=='inline-svg')throw e;bytes=await renderedCrop(candidate,cfg);method='rendered-crop';pageWarnings.push('Inline SVG used rendered crop; background may be included.');}
 if(bytes.length>cfg.maxImageBytes||totalBytes+bytes.length>cfg.maxAssetTotalBytes)throw Error('Asset byte budget reached');
 const digest=hash(bytes);asset=assets.find(a=>a.sha256===digest);if(!asset){const m=await sharp(bytes).metadata();const file='assets/'+digest+'.webp';await writeFile(join(out,file),bytes);asset={id:'asset-'+digest.slice(0,20),source,file,width:m.width!,height:m.height!,bytes:bytes.length,sha256:digest};assets.push(asset);totalBytes+=bytes.length;}byUrl.set(source,asset);}
 localAssets.add(asset.id);obs.status='captured';obs.assetId=asset.id;obs.method=method;if(role==='logo')logoCandidates.push({id:asset.id,priority:candidate.priority});
 }catch(e){obs.reason=reason(e);if(role==='logo'||role==='banner')pageWarnings.push('Brand '+role+' skipped: '+source.slice(0,200)+' — '+obs.reason);}
 assetObservations.push(obs);
 }
 if(item.type==='home'&&brand){const logo=logoCandidates.sort((a,b)=>b.priority-a.priority)[0];if(logo)brand.logoAssetId=logo.id;else brand.warnings?.push('No usable logo candidate captured; manual logo confirmation/upload required.');}
 const folder='pages/'+id;await mkdir(join(out,folder),{recursive:true});await writeFile(join(out,folder,'source.html'),html);await writeFile(join(out,folder,'rendered.html'),renderedHtml);await writeFile(join(out,folder,'content.md'),markdown);
 pages.push({id,url:finalUrl,type:item.type,title,html:folder+'/source.html',renderedHtml:folder+'/rendered.html',imageSources:[...imageSources],runtime,assetObservations,text:folder+'/content.md',screenshots,assetIds:[...localAssets],warnings:[...new Set(pageWarnings)]});sections.push(...localSections);
 const internal=nav.filter(l=>{try{return sameSite(initial,normalizeUrl(l.url));}catch{return false;}});sitePages.push({id,url:finalUrl,links:internal});
 const priority={primary:0,secondary:1,footer:2,content:3};for(const link of internal.sort((a,b)=>priority[a.location]-priority[b.location])){const u=normalizeUrl(link.url);if(/\.(pdf|zip|jpg|png|webp|mp4|docx?)$/i.test(u.pathname)||/(?:^|\/)(login|logout|signin|signout|register|cart|checkout|account|admin|wp-admin)(?:\/|$)/i.test(u.pathname))continue;u.search='';edges.push({from:finalUrl,to:u.href,location:link.location});if(!seen.has(u.href)&&seen.size<cfg.maxLinks){seen.add(u.href);queue.push({url:u.href,type:link.location});}}
 }catch(e){failedPages.push({url:item.url,reason:reason(e)});if(item.type==='home')throw new CrawlBlocked('Homepage not captured: '+reason(e)+'. Supply screenshot via --input.');}finally{await page.close();}
 }
 if(queue.length)warnings.push('Page limit reached; remaining discovered links were not crawled.');
 if(!brand||!pages.length)throw new CrawlBlocked('No usable page captured. Supply screenshot via --input.');
 if(failedPages.length)warnings.push('Some pages could not be captured.');
 return {pages,sections,brand,assets,sitemap:{schemaVersion:'1.0' as const,source:initial.href,pages:sitePages,edges},warnings,failedPages};
 }finally{await browser?.close();await proxy.close();}
}
