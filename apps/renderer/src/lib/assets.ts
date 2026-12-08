export function url(value:string){if(value.startsWith('#')||value.startsWith('https://'))return value;const base=import.meta.env.BASE_URL.replace(/\/$/,'');return base+'/'+value.replace(/^\//,'');}
