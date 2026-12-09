import {pageSchema,type Page} from '../../schemas/page.schema';import {tokensSchema} from '../../schemas/tokens.schema';import type {z} from 'zod';import type {Repair} from '../../schemas/quality.schema';
export type Tokens=z.infer<typeof tokensSchema>;
const safeKey=(k:string)=>!['__proto__','prototype','constructor'].includes(k);
export function applyRepair(pages:Page[],tokens:Tokens,repair:Repair,allowedImages:Set<string>){
 const next=structuredClone(pages),t=structuredClone(tokens);
 for(const op of repair.operations){const root=op.target==='tokens'?t:next.find(p=>p.route===op.route);if(!root)throw Error('Unknown patch route');if(op.target==='tokens'&&(op.route!=='/'||!/^\/(?:colors\/(?:primary|accent|soft|surface|text|muted|border|background)|layout\/(?:container|sectionSpacing|radius)|typography\/family)$/.test(op.path)))throw Error('Token patch path forbidden');
 if(op.target==='page'&&!/^\/(?:title|sections\/[0-9]+\/(?:type|variant|props(?:\/[A-Za-z0-9_-]+)*))$/.test(op.path))throw Error('Page patch path forbidden');
 const keys=op.path.slice(1).split('/');if(keys.some(k=>!safeKey(k)))throw Error('Unsafe patch pointer');let target:unknown=root;
 for(const k of keys.slice(0,-1)){if(!target||typeof target!=='object'||!Object.prototype.hasOwnProperty.call(target,k))throw Error('Unknown patch path');target=(target as Record<string,unknown>)[k];}
 const last=keys.at(-1)!;if(!target||typeof target!=='object'||!Object.prototype.hasOwnProperty.call(target,last))throw Error('Replace target does not exist');
 (target as Record<string,unknown>)[last]=JSON.parse(op.valueJson);
 if(op.target==='page'&&keys[0]==='sections'){const p=root as Page;p.sections[Number(keys[1])].needsClientConfirm=true;}
 }
 const validated=next.map(p=>pageSchema.parse(p));const routes=new Set(validated.map(p=>p.route));for(const p of validated){const ids=new Set(p.sections.map(s=>s.id));for(const s of p.sections){const props=s.props;if('image' in props&&!allowedImages.has(props.image.src))throw Error('Patch image not allowed');for(const link of [...('links' in props?props.links:[]),...('cta' in props?[props.cta]:[])])if(!routes.has(link.href)&&!(link.href.startsWith('#')&&ids.has(link.href.slice(1))))throw Error('Patch link not allowed');}}
 return {pages:validated,tokens:tokensSchema.parse(t)};
}
