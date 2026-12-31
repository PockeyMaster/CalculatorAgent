import test from 'node:test'
import assert from 'node:assert/strict'
import {checkDeepSeek} from '../deepseek.ts'
import {interpret} from '../src/intent.ts'

test('DeepSeek 启动只检查模型列表，错误信息不包含凭据',async()=>{
  const key='unit-test-only'
  await checkDeepSeek(key,async(url,init)=>{
    assert.equal(url,'https://api.deepseek.com/models')
    assert.equal(init?.redirect,'error')
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer '+key)
    return Response.json({data:[{id:'deepseek-flash'}]})
  })
  await assert.rejects(()=>checkDeepSeek(key,async()=>new Response(key,{status:401})),/^Error: 鉴权失败，请检查密钥和权限。$/)
  await assert.rejects(()=>checkDeepSeek(key,async()=>Response.json({data:[]})),/未返回/)
})

test('JSON 模式只提取需求，计费错误不回传上游响应',async()=>{
  process.env.MODEL_URL='https://api.deepseek.com/chat/completions'
  process.env.MODEL_NAME='deepseek-flash'
  process.env.MODEL_KEY='unit-test-only'
  const {extractWithModel}=await import('../src/adapters.ts')
  let payload:any
  const fake:typeof fetch=async(_,init)=>{
    payload=JSON.parse(String(init?.body))
    return Response.json({choices:[{message:{content:'{"memory":16}'}}]})
  }
  const need=await interpret('内存翻倍',{memory:8,cpu:4},(s,n)=>extractWithModel(s,n,fake))
  assert.equal(need.memory,16)
  assert.equal(need.cpu,4)
  assert.equal(payload.response_format.type,'json_object')
  assert.equal(payload.thinking.type,'disabled')
  assert.ok(!JSON.stringify(payload).includes('unit-test-only'))
  await assert.rejects(()=>extractWithModel('查询',{},async()=>new Response('unit-test-only',{status:402})),/余额不足。$/)
})
