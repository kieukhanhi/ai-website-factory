import {z} from 'zod';
import {plain,link,image} from '../../../../schemas/primitives';
export const propsSchema=z.object({eyebrow:plain(70),title:plain(100),description:plain(280),cta:link,imageFit:z.enum(['cover','contain']).optional(),image}).strict();
export type Props=z.infer<typeof propsSchema>;
