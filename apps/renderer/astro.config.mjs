import { defineConfig } from 'astro/config';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
 output:'static', publicDir:process.env.FACTORY_PUBLIC_DIR||fileURLToPath(new URL('./public/',import.meta.url)), base:process.env.FACTORY_BASE||'/', trailingSlash:'always',
 outDir:process.env.FACTORY_OUT_DIR||fileURLToPath(new URL('./dist/',import.meta.url)),
 vite:{plugins:[tailwind()],server:{fs:{allow:[fileURLToPath(new URL('../../',import.meta.url))]}}}
});
