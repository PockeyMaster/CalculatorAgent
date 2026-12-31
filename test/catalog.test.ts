import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCatalog, directoryQuote } from '../src/catalog.ts'
import { directory } from '../src/adapters.ts'
import { interpret } from '../src/intent.ts'
import { resolve, type Request } from '../src/quote.ts'
import { snapshot } from '../src/snapshot.ts'
import { csv } from '../public/cart.js'

// Reduced public cn-east-3 productInfo response (2026-12-31).
const n:Request={region:'上海',quantity:3,cpu:4,memory:8,months:12,disk:0}
const row={
  resourceType:'hws.resource.type.vm',cloudServiceType:'hws.service.type.ec2',
  resourceSpecCode:'x3e.4u.8g.linux',resourceSpecType:'x2e',type:'normal',
  periodList:0,cpu:'4BSSUNIT.pluralUnit.23',mem:'8BSSUNIT.pluralUnit.102',
  memshow:'8BSSUNIT.pluralUnit.102 dataInfo_44_',instanceArch:'x86',arch:'dataInfo_32_',series:'x3e',
  planList:[
    {billingMode:'YEARLY',periodNum:1,amount:1918.08},
    {billingMode:'YEARLY',periodNum:2,amount:2903.04},
    {billingMode:'YEARLY',periodNum:3,amount:3732.48},
    {billingMode:'MONTHLY',periodNum:1,amount:324}
  ]
}
const body={product:{ec2_vm:[row,{...row,resourceSpecCode:'x1-s3.xlarge.2.linux',type:'hidden'}]},
  period:{ec2_vm:[[{periodType:'MONTH',value:6},...[1,2,3].map(value=>({periodType:'YEAR',value}))]]}}
test('公开 productInfo 直接 GET，按站点、区域和页面读取，不带凭据',async()=>{
  const provider=directory(async(url,init)=>{
    assert.equal(String(url),'https://portal.huaweicloud.com/api/calculator/rest/cbc/portalcalculatornodeservice/v4/api/productInfo?urlPath=ecs&tag=general.online.portal&region=cn-east-3&tab=calc&sign=common')
    assert.equal(init?.credentials,'omit')
    assert.equal(init?.headers,undefined)
    assert.equal(init?.method??'GET','GET')
    return Response.json(body)
  })
  const result=await resolve(n,'catalog',provider)
  assert.equal(result.items.length,1)
  assert.equal(result.items[0].arch,'x86')
  assert.equal(result.items[0].family,'x3e')
  assert.equal(result.items[0].total,575424)
  assert.match(csv(result.items),/华为云目录估算/)
})
test('两年采用两年的整段计划，半年使用月价，目录未列出的周期不报价',async()=>{
  for(const [months,cents] of [[24,290304],[36,373248],[6,194400]]){
    const spec=normalizeCatalog(body,{...n,months})[0]
    assert.equal(await directoryQuote({...n,months},spec),cents*3)
  }
  assert.equal(normalizeCatalog(body,{...n,months:10}).length,0)
  const single={...body,product:{ec2_vm:[{...row,planList:row.planList.slice(0,1)}]}}
  assert.equal(normalizeCatalog(single,{...n,months:24}).length,0)
})
test('快照覆盖 26 条 8G 规格，最低目录价在原始顺序第八条以后',async()=>{
  const result=await resolve(n,'snapshot',snapshot)
  assert.match(result.message,/26 个/)
  assert.deepEqual(result.items.map(i=>i.total),[138720,163200,396576])
  assert.equal(result.items[2].arch,'ARM')
  assert.match(csv(result.items),/上海一目录快照/)
  const changed=await interpret('内存改成16G',n)
  const second=await resolve(changed,'snapshot',snapshot)
  assert.equal(second.items[0].total,492150)
  const specific=await resolve(await interpret('换成 X3e',changed),'snapshot',snapshot)
  assert.equal(specific.items[0].code,'x3e.4u.16g.linux')
  assert.equal((await resolve({...n,region:'北京'},'snapshot',snapshot)).items.length,0)
})
test('失败原因明确，域名故障、HTTP 状态和目录结构分别处理',async()=>{
  await assert.rejects(()=>directory(async()=>{throw new Error('fetch',{cause:{code:'ENOTFOUND'}})}).catalog(n),/域名解析失败/)
  await assert.rejects(()=>directory(async()=>new Response('',{status:503})).catalog(n),/HTTP 503/)
  await assert.rejects(()=>directory(async()=>Response.json({})).catalog(n),/ec2_vm/)
})
