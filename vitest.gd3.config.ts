import {defineConfig} from 'vitest/config';export default defineConfig({test:{include:['tests/gd3/**/*.test.ts'],testTimeout:240000,hookTimeout:30000,fileParallelism:false}});
