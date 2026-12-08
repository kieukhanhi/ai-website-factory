import {z} from 'zod';import {color,plain} from './primitives';
export const brandSchema=z.object({name:plain(120),colors:z.array(color),fonts:z.array(plain(120)),logoAssetId:z.string().optional()}).strict();
