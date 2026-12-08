import {z} from 'zod';
import {plain} from '../../../../schemas/primitives';
export const propsSchema=z.object({title:plain(100),description:plain(240),email:z.string().email().max(100),phone:z.string().regex(/^[+0-9 ()-]{5,30}$/),address:plain(180)}).strict();
export type Props=z.infer<typeof propsSchema>;
