import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { resolve } from '../src/quote.ts'
import { snapshot } from '../src/snapshot.ts'
import { httpData } from '../src/mcp/data.ts'

test('默认的 MCP 菜单和规格请求均发往华为云公网 Portal',async t=>{
  const urls:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:URL,options:RequestInit)=>{
    assert.equal(options.credentials,'omit')
    urls.push(url.href)
    return Response.json({})
  })
  await httpData.menu()
  await httpData.product('ecs','cn-east-3')
  const base='https://portal.huaweicloud.com/api/calculator/rest/cbc/portalcalculatornodeservice/v4/api/'
  assert.deepEqual(urls,[
    base+'menuInfo?sign=common&language=zh-cn',
    base+'productInfo?urlPath=ecs&tag=general.online.portal&region=cn-east-3&tab=calc&sign=common'
  ])
})

async function session(env:Record<string,string>, run:(client:Client)=>Promise<void>) {
  const client=new Client({name:'calculator-test',version:'1.0.0'})
  const transport=new StdioClientTransport({
    command:process.execPath,
    args:[fileURLToPath(new URL('../mcp-server.ts',import.meta.url))],env
  })
  try {
    await client.connect(transport)
    await run(client)
  } finally {await client.close()}
}
async function call(client:Client,name:string,args:Record<string,unknown>={}) {
  const reply=await client.callTool({name,arguments:args})
  assert.ok(!reply.isError,JSON.stringify(reply.content))
  const result=reply.structuredContent as Record<string,any>
  assert.deepEqual(JSON.parse((reply.content as any)[0].text),result)
  return result
}
test('stdio 模式支持工具发现、分页、报价和错误恢复', {timeout:30000}, async()=>{
  await session({CALCULATOR_SOURCE:'snapshot'},async client=>{
    const tools=(await client.listTools()).tools
    assert.equal(tools.length,4)
    assert.ok(tools.every(t=>t.annotations?.readOnlyHint))
    assert.equal((await call(client,'list_services')).services[0].service,'ecs')
    assert.equal((await call(client,'describe_service')).source,'snapshot')
    const filter={region:'上海',cpu:4,memory:8,months:12}
    const page=await call(client,'search_specs',{...filter,limit:2})
    assert.equal(page.count,26)
    assert.equal(page.nextOffset,2)
    assert.equal(page.items.length,2)
    assert.ok(!JSON.stringify(page).includes('planList'))
    const options=await call(client,'search_specs',{region:'cn-east-3',cpu:4})
    assert.deepEqual(options.memoryGbOptions,[8,16])
    for(const args of [{region:'北京'},{...filter,quantity:0},{...filter,months:13},{...filter,source:'live'},{...filter,service:'rds'},{...filter,price:1}]){
      const reply=await client.callTool({name:'estimate_price',arguments:args})
      assert.equal(reply.isError,true,JSON.stringify(args))
    }
    const estimate=(extra:Record<string,unknown>)=>call(client,'estimate_price',{...filter,quantity:3,...extra})
    const result=await estimate({})
    assert.equal(result.items[0].totalCny,1387.2)
    assert.equal(result.currency,'CNY')
    assert.equal(result.counts.matched,26)
    const web=await resolve({region:'上海',cpu:4,memory:8,months:12,quantity:3},'snapshot',snapshot)
    assert.deepEqual(result.items.map((i:any)=>i.totalCny),web.items.map(i=>i.total/100))
    assert.equal((await estimate({arch:'ARM'})).items[0].totalCny,3965.76)
    assert.equal((await estimate({budget:100})).status,'budget')
    assert.equal((await estimate({family:'c7',months:24})).items[0].totalCny,20714.4)
    assert.equal((await estimate({family:'absent'})).status,'none')
  })
})
test('stdio 实时目录仅请求产品接口，失败不回退到快照', {timeout:30000},async t=>{
  const requests:string[]=[]
  const mock=createServer((req,res)=>{
    requests.push(req.url!)
    if(requests.length>1){res.writeHead(503);res.end();return}
    res.end(JSON.stringify({product:{ec2_vm:[{
      resourceType:'vm',cloudServiceType:'ec2',resourceSpecCode:'x3e.4u.8g.linux',instanceArch:'x86',
      cpu:'4BSSUNIT.pluralUnit.23',memshow:'8BSSUNIT.pluralUnit.102',type:'normal',
      planList:[{billingMode:'YEARLY',amount:1918.08,periodNum:1}]
    }]}}))
  })
  await new Promise<void>(ok=>mock.listen(0,'127.0.0.1',ok))
  t.after(()=>{mock.close()})
  const addr=mock.address()
  if(!addr||typeof addr==='string')throw Error('no port')
  await session({PRODUCT_URL:'http://127.0.0.1:'+addr.port+'/productInfo'},async client=>{
    const args={region:'cn-east-3',cpu:4,memory:8,months:12,quantity:3}
    const result=await call(client,'estimate_price',args)
    assert.equal(result.source,'catalog')
    assert.equal(result.items[0].totalCny,5754.24)
    assert.match(requests[0],/^\/productInfo\?.*region=cn-east-3/)
    const failure=await client.callTool({name:'estimate_price',arguments:args})
    assert.equal(failure.isError,true)
    assert.match(JSON.stringify(failure.content),/503/)
    assert.equal(requests.length,2)
  })
})

const region='cn-test-7'
test('自定义目录不使用默认公网询价地址，旧来源配置明确报错',()=>{
  const entry=fileURLToPath(new URL('../mcp-server.ts',import.meta.url))
  for(const [backend,message] of [['http','PRICE_URL'],['unsupported','DATA_PROVIDER']]){
    const proc=spawnSync(process.execPath,[entry],{encoding:'utf8',windowsHide:true,timeout:15000,
      env:{...process.env,CALCULATOR_SOURCE:'live',DATA_PROVIDER:backend,PRICE_URL:'',CALCULATOR_API_BASE:'https://calculator.example.invalid/api'}})
    assert.equal(proc.status,1)
    assert.ok(proc.stderr.includes(message))
    assert.equal(proc.stdout,'')
  }
})
function fixture(){
  const document={global:{[region]:'测试七'},menuInfos:[{subCategoryLists:['ecs','rds','evs','gone','off'].map(urlPath=>({
    urlPath,categoryName:urlPath.toUpperCase(),hideCalculator:urlPath==='gone',hasCalculator:urlPath!=='off',regionOnline:{regionList:[region]}
  }))}]}
  const rows:Record<string,any[]>={
    ecs:[{bucket:'ec2_vm',resourceType:'vm',cloudServiceType:'ec2',resourceSpecCode:'x3e.4u.8g.linux',
      attributes:{type:'normal',cpu:'4BSSUNIT.pluralUnit.23',memshow:'8BSSUNIT.pluralUnit.102 dataInfo_44_',instanceArch:'x86'},
      planList:[{billingMode:'YEARLY',amount:2000,periodNum:1}],periodList:[{periodType:'YEAR',value:1}]}],
    rds:[...['MySQL','PostgreSQL'].map((engine,i)=>({bucket:'instance',resourceSpecCode:'db.'+i,
      attributes:{engine,cores:2+i*2,apiToken:'sensitive',tier:{hidden:true}},
      periodList:[{periodType:'MONTH',periodValueList:[{value:i+1}]}],planList:[{billingMode:'MONTHLY',amount:99}]})),
      {bucket:'disk',attributes:{size:200}},{bucket:'instance',attributes:{type:'hidden'}}],
    evs:[{bucket:'disk',resourceSpecCode:'volume',attributes:{size:100,ssd:true}}]
  }
  return {document,rows}
}
test('HTTP 目录按地域联动筛选，ECS 估价与其他资源分开',{timeout:30000},async t=>{
  const {document,rows}=fixture()
  const urls:URL[]=[]
  const mock=createServer((req,res)=>{
    const url=new URL(req.url!,'http://localhost')
    urls.push(url)
    if(url.pathname==='/internal/api/menuInfo'){res.end(JSON.stringify(document));return}
    const service=url.searchParams.get('urlPath')!
    if(url.pathname!=='/internal/api/productInfo'||!Object.hasOwn(rows,service)){res.writeHead(404);res.end();return}
    const product:Record<string,object[]>={}
    for(const {bucket,attributes,...row} of rows[service]){
      (product[bucket]??=[]).push({...row,...attributes})
    }
    res.end(JSON.stringify({product}))
  })
  await new Promise<void>(ok=>mock.listen(0,'127.0.0.1',ok))
  t.after(()=>{mock.close()})
  const addr=mock.address()
  if(!addr||typeof addr==='string')throw Error('no port')
  await session({CALCULATOR_API_BASE:'http://127.0.0.1:'+addr.port+'/internal/api/'},async client=>{
    async function call(name:string,args:object,fail=false){
      const result=await client.callTool({name,arguments:{...args}})
      assert.equal(!!result.isError,fail,JSON.stringify(result.content))
      return result.structuredContent as any
    }
    assert.deepEqual((await call('list_services',{})).services.map((s:any)=>s.service),['ecs','rds','evs'])
    const rds={service:'rds',region}
    assert.equal((await call('describe_service',rds)).status,'select_bucket')
    await call('search_specs',rds,true)
    const result=await call('search_specs',{...rds,bucket:'instance',billingMode:'MONTHLY',filters:[{field:'engine',value:'mysql'}]})
    assert.equal(result.count,1)
    assert.equal(result.canEstimate,false)
    assert.deepEqual(result.periods,{MONTH:[1]})
    assert.deepEqual(result.fields.find((f:any)=>f.field==='cores').options,[2])
    assert.doesNotMatch(JSON.stringify(result),/sensitive|apiToken|planList|amount|tier/)
    const evs={service:'evs',region:'测试七'}
    assert.equal((await call('search_specs',{...evs,filters:[{field:'size',op:'gte',value:102}]})).count,0)
    assert.equal((await call('search_specs',{...evs,filters:[{field:'ssd',value:true}]})).count,1)
    await call('search_specs',{...evs,filters:[{field:'bad',value:1}]},true)
    await call('search_specs',{...evs,cpu:1},true)
    await call('estimate_price',{...rds,cpu:4,memory:8},true)
    await call('estimate_price',{region:'cn-invalid-99',cpu:4,memory:8,months:12},true)
    const price=await call('estimate_price',{region,cpu:4,memory:8,months:12,quantity:3})
    assert.equal(price.dataProvider,'http')
    assert.equal(price.items[0].totalCny,6000)
  })
  for(const url of urls){
    assert.equal(url.searchParams.get('sign'),'common')
    if(url.pathname.endsWith('menuInfo'))assert.equal(url.searchParams.get('language'),'zh-cn')
    else{
      assert.equal(url.searchParams.get('region'),region)
      assert.equal(url.searchParams.get('tag'),'general.online.portal')
      assert.equal(url.searchParams.get('tab'),'calc')
    }
  }
})
