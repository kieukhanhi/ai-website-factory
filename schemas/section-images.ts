import type {Section} from './page.schema';
import type {z} from 'zod';import type {image} from './primitives';
export type ImageReference={path:string,image:z.infer<typeof image>};
/** Enumerate only schema-defined image fields. Used by both composition paths and renderer. */
export function sectionImages(s:Section):ImageReference[]{
 const p=s.props,refs:ImageReference[]=[];
 if('logo' in p&&p.logo)refs.push({path:'logo',image:p.logo});
 if('image' in p&&p.image)refs.push({path:'image',image:p.image});
 if('items' in p)for(const [i,item] of p.items.entries())if('image' in item&&item.image)refs.push({path:'items.'+i+'.image',image:item.image});
 if('slides' in p)for(const [i,slide] of p.slides.entries())refs.push({path:'slides.'+i+'.image',image:slide.image});
 return refs;
}
