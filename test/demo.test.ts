import test from 'node:test'
import assert from 'node:assert/strict'
import { interpret, validate } from '../src/intent.ts'
import { demo, resolve, type Request } from '../src/quote.ts'
import { online } from '../src/adapters.ts'
import { csv,total } from '../public/cart.js'
import { server } from '../server.ts'

const example='上海 3 台 4 核 8G，系统盘 100G，包一年，预算 1 万'
const run=async(s:string)=>resolve(await interpret(s,{}),'demo',demo)
test('多轮修改只更新点名的条件',async()=>{
  const a=await interpret(example,{})
  assert.deepEqual(a,{region:'上海',quantity:3,cpu:4,cpuMin:false,memory:8,memoryMin:false,disk:100,months:12,budget:10000})
  const b=await interpret('内存改成16G',a)
  assert.deepEqual(b,{...a,memory:16})
  assert.equal((await interpret('去掉系统盘',b)).disk,0)
  assert.equal((await interpret('预算不限',b)).budget,0)
  assert.equal((await interpret('改成两台，买半年',b)).months,6)
})
test('紧凑写法与系统盘前后顺序',async()=>{
  for(const s of ['上海3台4核8G系统盘100G一年','上海三台4C8G，100G的硬盘包年','上海三台四核八G，系统盘一百G包一年']){
    const n=await interpret(s,{})
    assert.deepEqual([n.cpu,n.memory,n.disk,n.quantity,n.months],[4,8,100,3,12])
  }
})
test('信息缺失时追问，继续补充可以得到报价',async()=>{
  const n=await interpret('4C8G',{})
  assert.equal((await resolve(n,'demo',demo)).status,'ask')
  const result=await resolve(await interpret('广州',n),'demo',demo)
  assert.equal(result.items.length,3)
  assert.equal(result.items[0].quantity,1)
})
test('预算按总价筛选，价格按分，排序稳定',async()=>{
  const {items}=await run(example)
  assert.equal(items.length,2)
  assert.equal(items[0].total,(16896+5000)*3*12)
  assert.equal(items[1].total,(19200+5000)*3*12)
  assert.equal((await run('北京4核8G，预算100元，包一年')).status,'budget')
})
test('下限、架构、系列、冲突替代',async()=>{
  assert.equal((await interpret('上海 x86 4核 8GB 2台',{})).cpu,4)
  assert.equal((await interpret('上海x864核8G',{})).cpu,4)
  const r=await run('广州 x86，至少4核16G，2台，包月')
  assert.ok(r.items.length>0&&r.items.every(i=>i.cpu>=4&&i.memory>=16&&i.arch==='x86'))
  const c=await run('上海4核8G c7系列')
  assert.deepEqual(c.items.map(i=>i.family),['c7'])
  const fail=await run('北京4核12G')
  assert.equal(fail.status,'none')
  assert.ok(fail.alternatives?.includes('4核8G'))
})
test('拒绝非预期字段、非正整数和不支持的服务',async()=>{
  assert.throws(()=>validate({quantity:-1}))
  assert.throws(()=>validate({price:100}))
  for(const s of ['RDS 2核4G','按需广州4核8G','windows','4核8G 买0台','上海4核8G包13个月'])
    await assert.rejects(()=>interpret(s,{}))
})
test('模拟模型只能提取结构化字段，显式核数优先',async()=>{
  const n=await interpret('四核',{},async()=>({cpu:8}))
  assert.equal(n.cpu,4)
  await assert.rejects(()=>interpret('4核',{},async()=>JSON.parse('{"amount":50}')))
})
test('CSV 保存已选快照，金额和总计一致',async()=>{
  const {items}=await run(example)
  const content=csv(items)
  assert.ok(content.startsWith('\uFEFF'))
  assert.ok(content.includes('演示数据，非官网报价'))
  assert.ok(content.endsWith('"'+(total(items)/100).toFixed(2)+'"'))
  assert.equal(content.split('\r\n').length,4)
})
const request:Request={region:'上海',months:12,quantity:3,cpu:4,memory:8,disk:0}
const product={product:{ec2_vm:[{resourceSpecCode:'c7.xlarge.2.linux',cpu:'4',memshow:'8 GB',cloudServiceType:'ec2',resourceType:'vm',planList:[{billingMode:'RI'},{billingMode:'YEARLY',productId:'123',skuCode:'x'}]}]}}
test('模拟在线契约，使用目录内的年度计划，数量不重复相乘',async()=>{
  const http=async(url:any,options:any)=>{
    if(!options.body){
      assert.equal(url.searchParams.get('region'),'cn-east-3')
      return Response.json(product)
    }
    const payload=JSON.parse(options.body)
    assert.deepEqual([payload.periodType,payload.periodNum,payload.subscriptionNum],[3,1,3])
    assert.equal(payload.productInfos[0].productId,'123')
    return Response.json({amount:'1234.56',currency:'CNY'})
  }
  const r=await resolve(request,'live',online(http))
  assert.equal(r.items[0].total,123456)
})
test('在线失败时禁止回退到模拟价',async()=>{
  const fail=online(async()=>{throw new Error('offline')})
  await assert.rejects(()=>resolve(request,'live',fail),/无法读取在线规格/)
  const bad=online(async(_,o)=>Response.json(o?.body?{amount:0}:product))
  await assert.rejects(()=>resolve(request,'live',bad),/没有取得有效/)
  assert.equal((await resolve({...request,disk:100},'live',fail)).status,'ask')
})
test('本地 HTTP 页面、API 以及错误边界',async t=>{
  await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(()=>{server.close()})
  const address=server.address()
  if(!address||typeof address==='string')throw new Error()
  const url='http://127.0.0.1:'+address.port
  assert.match(await (await fetch(url)).text(),/云价助手/)
  for(const path of ['/style.css','/cart.js','/app.js','/api/status'])assert.equal((await fetch(url+path)).status,200)
  const chat=(message:string,need={})=>fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,need,source:'demo'})})
  const data:any=await (await chat(example)).json()
  assert.equal(data.items.length,2)
  const changed:any=await (await chat('内存改成16G',data.need)).json()
  assert.equal(changed.items[0].memory,16)
  assert.equal((await chat('')).status,400)
  assert.equal((await fetch(url+'/.env')).status,404)
})
