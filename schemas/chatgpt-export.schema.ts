import {z} from 'zod';import {slug,variantId} from './primitives';
import {presetSchema} from './preset.schema';import {analysisResultSchema} from './site-spec.schema';import {planSchema,matchSchema} from './composition.schema';
export const digestSchema=z.string().regex(/^[a-f0-9]{64}$/);
export const exportIdSchema=digestSchema;
export const customerSchema=z.object({client:slug.refine(v=>v!=='_example'),name:z.string().trim().min(1).max(120),industry:z.enum(['corporate','medical','restaurant','technology','other']),inputHash:digestSchema}).strict();
export const bundlePath=z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:json|md|png|webp|svg)$/);
export const exportManifestSchema=z.object({schemaVersion:z.literal('1.0'),exportId:exportIdSchema,customer:customerSchema,inputType:z.enum(['url','image']),pages:z.array(z.object({sourceId:z.string(),route:z.string(),analysisViewport:z.number().int().positive(),sourceIds:z.array(z.string()),allowedImages:z.array(z.string())}).strict()).min(1),variants:z.array(z.object({variant:variantId,preset:presetSchema}).strict()).min(1).max(3),files:z.array(z.object({path:bundlePath,bytes:z.number().int().nonnegative(),sha256:digestSchema}).strict()),warnings:z.array(z.string())}).strict();
// Exchange contract only. Step 3 will enforce contextual validation and assemble locally.
export const designResponseSchema=z.object({schemaVersion:z.literal('1.0'),exportId:exportIdSchema,client:slug,analysis:z.array(z.object({sourceId:z.string(),result:analysisResultSchema}).strict()).min(1),componentMatches:z.array(z.object({sourceId:z.string(),result:matchSchema}).strict()),variants:z.array(z.object({variant:variantId,preset:presetSchema,pages:z.array(z.object({sourceId:z.string(),plan:planSchema}).strict()).min(1)}).strict()).min(1).max(3)}).strict();
export type ExportManifest=z.infer<typeof exportManifestSchema>;
export type Customer=z.infer<typeof customerSchema>;
