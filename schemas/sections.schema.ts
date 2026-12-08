import {z} from 'zod';
export const bbox=z.object({x:z.number(),y:z.number(),width:z.number().nonnegative(),height:z.number().nonnegative()}).strict();
export const sectionsSchema=z.array(z.object({id:z.string(),pageUrl:z.string().url().optional(),tag:z.string(),bbox,background:z.string().nullable(),text:z.string(),images:z.number().int().nonnegative(),buttons:z.number().int().nonnegative(),links:z.number().int().nonnegative()}).strict());
