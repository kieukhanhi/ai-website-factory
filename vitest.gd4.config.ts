import {defineConfig} from 'vitest/config';export default defineConfig({test:{include:['tests/gd4/**/*.test.ts'],testTimeout:120000,hookTimeout:30000,fileParallelism:false}});
