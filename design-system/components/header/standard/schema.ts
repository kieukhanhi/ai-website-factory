import {z} from 'zod';
import {plain,link} from '../../../../schemas/primitives';
export const propsSchema=z.object({brand:plain(60),links:z.array(link).min(1).max(8),cta:link}).strict();
export type Props=z.infer<typeof propsSchema>;
