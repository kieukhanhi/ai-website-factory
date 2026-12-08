import type {ZodType} from 'zod';export interface LLM {generateJson<T>(prompt:string,schema:ZodType<T>,images?:readonly Uint8Array[]):Promise<T>}
