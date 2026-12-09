import {z} from 'zod';
import {digestSchema} from './chatgpt-export.schema';
const nonnegative=z.number().finite().nonnegative(),ratio=z.number().min(0).max(1);
export const renderedImageSchema=z.object({sectionId:z.string().max(100),src:z.string().max(2048),alt:z.string().max(1000),logo:z.boolean(),loaded:z.boolean(),naturalWidth:nonnegative,naturalHeight:nonnegative,width:nonnegative,height:nonnegative,visibleRatio:ratio,altered:z.boolean(),fit:z.string().max(30),slider:z.boolean(),sliderAccessible:z.boolean()}).strict();
export type RenderedImage=z.infer<typeof renderedImageSchema>;
export const brandQcSchema=z.object({version:z.literal(1),libraryRevision:digestSchema,logoConfirmed:z.boolean(),bannerCount:z.number().int().nonnegative(),captures:z.number().int().nonnegative(),references:z.number().int().nonnegative(),realReferences:z.number().int().nonnegative(),placeholderReferences:z.number().int().nonnegative(),critical:z.array(z.string()),warnings:z.array(z.string())}).strict();
export type BrandQc=z.infer<typeof brandQcSchema>;
