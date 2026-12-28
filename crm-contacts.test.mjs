import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRelationship, outreachAddresses, relationships, relationshipPatch, rolePatch, roleLabel, matchesRole, matchesRelationship, isVendor } from './mobile/contact-core.js'
import { matchProjectContact } from './crm-links.mjs'
import { archiveProject } from './crm-data-core.mjs'

test('six independent contact choices including the blank review queue', () => {
  assert.deepEqual(relationships.map(r => normalizeRelationship(r.v)),
    ['active', 'yes', 'maybe', 'no', '', 'blacklist'])
  assert.equal(normalizeRelationship(null), '')
  assert.equal(normalizeRelationship('legacy'), '')
})

test('outreach excludes suppressed addresses on duplicate records, even in a different segment', () => {
  const make = (id, relationship, extra = {}) => ({
    id, relationship, name: id, type: 'client', emails: [id + '@example.org'], tags: [], ...extra,
  })
  const people = [
    make('a','yes'), make('b','maybe'), make('c','no'), make('d','active'), make('e',''),
    make('f','blacklist'), make('g','yes',{tags: ['Email bounced']}),
    make('h','yes',{tags: ["Don't reach out again"]}), make('i','yes',{type:'vendor'}),
    make('j','yes',{emails:['  F@example.org ', 'H@example.org', 'g@example.org', 'alt@example.org']}),
    make('k','yes',{emails:['g@example.org','invalid','  ']}),
  ]
  assert.deepEqual([...outreachAddresses(people)], [
    ['a',['a@example.org']],['b',['b@example.org']],['c',['c@example.org']],['j',['alt@example.org']],
  ])
})

test('a different inquiry with the same first name stays separate', () => {
  const past = { id:'1', name:'Alex', emails:['alex@example.org'], phones:['(919) 555-0100'] }
  const match = extra => matchProjectContact([past], {name:'Alex',emails:[],phones:[],...extra})
  assert.equal(match({}), null)
  assert.equal(match({emails:['different@example.org']}), null)
  assert.equal(match({emails:past.emails, phones:['9195550199']}), null)
  assert.equal(match({name:'ALEX',emails:['Alex@example.org'],phones:['+1 919 555 0100']}), past)
  assert.equal(match({contactId:'1'}), past)
  assert.equal(matchProjectContact([past,{...past,id:'2'}],past),null)
})

test('the project archive cannot be saved without a reason', async () => {
  await assert.rejects(archiveProject({id:'test',reason:'  '}),/archive reason/)
})

test('a vendor can stay a client at every relationship, including blacklist', () => {
  for (const { v: relationship } of relationships) {
    const original = {id:'a',type:'client',relationship,tags:['Helpful'],emails:['a@example.com']}
    const dual = { ...original, ...rolePatch(original,true) }
    assert.equal(roleLabel(dual),'client + vendor')
    assert.ok(matchesRole(dual,'client') && matchesRole(dual,'vendor'))
    assert.equal(matchesRole(dual,'nonvendor'),false)
    assert.equal(matchesRelationship(dual,relationship,new Map()),true)
    assert.deepEqual([...outreachAddresses([dual])],[...outreachAddresses([original])])
    assert.deepEqual({...dual,...rolePatch(dual,false)}, original)
    assert.deepEqual(rolePatch({...dual,tags:['Helpful','Vendor',' vendor ']},true),{tags:['Helpful','Vendor']})
  }
})

test('old vendor cards remain searchable and can become clients without losing their role', () => {
  const old = {id:'v',type:'vendor',relationship:'',tags:['Venue']}
  assert.equal(isVendor(old),true)
  assert.equal(matchesRole(old,'client'),false)
  assert.equal(matchesRelationship(old,'',new Map()),false)
  const dual = {...old,...rolePatch(old,true,'client')}
  assert.deepEqual({...old,...relationshipPatch(old,'yes')}, {...dual,relationship:'yes'})
  assert.deepEqual(relationshipPatch(dual,'maybe'),{relationship:'maybe'})
  assert.deepEqual(relationshipPatch(old,''),{relationship:''})
  assert.equal(roleLabel(dual),'client + vendor')
  assert.deepEqual({...dual,...rolePatch(dual,true,'other')},old)
  assert.equal(isVendor({...old,...rolePatch(old,false)}),false)
  assert.equal(matchesRole({...old,...rolePatch(old,false)},'other'),true)
})
