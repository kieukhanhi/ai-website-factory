import {zodToJsonSchema} from 'zod-to-json-schema';import type {ZodType} from 'zod';import {writeFile,mkdir} from 'node:fs/promises';import {dirname} from 'node:path';import type {LLM} from './index';import type {LlmConfig} from './config';import {prompt as loadPrompt} from './prompts';
type Entry={attempt:number,status:string,inputTokens:number,outputTokens:number,cachedInputTokens:number,estimatedUsd:number|null};
export function strictSchema(schema:ZodType<unknown>){
 const json=zodToJsonSchema(schema,{$refStrategy:'none'}) as Record<string,unknown>;
 const walk=(v:unknown):unknown=>{if(Array.isArray(v))return v.map(walk);if(!v||typeof v!=='object')return v;const o=v as Record<string,unknown>,out:Record<string,unknown>={};for(const k of ['type','enum','anyOf','description','items'])if(k in o)out[k]=walk(o[k]);if('const' in o)out.enum=[o.const];if(o.properties&&typeof o.properties==='object'){out.properties=Object.fromEntries(Object.entries(o.properties).map(([k,val])=>[k,walk(val)]));out.required=Object.keys(o.properties);out.additionalProperties=false;}return out;};
 return walk(json);
}
export class OpenAiLlm implements LLM{
 readonly entries:Entry[]=[];
 constructor(private root:string,private cfg:LlmConfig,private key:string,private reportPath:string,private request:typeof fetch=fetch){}
 private async record(e:Entry){this.entries.push(e);await mkdir(dirname(this.reportPath),{recursive:true});await writeFile(this.reportPath,JSON.stringify({provider:'openai',model:this.cfg.model,calls:this.entries.length,estimatedUsd:this.entries.every(e=>e.estimatedUsd!==null)?this.entries.reduce((n,e)=>n+(e.estimatedUsd||0),0):null,entries:this.entries},null,2));}
 async generateJson<T>(prompt:string,schema:ZodType<T>,images:readonly Uint8Array[]=[]):Promise<T>{
 if(!this.key)throw Error('OPENAI_API_KEY is required');if(images.length>this.cfg.maxImagesPerCall)throw Error('Image budget exceeded');
 let error='';const format=strictSchema(schema);
 for(let attempt=0;attempt<=this.cfg.schemaRetries;attempt++){
 if(this.entries.length>=this.cfg.maxCalls)throw Error('LLM call limit reached');
 const message=attempt===0?prompt:prompt+'\n\n'+await loadPrompt(this.root,'retry',error);
 const body={model:this.cfg.model,store:false,max_output_tokens:this.cfg.maxOutputTokens,input:[{role:'user',content:[{type:'input_text',text:message},...images.map(bytes=>({type:'input_image',image_url:'data:image/png;base64,'+Buffer.from(bytes).toString('base64'),detail:'auto'}))]}],text:{format:{type:'json_schema',name:'factory_output',strict:true,schema:format}}};
 const r=await this.request('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+this.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(this.cfg.timeoutMs)});
 if(!r.ok){await this.record({attempt,status:'http-'+r.status,inputTokens:0,outputTokens:0,cachedInputTokens:0,estimatedUsd:null});throw Error('OpenAI HTTP '+r.status+' (check model, billing and API key)');}
 const result=await r.json() as {status?:string,output?:{content?:{type:string,text?:string}[]}[],usage?:{input_tokens:number,output_tokens:number,input_tokens_details?:{cached_tokens:number}}};
 const u=result.usage,inp=u?.input_tokens||0,out=u?.output_tokens||0,cached=u?.input_tokens_details?.cached_tokens||0,rate=this.cfg.ratesPerMillion;
 const estimate=u&&this.cfg.model===this.cfg.ratesModel?((inp-cached)*rate.input+cached*rate.cachedInput+out*rate.output)/1000000:null;
 try{const content=result.output?.flatMap(x=>x.content||[])||[];if(result.status!=='completed'||content.some(x=>x.type==='refusal'))throw Error('Incomplete or refused response');const raw=content.filter(x=>x.type==='output_text').map(x=>x.text||'').join('');const parsed=schema.parse(JSON.parse(raw));await this.record({attempt,status:'valid',inputTokens:inp,outputTokens:out,cachedInputTokens:cached,estimatedUsd:estimate});return parsed;}catch(e){error=String(e).slice(0,4000);await this.record({attempt,status:'invalid',inputTokens:inp,outputTokens:out,cachedInputTokens:cached,estimatedUsd:estimate});}
 }throw Error('LLM schema validation failed after 3 attempts: '+error);
 }
}
