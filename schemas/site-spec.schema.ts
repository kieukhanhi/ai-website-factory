import {z} from 'zod';import {brandSchema} from './brand.schema';import {sectionsSchema} from './sections.schema';import {sitemapSchema} from './ingestion.schema';
export const semanticType=z.enum(['header','hero','about','services','benefits','process','pricing','team','testimonials','faq','news','cta','contact','footer','products','unknown']);
export const classificationSchema=z.object({sourceId:z.string(),type:semanticType,confidence:z.number().min(0).max(1),summary:z.string().max(1200)}).strict();
export const analysisResultSchema=z.object({industry:z.string().min(1).max(80),tone:z.string().min(1).max(120),summary:z.string().max(1500),sections:z.array(classificationSchema).max(200)}).strict();
export const siteSpecSchema=z.object({schemaVersion:z.literal('1.0'),industry:z.string(),tone:z.string(),brand:brandSchema,sitemap:sitemapSchema,inputType:z.enum(['url','image']),pages:z.array(z.object({sourceId:z.string(),route:z.string(),title:z.string(),content:z.string(),summary:z.string(),sections:z.array(classificationSchema),measurements:sectionsSchema}).strict()).min(1)}).strict();
export type SiteSpec=z.infer<typeof siteSpecSchema>;
