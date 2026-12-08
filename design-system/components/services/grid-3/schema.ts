import {z} from 'zod';
import {plain} from '../../../../schemas/primitives';
export const propsSchema=z.object({title:plain(100),description:plain(240),items:z.array(z.object({title:plain(80),description:plain(260)}).strict()).min(1).max(9)}).strict();
export type Props=z.infer<typeof propsSchema>;
