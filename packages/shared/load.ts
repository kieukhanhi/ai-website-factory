import {readFileSync,existsSync} from 'node:fs';import {resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {pageSchema} from '../../schemas/page.schema';import {tokensSchema} from '../../schemas/tokens.schema';import {slug,variantId} from '../../schemas/primitives';
// Astro bundles this module into the output directory; do not infer root from bundled import.meta.url.
export const root=process.env.FACTORY_ROOT ? resolve(process.env.FACTORY_ROOT) : fileURLToPath(new URL('../../',import.meta.url));
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8')) as unknown;
export function loadPage(client:string,variant:string){
 const c=slug.parse(client),v=variantId.parse(variant);
 const p=pageSchema.parse(read(resolve(root,'clients',c,'variants',v,'page.json')));
 if(p.client!==c||p.variant!==v)throw new Error('Page identity does not match path');
 for(const s of p.sections){if('image' in s.props&&!existsSync(resolve(root,'apps/renderer/public',s.props.image.src)))throw new Error('Missing image: '+s.props.image.src);}
 return p;
}
export const loadTokens=()=>tokensSchema.parse(read(resolve(root,'design-system/tokens/corporate_clean.json')));
