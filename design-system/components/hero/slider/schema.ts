import {z} from 'zod';import {plain,link,image} from '../../../../schemas/primitives';
export const propsSchema=z.object({eyebrow:plain(70),title:plain(100),description:plain(280),cta:link,slides:z.array(z.object({image,caption:plain(120).optional()}).strict()).min(2).max(12)}).strict();export type Props=z.infer<typeof propsSchema>;
