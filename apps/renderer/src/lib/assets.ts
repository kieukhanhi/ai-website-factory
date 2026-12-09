export function url(value:string){if(value.startsWith('#')||value.startsWith('https://'))return value;// Astro component library runs on the server; use the exact CLI build base.
const base=(process.env.FACTORY_BASE||import.meta.env.BASE_URL).replace(/\/$/,'');return base+'/'+value.replace(/^\//,'');}
