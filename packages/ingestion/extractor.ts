import type {Page} from 'playwright';import type {CrawlConfig,NavLink,Section} from '../../schemas/ingestion.schema';
export async function extract(page:Page,cfg:CrawlConfig,pageId:string,viewport:number){
 // Use a fixed browser-side JavaScript program, avoiding tsx/esbuild keepNames helpers.
 const program=String.raw`(({maxLinks,maxTextChars,maxSections})=>{

 const visible=(e)=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const clean=(s)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
 const text=(el)=>clean((el).innerText||'').slice(0,maxTextChars);
 const links=[...document.querySelectorAll('a[href]')].filter(visible).slice(0,maxLinks).map(a=>{
 const nav=a.closest('nav'),footer=a.closest('footer,[role=contentinfo]');
 const location=footer?'footer':nav||a.closest('header,[role=banner]')?(a.closest('li li, [aria-label*="secondary" i], .submenu, .sub-menu')?'secondary':'primary'):'content';
 return {label:text(a).slice(0,200),url:a.href,location};
 });
 const main=document.querySelector('main,[role=main]')||document.body;
 const top=[...document.querySelectorAll('header,footer,main > section,main > article,main > div,[role=main] > section,[role=main] > div,body > section,body > article')].filter(visible);
 const nodes=top.filter(e=>!top.some(other=>other!==e&&other.contains(e)&&!other.matches('header,footer'))).slice(0,maxSections);
 if(!nodes.length)nodes.push(main);
 const sections=nodes.map(e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName.toLowerCase(),bbox:{x:Math.round(b.x+scrollX),y:Math.round(b.y+scrollY),width:Math.round(b.width),height:Math.round(b.height)},background:s.backgroundColor,backgroundImage:s.backgroundImage!=='none',text:text(e),images:e.querySelectorAll('img').length,buttons:e.querySelectorAll('button,[role=button],input[type=button],input[type=submit]').length,links:e.querySelectorAll('a[href]').length,fontFamily:s.fontFamily,fontSize:s.fontSize,textColor:s.color};});
 const styleElements=[document.body,...document.querySelectorAll('header,main,footer,section,h1,h2,h3,p,a,button,li')].filter(visible).slice(0,2500);
 const colors={},fonts={},sizes={};
 const inc=(o,v)=>{if(v)o[v]=(o[v]||0)+1;};
 for(const e of styleElements){const s=getComputedStyle(e);inc(colors,s.color);if(s.backgroundColor!=='rgba(0, 0, 0, 0)')inc(colors,s.backgroundColor);inc(fonts,s.fontFamily);inc(sizes,s.fontSize);}
 const logo=[...document.querySelectorAll('header img,[role=banner] img,img[alt*="logo" i],img[src*="logo" i]')].find(e=>visible(e)&&(e.alt.toLowerCase().includes('logo')||e.src.toLowerCase().includes('logo')||!!e.closest('header,[role=banner]')));
 const imageUrls=[...document.images].filter(visible).map(i=>i.currentSrc||i.src);
 const title=document.title||location.hostname;
 // Plain text only: do not retain scripts, form fields, or markup.
 const lines=[...document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,td,th')].filter(visible).map(e=>{const t=text(e);return e.matches('h1,h2,h3,h4,h5,h6')?'#'.repeat(Number(e.tagName[1]))+' '+t:e.matches('li')?'- '+t:t;}).filter(Boolean);
 const markdown=(lines.length?lines.join('\n\n'):text(main)).slice(0,maxTextChars).replace(/</g,'&lt;').replace(/>/g,'&gt;');
 return {title,links,sections,colors,fonts,sizes,logo:logo?.currentSrc||logo?.src||null,imageUrls,markdown,height:Math.max(document.body.scrollHeight,document.documentElement.scrollHeight)};

})`;
 type Raw={title:string,links:{label:string,url:string,location:string}[],sections:Omit<Section,'id'|'pageId'|'pageUrl'|'viewport'|'source'>[],colors:Record<string,number>,fonts:Record<string,number>,sizes:Record<string,number>,logo:string|null,imageUrls:string[],markdown:string,height:number};
 const raw=await page.evaluate<Raw>(program+'('+JSON.stringify({maxLinks:cfg.maxLinks,maxTextChars:cfg.maxTextChars,maxSections:cfg.maxSections})+')');
 const links:NavLink[]=raw.links.filter(l=>/^https?:\/\//.test(l.url)).map(l=>({...l,location:l.location as NavLink['location']}));
 const sections:Section[]=raw.sections.map((s,i)=>({...s,id:pageId+'-'+viewport+'-s'+(i+1),pageId,pageUrl:page.url(),viewport,source:'dom'}));return {...raw,links,sections};
}
