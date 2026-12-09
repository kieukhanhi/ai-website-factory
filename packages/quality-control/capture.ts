import {chromium} from 'playwright';import {createServer} from 'node:http';import {readFile,realpath,stat,mkdir} from 'node:fs/promises';import {join,resolve,sep,extname} from 'node:path';import sharp from 'sharp';import type {Page} from '../../schemas/page.schema';import config from '../../config/quality.json';import {renderedImageSchema,type RenderedImage} from '../../schemas/brand-qc.schema';
export type SectionMeasure={id:string,type:string,variant:string,x:number,y:number,width:number,height:number,text:string,crop:string|null};
export type Capture={route:string,viewport:number,width:number,height:number,overflow:number,brokenImages:number,missingAlt:number,brokenLinks:number,errors:string[],noindex:boolean,headingCount:number,contrastPass:number,contrastSamples:number,fontCount:number,sections:SectionMeasure[],text:string,screenshot:string,images?:RenderedImage[]};
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.avif':'image/avif'};
export async function capture(build:string,pages:Page[],out:string,extraWidth?:number):Promise<Capture[]>{
 await mkdir(out,{recursive:true});const root=await realpath(build);const server=createServer(async(req,res)=>{try{const u=new URL(req.url||'/','http://localhost');let p=resolve(root,'.'+decodeURIComponent(u.pathname));if(p!==root&&!p.startsWith(root+sep))throw Error('path');if((await stat(p)).isDirectory())p=join(p,'index.html');p=await realpath(p);if(!p.startsWith(root+sep))throw Error('path');const b=await readFile(p);res.writeHead(200,{'Content-Type':mime[extname(p)]||'application/octet-stream'});res.end(b);}catch{res.writeHead(404).end();}});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();if(!addr||typeof addr==='string')throw Error('QC server');const origin='http://127.0.0.1:'+addr.port;let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;const result:Capture[]=[];
 try{browser=await chromium.launch();const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());const tab=await context.newPage();tab.setDefaultTimeout(config.timeoutMs);
 for(const p of pages)for(const viewport of [...new Set([...config.viewports,...(extraWidth?[extraWidth]:[])])]){
 const errors:string[]=[];const onError=(e:Error)=>errors.push(e.message.slice(0,300));tab.on('pageerror',onError);try{await tab.setViewportSize({width:viewport,height:config.viewportHeight});const resp=await tab.goto(origin+p.route,{waitUntil:'load',timeout:config.timeoutMs});if(!resp?.ok())throw Error('Demo HTTP '+resp?.status());
 await tab.evaluate("Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode().catch(()=>{})}))");await tab.evaluate('document.fonts.ready');
 const d=await tab.evaluate(`(()=>{
 const rgb=s=>{const m=s.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?)(?:,\\s*([\\d.]+))?\\)/);return m?[+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]:null};
 const lum=c=>c.slice(0,3).map(v=>v/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
 let samples=0,passed=0;const fonts=new Set();
 for(const e of [...document.querySelectorAll('h1,h2,h3,p,a,li,button')].filter(visible).slice(0,500)){if(!e.textContent.trim())continue;const s=getComputedStyle(e);fonts.add(s.fontFamily);const fg=rgb(s.color);let bg=null,unknown=false;for(let x=e;x;x=x.parentElement){const cs=getComputedStyle(x);if(cs.backgroundImage!=='none'){unknown=true;break;}const c=rgb(cs.backgroundColor);if(c&&c[3]>0&&c[3]<1){unknown=true;break;}if(c&&c[3]===1){bg=c;break;}}if(unknown||!fg||fg[3]!==1)continue;bg=bg||[255,255,255,1];const l=[lum(fg),lum(bg)].sort((a,b)=>b-a);const ratio=(l[0]+.05)/(l[1]+.05);const big=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&parseInt(s.fontWeight)>=700);samples++;if(ratio>=(big?3:4.5))passed++;}
 const sections=[...document.querySelectorAll('[data-section]')].map(e=>{const r=e.getBoundingClientRect();return {id:e.id,type:e.dataset.section,variant:e.dataset.variant,x:Math.round(r.x+scrollX),y:Math.round(r.y+scrollY),width:Math.round(r.width),height:Math.round(r.height),text:e.innerText}});
 const links=[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'));return {height:Math.max(document.body.scrollHeight,document.documentElement.scrollHeight),width:innerWidth,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),brokenImages:[...document.images].filter(i=>!i.complete||i.naturalWidth===0).length,missingAlt:[...document.images].filter(i=>!i.hasAttribute('alt')).length,brokenLinks:links.filter(h=>h.startsWith('#')&&!document.getElementById(h.slice(1))).length,internalLinks:links.filter(h=>h.startsWith('/')&&!h.startsWith('//')),noindex:document.querySelector('meta[name="robots"]')?.content.includes('noindex')||false,headingCount:document.querySelectorAll('h1').length,contrastPass:passed,contrastSamples:samples,fontCount:fonts.size,sections,text:document.body.innerText};
 })()`) as Omit<Capture,'route'|'viewport'|'screenshot'|'errors'|'sections'>&{sections:Omit<SectionMeasure,'crop'>[],internalLinks:string[]};
 const routes=new Set(pages.map(p=>p.route));d.brokenLinks+=d.internalLinks.filter(h=>!routes.has(h)).length;if(d.height>config.maxPageHeight||d.height*viewport>config.maxImagePixels)throw Error('QC screenshot exceeds limits');
 
 // Measure each decoded image in its own section, including offscreen slides after
 // scrolling their container. Restore scroll before taking the original screenshot.
 const images=renderedImageSchema.array().parse(await tab.evaluate(`(()=>{
 const list=[];const originalX=scrollX,originalY=scrollY;const scrolls=new Map();
 for(const i of document.images){const section=i.closest('[data-section]'),slider=i.closest('.brand-slider');
 if(slider){if(!scrolls.has(slider))scrolls.set(slider,slider.scrollLeft);i.scrollIntoView({block:'nearest',inline:'center',behavior:'instant'});}
 const r=i.getBoundingClientRect(),s=getComputedStyle(i);let visible=r.width>0&&r.height>0,altered=false;
 let left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=r.top,bottom=r.bottom;
 for(let e=i;e;e=e.parentElement){const cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility!=='visible'||Number(cs.opacity)<0.99||cs.contentVisibility==='hidden')visible=false;
 if(cs.filter!=='none'||cs.clipPath!=='none'||cs.transform!=='none'||cs.mixBlendMode!=='normal'||cs.maskImage&&cs.maskImage!=='none')altered=true;
 if(e!==i&&e!==document.documentElement&&e!==document.body){const b=e.getBoundingClientRect();
 if(['hidden','clip','auto','scroll'].includes(cs.overflowX)){left=Math.max(left,b.left+e.clientLeft);right=Math.min(right,b.left+e.clientLeft+e.clientWidth);}
 if(['hidden','clip','auto','scroll'].includes(cs.overflowY)){top=Math.max(top,b.top+e.clientTop);bottom=Math.min(bottom,b.top+e.clientTop+e.clientHeight);}}
 }
 const area=r.width*r.height,visibleRatio=visible&&area>0?Math.max(0,Math.min(1,Math.max(0,right-left)*Math.max(0,bottom-top)/area)):0;
 let src='';try{const u=new URL(i.currentSrc||i.src,location.href);src=u.origin===location.origin?u.pathname:u.href.slice(0,2048);}catch{}
 list.push({sectionId:section?.id||'',src,alt:(i.getAttribute('alt')||'').slice(0,1000),logo:i.hasAttribute('data-brand-logo'),loaded:i.complete&&i.naturalWidth>0&&i.naturalHeight>0,naturalWidth:i.naturalWidth,naturalHeight:i.naturalHeight,width:r.width,height:r.height,visibleRatio,altered,fit:s.objectFit,slider:!!slider,sliderAccessible:!slider||(slider.tabIndex>=0&&['auto','scroll'].includes(getComputedStyle(slider).overflowX))});
 }
 for(const [e,x] of scrolls)e.scrollTo({left:x,behavior:'instant'});window.scrollTo({left:originalX,top:originalY,behavior:'instant'});return list;
 })()`));

 const stem=(p.route==='/'?'home':p.route.replaceAll('/',''))+'-'+viewport;const screenshot=join(out,stem+'.png');const shot=await tab.screenshot({path:screenshot,fullPage:true,animations:'disabled'});const meta=await sharp(shot).metadata();const sections:SectionMeasure[]=[];
 for(const s of d.sections){const left=Math.max(0,s.x),top=Math.max(0,s.y),width=Math.min(s.width,meta.width!-left),height=Math.min(s.height,meta.height!-top);let crop:string|null=null;if(width>0&&height>0){crop=join(out,stem+'-'+s.id+'.png');await sharp(shot).extract({left,top,width,height}).png().toFile(crop);}sections.push({...s,crop});}
 result.push({...d,sections,route:p.route,viewport,screenshot,errors,images});}finally{tab.off('pageerror',onError);}
 }return result;}finally{await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
}
