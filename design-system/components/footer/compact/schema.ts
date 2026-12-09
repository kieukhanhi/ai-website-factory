import {z} from 'zod';
import {plain,link,image} from '../../../../schemas/primitives';
export const propsSchema=z.object({brand:plain(60),logo:image.optional(),copyright:plain(130),links:z.array(link).max(6)}).strict();
export type Props=z.infer<typeof propsSchema>;
