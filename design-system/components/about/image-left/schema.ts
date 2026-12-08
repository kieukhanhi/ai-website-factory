import {z} from 'zod';
import {plain,image} from '../../../../schemas/primitives';
export const propsSchema=z.object({eyebrow:plain(70),title:plain(100),description:plain(650),image}).strict();
export type Props=z.infer<typeof propsSchema>;
