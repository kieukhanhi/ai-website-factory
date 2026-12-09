import {spawnSync} from 'node:child_process';import {resolve} from 'node:path';import {root} from '../packages/shared/load';
for(const args of [['scripts/run.ts','stories'],['scripts/thumbnails.ts']]){const r=spawnSync(process.execPath,[resolve(root,'node_modules/tsx/dist/cli.mjs'),...args],{cwd:root,stdio:'inherit'});if(r.status!==0)throw Error('Thumbnail preparation failed');}
