import {propsSchema as s0} from '../components/header/standard/schema';
import d0 from '../components/header/standard/defaults.json';
import {propsSchema as s1} from '../components/hero/split-image/schema';
import d1 from '../components/hero/split-image/defaults.json';
import {propsSchema as s2} from '../components/hero/centered/schema';
import d2 from '../components/hero/centered/defaults.json';
import {propsSchema as s3} from '../components/about/image-left/schema';
import d3 from '../components/about/image-left/defaults.json';
import {propsSchema as s4} from '../components/services/grid-3/schema';
import d4 from '../components/services/grid-3/defaults.json';
import {propsSchema as s5} from '../components/services/list/schema';
import d5 from '../components/services/list/defaults.json';
import {propsSchema as s6} from '../components/contact/information/schema';
import d6 from '../components/contact/information/defaults.json';
import {propsSchema as s7} from '../components/footer/compact/schema';
import d7 from '../components/footer/compact/defaults.json';
import {propsSchema as s8} from '../components/hero/slider/schema';
import d8 from '../components/hero/slider/defaults.json';
import {propsSchema as s9} from '../components/products/grid/schema';
import d9 from '../components/products/grid/defaults.json';
export const registry=[{type:'header',variant:'standard',id:'header-standard',schema:s0,defaults:d0},
{type:'hero',variant:'split-image',id:'hero-split-image',schema:s1,defaults:d1},
{type:'hero',variant:'centered',id:'hero-centered',schema:s2,defaults:d2},
{type:'about',variant:'image-left',id:'about-image-left',schema:s3,defaults:d3},
{type:'services',variant:'grid-3',id:'services-grid-3',schema:s4,defaults:d4},
{type:'services',variant:'list',id:'services-list',schema:s5,defaults:d5},
{type:'contact',variant:'information',id:'contact-information',schema:s6,defaults:d6},
{type:'footer',variant:'compact',id:'footer-compact',schema:s7,defaults:d7},
{type:'hero',variant:'slider',id:'hero-slider',schema:s8,defaults:d8},
{type:'products',variant:'grid',id:'products-grid',schema:s9,defaults:d9}] as const;
