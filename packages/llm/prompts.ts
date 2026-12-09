import {readFile} from 'node:fs/promises';import {join} from 'node:path';
export type PromptName='analyze-site'|'compose-page'|'match-component'|'retry'|'review-quality'|'repair-page';
export async function prompt(root:string,name:PromptName,data:unknown){const text=await readFile(join(root,'prompts',name+'.md'),'utf8');if(!text.includes('{{DATA}}'))throw Error('Invalid prompt template');return text.replace('{{DATA}}',()=>JSON.stringify(data));}
