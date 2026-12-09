import {z} from 'zod';import {brandQcSchema} from './brand-qc.schema';import {customerSchema,digestSchema} from './chatgpt-export.schema';import {variantId,sectionId} from './primitives';import {reviewSchema} from './quality.schema';import {sectionSchema} from './page.schema';import {buildReportSchema} from './chatgpt-build.schema';import {importReportSchema} from './chatgpt-import.schema';
const route=z.string().regex(/^\/(?:p[0-9]{3}\/)?$/);
const identity=z.object({schemaVersion:z.literal('1.0'),client:customerSchema.shape.client,buildId:digestSchema,variant:variantId,qcId:digestSchema});
export const manualReviewSchema=identity.extend({pages:z.array(z.object({route,review:reviewSchema}).strict()).min(1).max(15)}).strict();
// RFC6902 replace-only on the logical section array, addressed by stable ID + route.
export const manualPatchSchema=identity.extend({operations:z.array(z.object({op:z.literal('replace'),route,sectionId,path:z.string().regex(/^\/sections\/(?:0|[1-9][0-9]?)$/),value:sectionSchema}).strict()).min(1).max(24)}).strict();
const n=z.number().min(0).max(100);
export const manualScoreSchema=z.object({score:n,dimensions:z.object({layout:n,typography:n,components:n,content:n,responsive:n}).strict(),critical:z.array(z.string()),threshold:n,details:z.array(z.unknown())}).strict();
export const qcSessionSchema=identity.extend({captureDigest:digestSchema,chainId:digestSchema,revision:digestSchema,inputHash:digestSchema,exportId:digestSchema,local:manualScoreSchema,brandQc:brandQcSchema.optional(),reviewed:manualScoreSchema.optional(),status:z.enum(['provisional','passed','needs-human']),round:z.number().int().min(0).max(3),baselineId:digestSchema.optional(),build:buildReportSchema,trialImport:importReportSchema.optional(),updatedAt:z.string()}).strict();
export type QcSession=z.infer<typeof qcSessionSchema>;
export const qcStartSchema=z.object({client:customerSchema.shape.client,variant:variantId}).strict();
export const qcUploadSchema=z.object({client:customerSchema.shape.client,qcId:digestSchema,text:z.string().min(1).max(2000000)}).strict();
export const qcAcceptSchema=z.object({client:customerSchema.shape.client,qcId:digestSchema}).strict();
