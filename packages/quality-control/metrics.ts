import sharp from 'sharp';import pixelmatch from 'pixelmatch';
export const clamp=(n:number)=>Math.max(0,Math.min(100,n));
const avg=(a:number[])=>a.length?a.reduce((n,v)=>n+v,0)/a.length:0;
export const mean=avg;
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const lin=(x:number)=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
function lab(hex:string){const [r,g,b]=rgb(hex).map(lin),x=(.4124564*r+.3575761*g+.1804375*b)/.95047,y=.2126729*r+.7151522*g+.072175*b,z=(.0193339*r+.119192*g+.9503041*b)/1.08883;const f=(n:number)=>n>216/24389?Math.cbrt(n):(24389/27*n+16)/116;return [116*f(y)-16,500*(f(x)-f(y)),200*(f(y)-f(z))];}
export function deltaE(a:string,b:string){const x=lab(a),y=lab(b);return Math.hypot(...x.map((v,i)=>v-y[i]));}
export function paletteDistance(a:{color:string,share:number}[],b:{color:string,share:number}[]){const sum=a.reduce((n,x)=>n+x.share,0);return sum&&b.length?a.reduce((n,x)=>n+x.share*Math.min(...b.map(y=>deltaE(x.color,y.color))),0)/sum:100;}
export function ssim(a:Buffer,b:Buffer,w:number,h:number){
 const scores:number[]=[];for(let y=0;y<h;y+=8)for(let x=0;x<w;x+=8){const aa:number[]=[],bb:number[]=[];for(let yy=y;yy<Math.min(y+8,h);yy++)for(let xx=x;xx<Math.min(x+8,w);xx++){const i=(yy*w+xx)*4;aa.push(.2126*a[i]+.7152*a[i+1]+.0722*a[i+2]);bb.push(.2126*b[i]+.7152*b[i+1]+.0722*b[i+2]);}const ma=avg(aa),mb=avg(bb),n=aa.length,va=aa.reduce((s,v)=>s+(v-ma)**2,0)/Math.max(1,n-1),vb=bb.reduce((s,v)=>s+(v-mb)**2,0)/Math.max(1,n-1),cov=aa.reduce((s,v,i)=>s+(v-ma)*(bb[i]-mb),0)/Math.max(1,n-1);scores.push(((2*ma*mb+6.5025)*(2*cov+58.5225))/((ma*ma+mb*mb+6.5025)*(va+vb+58.5225)));}return Math.max(0,Math.min(1,avg(scores)));
}
export async function compareImages(a:Buffer|string,b:Buffer|string,w=256,h=128,threshold=.1){
 const normalize=(x:Buffer|string)=>sharp(x,{limitInputPixels:40000000}).flatten({background:'#fff'}).resize(w,h,{fit:'fill'}).toColourspace('srgb').ensureAlpha().raw().toBuffer();
 const [aa,bb]=await Promise.all([normalize(a),normalize(b)]);const mismatch=pixelmatch(aa,bb,undefined,w,h,{threshold,includeAA:false})/(w*h);return {pixelMismatch:mismatch,ssim:ssim(aa,bb,w,h)};
}
const words=(s:string)=>new Set(s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]);
export function contentRecall(reference:string,demo:string){const r=words(reference),d=words(demo);return r.size?100*[...r].filter(x=>d.has(x)).length/r.size:null;}
export function ratioSimilarity(a:number,b:number){return a>0&&b>0?100*Math.min(a/b,b/a):0;}
