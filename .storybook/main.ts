import type {StorybookConfig} from '@storybook/html-vite';
const config:StorybookConfig={stories:['../design-system/components/**/*.stories.ts'],framework:{name:'@storybook/html-vite',options:{}},staticDirs:[{from:'../.storybook-preview',to:'/factory-preview'}]};export default config;
