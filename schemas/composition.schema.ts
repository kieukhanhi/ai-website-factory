import {z} from 'zod';import {sectionSchema} from './page.schema';
export const planSchema=z.object({title:z.string().min(1).max(120),sections:z.array(z.object({sourceIds:z.array(z.string()).max(20),section:sectionSchema}).strict()).min(1).max(40)}).strict();
export const matchSchema=z.object({scores:z.array(z.object({componentId:z.string(),score:z.number().int().min(0).max(100)}).strict()).min(1).max(40)}).strict();
export type Plan=z.infer<typeof planSchema>;
