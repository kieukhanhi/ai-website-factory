import {sectionImages} from '../../schemas/section-images';
import {readFileSync,existsSync,readdirSync} from 'node:fs';import {resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {pageSchema,type Page} from '../../schemas/page.schema';import {tokensSchema} from '../../schemas/tokens.schema';import {slug,variantId} from '../../schemas/primitives';import {presetSchema,type Preset} from '../../schemas/preset.schema';
export const root=process.env.FACTORY_ROOT ? resolve(process.env.FACTORY_ROOT) : fileURLToPath(new URL('../../',import.meta.url));
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8')) as unknown;
export function loadPages(client:string,variant:string):Page[]{
 const c=slug.parse(client),v=variantId.parse(variant),dir=process.env.FACTORY_RECIPE_DIR?resolve(process.env.FACTORY_RECIPE_DIR,v):resolve(root,'clients',c,'variants',v);
 const extra=resolve(dir,'pages');const files=[resolve(dir,'page.json'),...(existsSync(extra)?readdirSync(extra).filter(x=>/^p[0-9]{3}\.json$/.test(x)).sort().map(x=>resolve(extra,x)):[])];
 const pages=files.map(file=>pageSchema.parse(read(file))),seen=new Set<string>(),ids=new Set<string>();
 for(const p of pages){if(p.client!==c||p.variant!==v||p.preset!==pages[0].preset||seen.has(p.route))throw Error('Page identity, preset or route conflict');seen.add(p.route);
 for(const s of p.sections){if(ids.has(s.id))throw Error('Duplicate section ID across routes');ids.add(s.id);for(const {image} of sectionImages(s)){const src=image.src;if(!existsSync(resolve(root,'apps/renderer/public',src))&&!existsSync(resolve(dir,'public',src)))throw Error('Missing image: '+src);}}}
 if(pages[0].route!=='/')throw Error('Homepage route required');return pages;
}
export function loadPage(client:string,variant:string){return loadPages(client,variant)[0];}
export const loadTokens=(preset:Preset='corporate_clean')=>tokensSchema.parse(read(resolve(root,'design-system/tokens',presetSchema.parse(preset)+'.json')));
