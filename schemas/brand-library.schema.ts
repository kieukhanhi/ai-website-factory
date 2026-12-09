import {z} from 'zod';
import {slug} from './primitives';
import {assetSchema} from './ingestion.schema';
export const libraryAssetId=z.string().regex(/^asset-[a-f0-9]{20}$/);
export const libraryDigest=z.string().regex(/^[a-f0-9]{64}$/);
export const assetCategory=z.enum(['logo','banner','product','company','team','icon','other']);
const sourceIds=z.array(z.string().min(1).max(100)).max(600).refine(ids=>new Set(ids).size===ids.length,'Duplicate source IDs');
const filename=z.string().min(1).max(180).refine(s=>!/[\\/<>\u0000-\u001f]/.test(s),'Invalid filename');
export const uploadedAssetSchema=assetSchema.extend({id:libraryAssetId,source:z.literal('upload'),name:filename}).strict();
export const libraryStateSchema=z.object({schemaVersion:z.literal('1.0'),client:slug,sourceDigest:libraryDigest,logoId:libraryAssetId.nullable(),bannerIds:z.array(libraryAssetId).max(12),overrides:z.array(z.object({id:libraryAssetId,category:assetCategory.optional(),excluded:z.boolean(),sourceIds:sourceIds.optional()}).strict()).max(1100),uploads:z.array(uploadedAssetSchema).max(100)}).strict().superRefine((s,c)=>{for(const ids of [s.bannerIds,s.overrides.map(x=>x.id),s.uploads.map(x=>x.id)])if(new Set(ids).size!==ids.length)c.addIssue({code:'custom',message:'Duplicate asset IDs'});});
export type LibraryState=z.infer<typeof libraryStateSchema>;
export type AssetCategory=z.infer<typeof assetCategory>;
export const assetMutationSchema=z.object({client:slug,revision:libraryDigest,operation:z.discriminatedUnion('type',[
 z.object({type:z.literal('logo'),id:libraryAssetId.nullable()}).strict(),
 z.object({type:z.literal('banners'),ids:z.array(libraryAssetId).max(12)}).strict(),
 z.object({type:z.literal('category'),id:libraryAssetId,category:assetCategory}).strict(),
 z.object({type:z.literal('assign'),id:libraryAssetId,sourceIds:sourceIds.nullable()}).strict(),
 z.object({type:z.literal('exclude'),id:libraryAssetId,excluded:z.boolean()}).strict(),
 z.object({type:z.literal('upload'),name:filename,category:assetCategory,base64:z.string().min(1).max(13333336).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict()
])}).strict();
