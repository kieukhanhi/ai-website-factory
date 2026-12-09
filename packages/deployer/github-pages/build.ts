import {readdir,readFile,lstat} from 'node:fs/promises';import {join,relative,resolve} from 'node:path';import {createHash} from 'node:crypto';import type {PagesConfig} from './config';
export type Files=Map<string,Buffer>;
export const sha256=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
export function blobSha(bytes:Buffer){return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');}
export function revision(files:Files){const hash=createHash('sha256');for(const [name,b] of [...files].sort(([a],[b])=>a.localeCompare(b))){hash.update(name+'\0'+sha256(b)+'\n');}return hash.digest('hex');}
const allowed=/^(?:index\.html|p[0-9]{3}\/index\.html|_astro\/[A-Za-z0-9_.-]+\.(?:css|js|mjs|png|jpg|jpeg|webp|svg|woff2?|avif)|images\/[A-Za-z0-9_.-]+\.(?:png|jpg|jpeg|webp|svg|avif|gif))$/;
export function hasNoindex(html:string){return [...html.matchAll(/<meta\b[^>]*>/gi)].some(x=>/\bname=["']robots["']/i.test(x[0])&&/\bcontent=["'][^"']*\bnoindex\b/i.test(x[0]));}
export async function collectBuild(dir:string,base:string,cfg:PagesConfig):Promise<Files>{
 const root=resolve(dir),files:Files=new Map();let total=0;
 if(!(await lstat(root)).isDirectory()||(await lstat(root)).isSymbolicLink())throw Error('Build root must be a real directory');
 async function walk(folder:string){for(const e of await readdir(folder,{withFileTypes:true})){const full=join(folder,e.name),name=relative(root,full).replace(/\\/g,'/');if(e.isSymbolicLink())throw Error('Symlink forbidden: '+name);if(e.isDirectory()){await walk(full);continue;}if(!e.isFile()||!allowed.test(name))throw Error('Unexpected build file: '+name);
 const size=(await lstat(full)).size;if(size>cfg.maxFileBytes||total+size>cfg.maxBuildBytes||files.size>=cfg.maxFiles)throw Error('Build exceeds configured limits');const b=await readFile(full);total+=b.length;files.set(name,b);
 if(name.endsWith('.html')){const html=b.toString('utf8');if(!hasNoindex(html))throw Error('Missing noindex: '+name);
 for(const m of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)){const v=m[1];if(v.startsWith('/')&&!v.startsWith(base))throw Error('Wrong base URL in '+name+': '+v);}
 }
 }}await walk(root);if(!files.has('index.html'))throw Error('Missing index.html');return files;
}
