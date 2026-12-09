import {z} from 'zod';
export const bbox=z.object({x:z.number(),y:z.number(),width:z.number().nonnegative(),height:z.number().nonnegative()}).strict();
const count=z.number().int().nonnegative().nullable();
export const sectionsSchema=z.array(z.object({id:z.string(),pageUrl:z.string().url().optional(),pageId:z.string().optional(),viewport:z.number().int().positive().optional(),source:z.enum(['dom','pixels']).optional(),tag:z.string(),bbox,background:z.string().nullable(),backgroundImage:z.boolean().nullable().optional(),text:z.string().nullable(),images:count,buttons:count,links:count,crop:z.string().optional(),fontFamily:z.string().nullable().optional(),fontSize:z.string().nullable().optional(),textColor:z.string().nullable().optional()}).strict());
