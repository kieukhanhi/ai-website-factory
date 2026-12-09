import {z} from 'zod';
import {presetSchema} from './preset.schema';
import {slug,variantId,sectionId,plain} from './primitives';
import {propsSchema as s0} from '../design-system/components/header/standard/schema';
import {propsSchema as s1} from '../design-system/components/hero/split-image/schema';
import {propsSchema as s2} from '../design-system/components/hero/centered/schema';
import {propsSchema as s3} from '../design-system/components/about/image-left/schema';
import {propsSchema as s4} from '../design-system/components/services/grid-3/schema';
import {propsSchema as s5} from '../design-system/components/services/list/schema';
import {propsSchema as s6} from '../design-system/components/contact/information/schema';
import {propsSchema as s7} from '../design-system/components/footer/compact/schema';
import {propsSchema as s8} from '../design-system/components/hero/slider/schema';
import {propsSchema as s9} from '../design-system/components/products/grid/schema';
export const sectionSchema=z.union([
 z.object({id:sectionId,type:z.literal('header'),variant:z.literal('standard'),props:s0,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('hero'),variant:z.literal('split-image'),props:s1,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('hero'),variant:z.literal('centered'),props:s2,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('about'),variant:z.literal('image-left'),props:s3,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('services'),variant:z.literal('grid-3'),props:s4,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('services'),variant:z.literal('list'),props:s5,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('contact'),variant:z.literal('information'),props:s6,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('footer'),variant:z.literal('compact'),props:s7,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('hero'),variant:z.literal('slider'),props:s8,needsClientConfirm:z.boolean().optional()}).strict(),
 z.object({id:sectionId,type:z.literal('products'),variant:z.literal('grid'),props:s9,needsClientConfirm:z.boolean().optional()}).strict()
]);
export const pageSchema=z.object({schemaVersion:z.literal('1.0'),client:slug,variant:variantId,preset:presetSchema,route:z.string().regex(/^\/(?:p[0-9]{3}\/)?$/),title:plain(120),sections:z.array(sectionSchema).min(1).max(40)}).strict().superRefine((p,ctx)=>{
 const seen=new Set<string>();
 for(const [i,s] of p.sections.entries()){if(seen.has(s.id))ctx.addIssue({code:z.ZodIssueCode.custom,path:['sections',i,'id'],message:'Duplicate section ID'});seen.add(s.id);}
});
export type Page=z.infer<typeof pageSchema>;
export type Section=z.infer<typeof sectionSchema>;
