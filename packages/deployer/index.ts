import {GitHubPagesDeployer} from './github-pages';import {GitHubRepository} from './github-pages/repository';import {pagesConfig} from './github-pages/config';
export function configuredDeployer(){const cfg=pagesConfig(),store=new GitHubRepository(cfg,process.env.FACTORY_GITHUB_TOKEN||'');return new GitHubPagesDeployer(cfg,store);}
export type {Deployer,DeployRequest,Deployment} from './interface';
