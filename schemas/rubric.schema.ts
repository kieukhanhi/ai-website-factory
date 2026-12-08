import {z} from 'zod';
export const rubricSchema=z.object({layout:z.number().nonnegative(),typography:z.number().nonnegative(),components:z.number().nonnegative(),content:z.number().nonnegative(),responsive:z.number().nonnegative(),threshold:z.number().min(0).max(100)}).strict().refine(r=>r.layout+r.typography+r.components+r.content+r.responsive===100,'Weights must total 100');
