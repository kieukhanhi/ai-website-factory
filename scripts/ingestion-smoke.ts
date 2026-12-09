import {mkdir,writeFile,readFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {ingest} from '../packages/ingestion';
import {root} from '../packages/shared/load';
import {crawlerConfigSchema,manifestSchema,sitemapSchema} from '../schemas/ingestion.schema';
import {brandSchema} from '../schemas/brand.schema';
import {sectionsSchema} from '../schemas/sections.schema';
import config from '../config/crawler.json';
const dir=resolve(root,'.gd2-smoke');await mkdir(dir,{recursive:true});
const targets=[{client:'standards',url:'https://www.w3.org/',industry:'standards',maxPages:2},{client:'parks',url:'https://www.nps.gov/',industry:'tourism',maxPages:1},{client:'science',url:'https://www.nasa.gov/',industry:'science',maxPages:1}];
const reports:Record<string,unknown>[]=[];
const read=(dir:string,file:string)=>readFile(join(dir,file),'utf8').then(x=>JSON.parse(x));
for(const t of targets){try{
 const r=await ingest({root:dir,client:t.client,input:t.url,config:crawlerConfigSchema.parse({...config,maxPages:t.maxPages,timeoutMs:30000,maxScrollSteps:12}),refresh:true});
 const m=manifestSchema.parse(await read(r.directory,'manifest.json')),b=brandSchema.parse(await read(r.directory,'brand.json')),s=sectionsSchema.parse(await read(r.directory,'sections.json')),site=sitemapSchema.parse(await read(r.directory,'sitemap.json'));
 assert.equal(m.status,'success');assert.equal(m.pages.length,t.maxPages);assert(b.computedColors?.length);assert(b.computedFonts?.length);assert(b.pixelPalette?.length);assert(s.length>0);
 let files=4;const pageReports=[];
 for(const p of m.pages){
  assert.deepEqual(p.screenshots.map(x=>x.viewport),[1440,768,390]);assert.deepEqual(p.runtime?.map(x=>x.viewport),[1440,768,390]);
  for(const path of [p.html,p.renderedHtml,p.text]){assert(path);assert((await stat(join(r.directory,path))).size>0);files++;}
  for(const shot of p.screenshots){const metadata=await sharp(join(r.directory,shot.file)).metadata();assert.equal(metadata.width,shot.width);assert.equal(metadata.height,shot.height);assert.equal(shot.width,shot.viewport);files++;}
  assert(s.some(x=>x.pageId===p.id&&x.viewport===1440));assert(site.pages.some(x=>x.id===p.id));pageReports.push({id:p.id,type:p.type,url:p.url,screenshots:p.screenshots.map(x=>({viewport:x.viewport,width:x.width,height:x.height})),runtime:p.runtime,assetCount:p.assetIds.length,warnings:p.warnings});
 }
 for(const item of m.assets){const bytes=await readFile(join(r.directory,item.file));assert.equal(bytes.length,item.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);files++;}
 for(const item of s)if(item.crop){assert((await stat(join(r.directory,item.crop))).size>0);files++;}
 const runtime=m.pages[0].runtime!.find(x=>x.viewport===1440)!;
 reports.push({...t,status:'success',pages:m.pages.length,pageReports,filesChecked:files,sections:s.length,assets:m.assets.length,colors:b.colors,fonts:b.fonts,computedColors:b.computedColors,computedFonts:b.computedFonts,pixelPalette:b.pixelPalette,desktopScriptRich:runtime.loadedScriptUrls>=10||runtime.scriptResourceBytes>=500000,warnings:[...m.warnings,...(b.warnings||[])]});
 }catch(e){reports.push({...t,status:'failed',reason:String(e)});}
}
const scriptRich=reports.some(x=>x.status==='success'&&x.desktopScriptRich===true);
const summary={criteria:{desktopScriptRich:'At least 10 distinct successful external script URLs OR 500000 observable encoded script bytes at desktop; proxy metric, not proof of JS dependency. Resource timing cross-origin bytes can be zero.'},scriptRich,sites:reports};
await writeFile(join(dir,'summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));if(reports.some(x=>x.status!=='success')||!scriptRich)process.exitCode=1;
