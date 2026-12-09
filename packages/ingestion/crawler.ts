import {chromium,type Page} from 'playwright';
import sharp from 'sharp';import {createHash} from 'node:crypto';import {mkdir,writeFile} from 'node:fs/promises';import {join} from 'node:path';
import {normalizeUrl,sameSite,startProxy,target} from './network';import {extract} from './extractor';import {palette} from './image-analyzer';
import type {Asset,Brand,CrawlConfig,Manifest,Section,Sitemap,NavLink} from '../../schemas/ingestion.schema';
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const reason=(e:unknown)=>String(e).slice(0,500);
function ranked(o:Record<string,number>){return Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([value,count])=>({value,count}));}
function rgbHex(s:string){const m=/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(s);if(!m||m[4]==='0')return null;return '#'+m.slice(1,4).map(v=>Number(v).toString(16).padStart(2,'0')).join('').toUpperCase();}
async function settle(page:Page,cfg:CrawlConfig){
 await page.waitForLoadState('domcontentloaded');await page.waitForLoadState('networkidle',{timeout:Math.min(3500,cfg.timeoutMs)}).catch(()=>{});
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
 while(queue.length&&attempts<cfg.maxPages){const item=queue.shift()!;attempts++;const id='p'+String(attempts).padStart(3,'0');const page=await context.newPage();const pageWarnings:string[]=[],localSections:Section[]=[],screenshots:Manifest['pages'][number]['screenshots']=[],localAssets=new Set<string>();const runtime:NonNullable<Manifest['pages'][number]['runtime']>=[];const scripts=new Set<string>();const responses=new Map<string,Promise<Buffer|null>>();const imageSources=new Set<string>();let pendingBytes=0;let nav:NavLink[]=[],finalUrl=item.url,title='',html='',renderedHtml='',markdown='',desktop:Awaited<ReturnType<typeof extract>>|undefined;
 page.setDefaultTimeout(cfg.timeoutMs);page.setDefaultNavigationTimeout(cfg.timeoutMs);
 page.on('response',r=>{if(r.ok()&&r.request().resourceType()==='script')scripts.add(r.url());if(r.request().resourceType()!=='image'||!r.ok()||responses.has(r.url())||byUrl.has(r.url())||responses.size>=cfg.maxAssets)return;
 const headers=r.headers(),len=Number(headers['content-length']),mime=headers['content-type']||'';
 if(len>cfg.maxImageBytes||!/^image\/(png|jpeg|webp|gif|avif|bmp|tiff)/i.test(mime)){pageWarnings.push('Unsupported or oversized image: '+r.url().slice(0,200));return;}
 // Read while the response belongs to the current navigation, not after the next page load.
 responses.set(r.url(),r.body().then(body=>{if(body.length>cfg.maxImageBytes||pendingBytes+body.length>cfg.maxAssetTotalBytes)return null;pendingBytes+=body.length;return body;}).catch(()=>null));});
 try{
 for(const width of cfg.viewports){scripts.clear();await page.setViewportSize({width,height:cfg.viewportHeight});const response=await page.goto(item.url,{waitUntil:'domcontentloaded',timeout:cfg.timeoutMs});if(!response||response.status()>=400)throw Error('HTTP '+(response?.status()??'no response'));await settle(page,cfg);
 const stats=await page.evaluate(`(()=>({scriptElements:document.scripts.length,inlineScriptElements:[...document.scripts].filter(s=>!s.src).length,scriptResourceBytes:performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script').reduce((n,r)=>n+(r.encodedBodySize||0),0)}))()` ) as {scriptElements:number,inlineScriptElements:number,scriptResourceBytes:number};runtime.push({viewport:width,loadedScriptUrls:scripts.size,...stats});
 const data=await extract(page,cfg,id,width);for(const u of data.imageUrls){if(u.startsWith('http:')||u.startsWith('https:'))imageSources.add(u);}
 if(!sameSite(initial,normalizeUrl(page.url())))throw Error('Cross-domain navigation blocked');
 if(/^(just a moment|access denied|attention required|verify you are human)/i.test(data.title)||/captcha|challenge-platform/.test(new URL(page.url()).pathname))throw Error('Bot challenge detected');
 if(data.height>cfg.maxHeight||data.height*width>cfg.maxImagePixels)throw Error('Full-page screenshot exceeds configured image limits');
 const dir='screenshots/'+id;await mkdir(join(out,dir),{recursive:true});const file=dir+'/'+width+'.png';const shot=await page.screenshot({path:join(out,file),fullPage:true,animations:'disabled',timeout:cfg.timeoutMs});const m=await sharp(shot).metadata();screenshots.push({viewport:width,width:m.width!,height:m.height!,file});
 for(const s of data.sections){const b=s.bbox;const x=Math.max(0,b.x),y=Math.max(0,b.y),w=Math.min(b.width,m.width!-x),h=Math.min(b.height,m.height!-y);if(w>0&&h>0){const crop='sections/'+s.id+'.png';await sharp(shot).extract({left:x,top:y,width:w,height:h}).png().toFile(join(out,crop));s.crop=crop;}localSections.push(s);}
 if(width===1440){desktop=data;finalUrl=page.url();title=data.title;nav=data.links;html=await response.text();renderedHtml=await page.content();markdown=data.markdown;if(!brand){const pixels=await palette(shot,cfg);const styles=ranked(data.colors);brand={name:title.replace(/[<>]/g,'').slice(0,120)||initial.hostname,colors:[...new Set([...styles.map(x=>rgbHex(x.value)).filter((x):x is string=>!!x),...pixels.map(x=>x.color)])].slice(0,20),fonts:ranked(data.fonts).map(x=>x.value),source:'computed-style+pixels',pixelPalette:pixels,computedColors:styles,computedFonts:ranked(data.fonts),fontSizes:ranked(data.sizes),warnings:['Color and font frequency are measured candidates, not verified brand choices.']};}}
 }
 for(const url of imageSources){if(byUrl.has(url))localAssets.add(byUrl.get(url)!.id);}
 for(const [url,pending] of responses){if(byUrl.has(url)){localAssets.add(byUrl.get(url)!.id);continue;}if(assets.length>=cfg.maxAssets||totalBytes>=cfg.maxAssetTotalBytes){pageWarnings.push('Asset budget reached');break;}
 try{const body=await pending;if(!body)throw Error('Asset response unavailable or exceeded budget');const b=await sharp(body,{limitInputPixels:cfg.maxImagePixels}).rotate().webp({quality:85}).toBuffer();if(totalBytes+b.length>cfg.maxAssetTotalBytes)throw Error('Asset total budget reached');
 const digest=hash(b);let asset=assets.find(a=>a.sha256===digest);if(!asset){const m=await sharp(b).metadata();const file='assets/'+digest+'.webp';await writeFile(join(out,file),b);asset={id:'asset-'+digest.slice(0,20),source:url,file,width:m.width!,height:m.height!,bytes:b.length,sha256:digest};assets.push(asset);totalBytes+=b.length;}byUrl.set(url,asset);localAssets.add(asset.id);
 }catch(e){pageWarnings.push('Image skipped: '+reason(e));}
 }
 if(item.type==='home'&&desktop?.logo){const logo=byUrl.get(desktop.logo);if(logo&&brand)brand.logoAssetId=logo.id;else brand?.warnings?.push('Logo image could not be saved as a supported raster asset.');}
 const folder='pages/'+id;await mkdir(join(out,folder),{recursive:true});await writeFile(join(out,folder,'source.html'),html);await writeFile(join(out,folder,'rendered.html'),renderedHtml);await writeFile(join(out,folder,'content.md'),markdown);
 pages.push({id,url:finalUrl,type:item.type,title,html:folder+'/source.html',renderedHtml:folder+'/rendered.html',imageSources:[...imageSources],runtime,text:folder+'/content.md',screenshots,assetIds:[...localAssets],warnings:[...new Set(pageWarnings)]});sections.push(...localSections);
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
