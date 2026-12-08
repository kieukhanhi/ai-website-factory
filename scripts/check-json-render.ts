import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {root,loadPage} from '../packages/shared/load';
import {registry} from '../design-system/registry';
import {pageSchema} from '../schemas/page.schema';
const client='gd1-render-test-'+process.pid;
const dir=resolve(root,'clients',client),file=resolve(dir,'variants/a/page.json');
const htmlPath=resolve(dir,'builds/a/index.html');
if(existsSync(dir))throw Error('Temporary client already exists');
function write(value:unknown){writeFileSync(file,JSON.stringify(value,null,2));}
function build(){const p=spawnSync(process.execPath,[resolve(root,'node_modules/tsx/dist/cli.mjs'),'scripts/run.ts','build','--client',client],{cwd:root,encoding:'utf8'});if(p.error)throw p.error;return p;}
function success(){const p=build();assert.equal(p.status,0,p.stdout+'\n'+p.stderr);return readFileSync(htmlPath,'utf8');}
try{
 mkdirSync(resolve(file,'..'),{recursive:true});
 const page={...loadPage('_example','a'),client};
 write(page);const before=success();assert.match(before,/data-variant="split-image"/);
 const centered=registry.find(x=>x.id==='hero-centered')!,list=registry.find(x=>x.id==='services-list')!;
 const changed=pageSchema.parse({...page,sections:[page.sections[0],{id:'S2',type:centered.type,variant:centered.variant,props:{...centered.defaults,title:'GD1 Render Test Title'}},{id:'S3',type:list.type,variant:list.variant,props:list.defaults},page.sections[4],page.sections[3],page.sections[5]]});
 write(changed);const after=success();
 assert.match(after,/GD1 Render Test Title/);assert.match(after,/data-variant="centered"/);assert.match(after,/id="S3" data-section="services"/);
 assert(after.indexOf('id="S5"')<after.indexOf('id="S4"'),'JSON section order not rendered');
 assert.notEqual(before,after);
 write({...changed,sections:[{...changed.sections[1],variant:'nonexistent'}]});
 const invalid=build();assert.notEqual(invalid.status,0,'Invalid variant unexpectedly built');assert.equal(readFileSync(htmlPath,'utf8'),after,'Invalid build changed last valid output');
 console.log('PASS: title, variant, type, ordering and invalid build rejection');
}finally{rmSync(dir,{recursive:true,force:true});}
