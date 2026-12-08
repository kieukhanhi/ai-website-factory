import {z} from 'zod';
import {plain,link} from '../../../../schemas/primitives';
export const propsSchema=z.object({brand:plain(60),copyright:plain(130),links:z.array(link).max(6)}).strict();
export type Props=z.infer<typeof propsSchema>;
