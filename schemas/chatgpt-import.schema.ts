import {z} from 'zod';import {customerSchema,exportIdSchema,digestSchema} from './chatgpt-export.schema';
export const importRequestSchema=z.object({client:customerSchema.shape.client,exportId:exportIdSchema,text:z.string().min(1).max(2000000)}).strict();
export const importIssueSchema=z.object({path:z.string().max(500),code:z.string().max(80),message:z.string().max(400)}).strict();
export const acceptedImportSchema=z.object({revision:digestSchema,recipePath:z.string(),variants:z.number().int().positive(),pages:z.number().int().positive(),sections:z.number().int().positive(),flags:z.number().int().nonnegative()}).strict();
export const importReportSchema=z.object({schemaVersion:z.literal('1.0'),client:customerSchema.shape.client,exportId:exportIdSchema,status:z.enum(['validated','rejected','locked']),failedAttempts:z.number().int().min(0).max(3),remainingAttempts:z.number().int().min(0).max(3),issues:z.array(importIssueSchema).max(80),accepted:acceptedImportSchema.optional(),lastSubmissionHash:digestSchema.optional(),updatedAt:z.string()}).strict();
export type ImportIssue=z.infer<typeof importIssueSchema>;
export type ImportReport=z.infer<typeof importReportSchema>;
