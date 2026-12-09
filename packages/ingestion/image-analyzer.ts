import sharp from 'sharp';import {mkdir,writeFile} from 'node:fs/promises';import {join} from 'node:path';
import type {CrawlConfig,Section,Brand,Manifest} from '../../schemas/ingestion.schema';
const hex=(r:number,g:number,b:number)=>'#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
export async function palette(buffer:Buffer,cfg:CrawlConfig){
 const {data}=await sharp(buffer,{limitInputPixels:cfg.maxImagePixels}).flatten({background:'#ffffff'}).removeAlpha().toColourspace('srgb').resize({width:256,height:256,fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true});
 const bins=new Map<number,{color:string,count:number}>();for(let i=0;i<data.length;i+=3){const key=((data[i]>>4)<<8)|((data[i+1]>>4)<<4)|(data[i+2]>>4);const v=bins.get(key);if(v)v.count++;else bins.set(key,{color:hex(data[i],data[i+1],data[i+2]),count:1});}
 return [...bins.values()].sort((a,b)=>b.count-a.count).slice(0,10).map(v=>({color:v.color,share:Number((v.count/(data.length/3)).toFixed(4))}));
}
export async function detectBands(buffer:Buffer,cfg:CrawlConfig){
 const {data,info}=await sharp(buffer,{limitInputPixels:cfg.maxImagePixels}).flatten({background:'#fff'}).removeAlpha().toColourspace('srgb').resize({width:96,withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true});
 const {width:w,height:h}=info;const rows:{rgb:number[],flat:number}[]=[];
 for(let y=0;y<h;y++){let r=0,g=0,b=0,flat=0;for(let x=0;x<w;x++){const i=(y*w+x)*3;r+=data[i];g+=data[i+1];b+=data[i+2];}
 r/=w;g/=w;b/=w;for(let x=0;x<w;x++){const i=(y*w+x)*3;if(Math.abs(data[i]-r)+Math.abs(data[i+1]-g)+Math.abs(data[i+2]-b)<36)flat++;}rows.push({rgb:[r,g,b],flat:flat/w});}
 const cuts=[0];const min=Math.max(8,Math.round(w*.10));let gap=0;
 for(let y=3;y<h-3;y++){const before=rows[y-3],after=rows[y+3];const delta=before.rgb.reduce((s,n,i)=>s+Math.abs(n-after.rgb[i]),0);
 gap=rows[y].flat>.96?gap+1:0;
 if(y-cuts[cuts.length-1]>=min&&h-y>=min&&(delta>105||(gap===Math.max(3,Math.round(w*.035))&&y-cuts[cuts.length-1]>w*.55))){cuts.push(y);if(cuts.length>=cfg.maxSections)break;}}
 cuts.push(h);return {cuts,height:h};
}
export async function ingestImage(buffer:Buffer,name:string,out:string,cfg:CrawlConfig):Promise<{pages:Manifest['pages'],sections:Section[],brand:Brand,assets:Manifest['assets']}>{
 const png=await sharp(buffer,{limitInputPixels:cfg.maxImagePixels,failOn:'error'}).rotate().flatten({background:'#fff'}).png().toBuffer();
 const meta=await sharp(png).metadata();const width=meta.width!,height=meta.height!;if(height>cfg.maxHeight)throw Error('Screenshot exceeds configured maxHeight');
 await mkdir(join(out,'screenshots/p001'),{recursive:true});await mkdir(join(out,'sections'),{recursive:true});const file='screenshots/p001/reference.png';await writeFile(join(out,file),png);
 const colors=await palette(png,cfg),{cuts,height:sampleH}=await detectBands(png,cfg);const sections:Section[]=[];
 for(let i=0;i<cuts.length-1;i++){const y=Math.round(cuts[i]*height/sampleH),end=Math.round(cuts[i+1]*height/sampleH);if(end<=y)continue;const crop='sections/p001-'+(i+1)+'.png';const part=await sharp(png).extract({left:0,top:y,width,height:end-y}).png().toBuffer();await writeFile(join(out,crop),part);sections.push({id:'p001-s'+(i+1),pageId:'p001',viewport:width,source:'pixels',tag:'unknown',bbox:{x:0,y,width,height:end-y},background:(await palette(part,cfg))[0]?.color??null,text:null,images:null,buttons:null,links:null,fontFamily:null,fontSize:null,crop});}
 const warnings=['Section boundaries are pixel heuristics; DOM, font and text are unknown.','Pixel colors represent the screenshot, not verified brand tokens.'];
 return {pages:[{id:'p001',url:null,type:'reference-image',title:name,html:null,text:null,screenshots:[{viewport:width,width,height,file}],assetIds:[],warnings}],sections,brand:{name:name.slice(0,120).replace(/[<>]/g,'')||'Screenshot',colors:colors.map(c=>c.color),fonts:[],source:'pixels',pixelPalette:colors,warnings},assets:[]};
}
