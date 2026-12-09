import {z} from 'zod';
import {plain,link,image} from '../../../../schemas/primitives';
export const propsSchema=z.object({brand:plain(60),logo:image.optional(),links:z.array(link).min(1).max(8),cta:link}).strict();
export type Props=z.infer<typeof propsSchema>;
