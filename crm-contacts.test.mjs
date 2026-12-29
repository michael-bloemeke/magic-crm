import test from 'node:test'
import assert from 'node:assert/strict'
import { priorityCount, checkRecipients, availableAddresses, copyList, contactCsv, isTop, matchesMonthly, matchesRoles, recipientRows, topPatch, normalizeRelationship, outreachAddresses, relationships, relationshipPatch, rolePatch, roleLabel, matchesRole, matchesRelationship, isVendor } from './mobile/contact-core.js'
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

test('roles toggle independently, have an unfiltered state and keep both legacy records and booking history', () => {
  const a = {type:'client', tags:['Keep'], relationship:'yes'}
  const both = {...a,...rolePatch(a,true)}
  const vendor = {...both,...rolePatch(both,true,'other')}
  const neither = {...vendor,...rolePatch(vendor,false)}
  assert.deepEqual([a,both,vendor,neither].map(c=>roleLabel(c)),['client','client + vendor','vendor','No role'])
  for (const [clientOn, vendorOn, expected] of [
    [false,false,[a,both,vendor,neither]], [true,false,[a,both]],
    [false,true,[both,vendor]], [true,true,[both]],
  ]) {
    assert.deepEqual([a,both,vendor,neither].filter(c=>matchesRoles(c,clientOn,vendorOn)),expected)
  }
  assert.deepEqual({...neither,...rolePatch(neither,false,'client')},a)
  assert.equal(roleLabel({type:'associate',tags:[]}), 'No role')
})

test('two top groups combine once, with no backfill, and only the corresponding rank is cleared on role removal', () => {
  const both = {type:'client',tags:['Other note','Vendor'],relationship:'yes'}
  const client = {...both,...topPatch(both,'client')}
  const dual = {...client,...topPatch(client,'vendor')}
  assert.ok(isTop(dual,'vendor') && isTop(dual,'client'))
  assert.deepEqual(topPatch(dual,'vendor').tags,client.tags)
  assert.deepEqual(rolePatch(dual,false).tags,['Other note','Top client'])
  assert.deepEqual(rolePatch(dual,true,'other').tags,['Other note','Top vendor'])
  assert.deepEqual(relationshipPatch(dual,'blacklist').tags,both.tags)
  assert.deepEqual(topPatch({...both,relationship:'blacklist'},'client').tags,both.tags)
  const people = Array.from({length:40},(_,i)=>({...both,id:String(i),tags:['Vendor',...(i<20?['Top client']:[]),...(i>=16&&i<36?['Top vendor']:[])]}))
  assert.deepEqual(['client','vendor','monthly'].map(key=>people.filter(c=>matchesMonthly(c,key)).length),[20,20,36])
})

test('copy and CSV share filtered addresses, skipping duplicates, empty rows and suppressions outside the selection', () => {
  const make = (id,emails,tags=[],relationship='yes',name='Jo Test')=>({id,type:'client',name,emails,tags,relationship})
  const all = [
    make('a',['A@EXAMPLE.COM (personal)','two@example.org','a@example.com','blocked@example.com','bounce@example.com','optout@example.com','malformed'],[],'yes','Ana García, "Jr"'),
    make('b',['two@example.org','bad..one@example.org','extra@example.org'],[],'yes','=test Last'),
    make('c',[]), make('d',[' BLOCKED@example.com '],[],'blacklist'),
    make('e',['bounce@example.com'],['Email bounced']),
    make('f',['other@example.org'],[],'active'),
    make('g',['optout@example.com'],['Don’t reach out again']),
  ]
  const map = availableAddresses(all)
  const rows = recipientRows(all.slice(0,3),map)
  assert.equal(copyList(rows),'a@example.com, two@example.org, extra@example.org')
  assert.equal(contactCsv(rows),'Email,First Name,Last Name\r\na@example.com,Ana,"García, ""Jr"""\r\ntwo@example.org,Ana,"García, ""Jr"""\r\nextra@example.org,\'=test,Last\r\n')
  assert.equal(copyList(recipientRows([all[3],all[4]],map)),'')
  assert.equal(copyList(recipientRows([all[5]],map)),'other@example.org')
  assert.deepEqual([...outreachAddresses(all,map).keys()],['a','b'])
})

test('removed contacts stay suppressed on reimport, including hidden, CC and BCC matches', () => {
  const suppressed = ['old@example.org', 'bounced@example.org']
  const people = [
    { id:'a', type:'client', name:'One', relationship:'yes', emails:['old@EXAMPLE.org', 'valid@example.org'] },
    { id:'b', type:'client', name:'Two', relationship:'no', emails:['bounced@example.org (work)', 'bad@example.org'] },
    { id:'c', relationship:'blacklist', emails:['bad@example.org'] },
    { id:'d', tags:['Email hold'], emails:['verify@example.org'] },
  ]
  const map = availableAddresses(people, suppressed)
  const rows = recipientRows(people.slice(0,2), map)
  assert.equal(copyList(rows), 'valid@example.org')
  assert.equal(contactCsv(rows).trim().split(/\r?\n/).length, 2)
  assert.deepEqual([...outreachAddresses(people, map).keys()], ['a'])
  for (const field of ['to', 'cc', 'bcc']) {
    for (const address of ['old@EXAMPLE.org','bounced@example.org','bad@example.org','verify@example.org']) {
      const recipients = ['valid@example.org', 'Some Name <' + address + '>']
      assert.throws(() => checkRecipients({[field]:recipients}, people, suppressed), /Email stopped/)
      assert.throws(() => checkRecipients({[field]:recipients.join(';')}, people, suppressed), /Email stopped/)
    }
  }
  checkRecipients({to:'valid@example.org', cc:'unrelated@example.org'}, people, suppressed)
})

test('a shared buyer uses one client slot, keeps both emails and does not group vendors', () => {
  const p = (id, tags) => ({id, tags, type:'client', relationship:'yes', emails:[id + '@example.org']})
  const all = [p('one',['Top client','Client group: Acme']), p('two',['Top client','client group:  ACME ']),
    p('three',['Top client', 'Top vendor', 'Vendor']), p('four',['Top vendor','Client group: Acme','Vendor']),
    p('five',['Client group: Acme'])]
  assert.equal(priorityCount(all,'client'),2)
  assert.equal(priorityCount(all,'vendor'),2)
  assert.equal(priorityCount(all,'monthly'),4)
  assert.equal(priorityCount(all.slice(1),'client'),2)
  const people = all.filter(c=>matchesMonthly(c, 'client'))
  assert.equal(copyList(recipientRows(people,availableAddresses(all))), 'one@example.org, two@example.org, three@example.org')
  assert.equal(priorityCount([p('one',['Top client']),p('two',['Top client'])], 'client'),2)
})
