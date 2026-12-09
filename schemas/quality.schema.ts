import {z} from 'zod';import {sectionId} from './primitives';
const score=z.number().min(0).max(100);
export const reviewSchema=z.object({sections:z.array(z.object({id:sectionId,layout:score,component:score,content:score,differences:z.array(z.string().max(500)).max(8)}).strict()).min(1).max(40)}).strict();
export const patchSchema=z.object({operations:z.array(z.object({op:z.literal('replace'),target:z.enum(['page','tokens']),route:z.string(),path:z.string().max(200),valueJson:z.string().max(30000)}).strict()).max(24)}).strict();
export type Review=z.infer<typeof reviewSchema>;export type Repair=z.infer<typeof patchSchema>;
export const reportSchema=z.object({schemaVersion:z.literal('1.0'),client:z.string(),variant:z.enum(['a','b','c']),recipeHash:z.string().length(64),referenceHash:z.string().length(64),mode:z.enum(['url','image']),status:z.enum(['passed','needs-human','provisional']),score,threshold:score,dimensions:z.object({layout:score,typography:score,components:score,content:score,responsive:score}).strict(),critical:z.array(z.string()),rounds:z.number().int().min(0).max(3),visionUsed:z.boolean()}).strict();
export type QualityReport=z.infer<typeof reportSchema>;
