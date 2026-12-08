import {describe,it,expect} from 'vitest';import {pageSchema} from '../../schemas/page.schema';import {loadPage,loadTokens} from '../../packages/shared/load';import {registry} from '../../design-system/registry';import {rubricSchema} from '../../schemas/rubric.schema';import rubric from '../../config/rubric.json';
const fixture=()=>structuredClone(loadPage('_example','a'));
describe('GĐ1 contracts',()=>{
it('valid fixture, six sections',()=>expect(fixture().sections).toHaveLength(6));
it('preset',()=>expect(loadTokens().id).toBe('corporate_clean'));
it('rubric',()=>expect(rubricSchema.parse(rubric).threshold).toBe(80));
it('all variant defaults',()=>{for(const r of registry)expect(r.schema.safeParse(r.defaults).success).toBe(true)});
it('eight registered variants',()=>expect(registry).toHaveLength(8));
it('invalid variant',()=>{const p=fixture();expect(pageSchema.safeParse({...p,sections:[{...p.sections[0],variant:'unknown'}]}).success).toBe(false)});
it('duplicate id',()=>{const p=fixture();expect(pageSchema.safeParse({...p,sections:[p.sections[0],p.sections[0]]}).success).toBe(false)});
it('unknown extra keys',()=>expect(pageSchema.safeParse({...fixture(),css:'body{}'}).success).toBe(false));
it('unsafe content',()=>{const p=fixture();const s=p.sections[1];expect(pageSchema.safeParse({...p,sections:[{...s,props:{...s.props,title:'<script>'}}]}).success).toBe(false)});
it('switch type via registered defaults',()=>{const p=fixture(),r=registry.find(x=>x.id==='hero-centered')!;p.sections[2]=pageSchema.parse({...p,sections:[{id:'S3',type:r.type,variant:r.variant,props:r.defaults}]}).sections[0];expect(pageSchema.safeParse(p).success).toBe(true)});
it('invalid client slug',()=>expect(()=>loadPage('../secret','a')).toThrow());
it('reverse order preserves IDs',()=>{const p=fixture();p.sections.reverse();expect(pageSchema.parse(p).sections[0].id).toBe('S6')});
});
