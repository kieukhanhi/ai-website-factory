import {readdir,lstat,readFile,rm} from 'node:fs/promises';import {join,resolve} from 'node:path';
const root=resolve(process.argv[2]||'site'),now=Date.now();const slug=/^(?:_example|[a-z0-9]+(?:-[a-z0-9]+)*)$/;
if(!(await lstat(root)).isDirectory()||(await lstat(root)).isSymbolicLink())throw Error('Invalid site folder');
for(const client of await readdir(root,{withFileTypes:true})){if(!client.isDirectory()||client.isSymbolicLink()||!slug.test(client.name))continue;
 for(const v of await readdir(join(root,client.name),{withFileTypes:true})){if(!v.isDirectory()||v.isSymbolicLink()||!['a','b','c'].includes(v.name))continue;const dir=join(root,client.name,v.name),file=join(dir,'factory-release.json');
 let r;try{const s=await lstat(file);if(!s.isFile()||s.isSymbolicLink())continue;r=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')continue;throw e;}
 if(r.schemaVersion!=='1.0'||r.client!==client.name||r.variant!==v.name||!(/^[a-f0-9]{64}$/).test(r.revision)||!Number.isFinite(Date.parse(r.expiresAt)))throw Error('Invalid release marker: '+client.name+'/'+v.name);
 if(Date.parse(r.expiresAt)<=now){await rm(dir,{recursive:true,force:true});console.log('Expired: '+client.name+'/'+v.name);}
 }
}
