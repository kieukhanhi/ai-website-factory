import {defineConfig} from 'vitest/config';export default defineConfig({test:{include:['tests/brand-qc/**/*.test.ts'],testTimeout:240000,hookTimeout:30000,fileParallelism:false}});
