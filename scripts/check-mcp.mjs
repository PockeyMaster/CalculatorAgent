import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

// Only Node built-ins, so an offline client machine can test the distribution.
const entry = fileURLToPath(new URL('../dist/calculator-mcp.mjs',import.meta.url))
const http=process.argv[2]==='--http'
if(process.argv.length>(http?3:2))throw Error('用法: node scripts/check-mcp.mjs [--http]')
const env={...process.env,DATA_PROVIDER:http?'http':'snapshot',CALCULATOR_SOURCE:http?'catalog':'snapshot'}
const child=spawn(process.execPath,[entry],{
  windowsHide:true,env,stdio:['pipe','pipe','inherit']
})
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
const timer=setTimeout(()=>child.kill(),http?180000:15000)
let id=0
function send(message){ child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n') }
async function request(method,params){
  send({id:++id,method,params})
  const {value,done}=await lines.next()
  assert.ok(!done,'MCP 在响应前退出，请检查 Node 版本和安装目录')
  const response=JSON.parse(value)
  assert.equal(response.id,id)
  if(response.error)throw Error(response.error.message)
  return response.result
}
try {
  const init=await request('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'calculator-check',version:'1'}})
  send({method:'notifications/initialized'})
  const {tools}=await request('tools/list',{})
  assert.deepEqual(tools.map(t=>t.name).sort(),['describe_service','estimate_price','list_services','search_specs'])
  const call=async(name,args)=> {
    const result=await request('tools/call',{name,arguments:args})
    if(result.isError)throw Error(result.content[0].text)
    return result.structuredContent
  }
  if(http){
    const list=await call('list_services',{})
    assert.equal(list.dataProvider,'http')
    assert.ok(list.services.length,'菜单缺少可用服务')
    console.log('HTTP','| services',list.services.length)
    const selected=list.services.filter(s=>['ecs','rds','evs'].includes(s.service))
    for(const {service} of selected.length?selected:list.services.slice(0,1)){
      const meta=await call('describe_service',{service})
      const region=process.env.CHECK_REGION||Object.keys(meta.regions)[0]
      const result=await call('describe_service',{service,region})
      const bucket=result.groups[0]?.bucket
      if(!bucket)throw Error(service+' '+region+' 无已发布的非空分组，请检查服务地址和地域')
      const specs=await call('search_specs',{service,region,bucket,limit:1})
      assert.ok(specs.items.length)
      console.log(service,region,'| groups',result.groups.length,'|',bucket,'| rows',specs.count,'| fields',specs.fields.length)
    }
    console.log('PASS HTTP 只读目录查询')
  }else{
    assert.equal((await call('list_services',{})).services[0].service,'ecs')
    assert.equal((await call('describe_service',{service:'ecs'})).source,'snapshot')
    const filter={region:'cn-east-3',cpu:4,memory:8,months:12}
    assert.equal((await call('search_specs',filter)).count,26)
    const estimate=await call('estimate_price',{...filter,quantity:3})
    assert.equal(estimate.items[0].totalCny,1387.2)
    assert.equal(estimate.source,'snapshot')
    console.log('PASS',init.serverInfo.name,init.protocolVersion,'| 4 tools | 26 SKUs | snapshot CNY',estimate.items[0].totalCny.toFixed(2))
  }
} catch(error) {
  console.error('FAIL',error.message)
  process.exitCode=1
} finally {
  clearTimeout(timer)
  child.stdin.end()
  child.kill()
}
