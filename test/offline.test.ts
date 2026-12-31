import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// No browser or network required. Exercise the actual inline bundle with DOM test doubles.
test('单文件包不依赖外部资源，示例、修改、清单、导出和新对话可以串联', async()=>{
  const html=readFileSync(new URL('../CalculatorAgent.html',import.meta.url),'utf8')
  assert.doesNotMatch(html,/<script[^>]*src=|<link[^>]*stylesheet/)
  const script=html.match(/<script>([\s\S]+)<\/script>/)![1]
  const store=new Map()
  let downloaded=false
  class Element {
    children:Element[]=[]
    textContent=''
    value=''
    hidden=false
    classList={add(){}}
    onclick?:()=>unknown
    onchange?:()=>unknown
    tag:string
    constructor(tag:string, value=''){this.tag=tag;this.value=value}
    append(...els:Element[]){this.children.push(...els)}
    replaceChildren(...els:Element[]){this.children=els;if(this.tag==='#source')this.value=els[0].value}
    click(){if(this.tag==='a')downloaded=true;return this.onclick?.()}
    setAttribute(){}
    focus(){}
  }
  const els=new Map<string,Element>()
  function querySelector(s:string){
    if(s.startsWith('#'))assert.ok(html.includes('id="'+s.slice(1)+'"'),s)
    if(!els.has(s))els.set(s,new Element(s))
    return els.get(s)!
  }
  const session=runInNewContext(script+'\n;({send,cart:()=>cart,latest:()=>latest})',{
    document:{querySelector,createElement:(tag:string)=>new Element(tag)},Option:Element,URL,Blob,
    localStorage:{getItem:(k:string)=>store.get(k),setItem:(k:string,v:string)=>store.set(k,v)},
    setTimeout:(cb:()=>void)=>cb()
  })
  const examples=querySelector('#examples').children
  assert.equal(examples.length,3)
  for(const ex of examples){
    querySelector('#reset').click()
    await ex.click()
    assert.ok(session.latest().length>0)
  }
  querySelector('#reset').click()
  await session.send('上海 4核8G，3 台，包一年')
  assert.equal(session.latest()[0].total,138720)
  assert.equal(session.latest()[0].source,'snapshot')
  querySelector('#source').value='demo'
  querySelector('#source').onchange?.()
  await session.send('上海 3 台 4 核 8G，系统盘 100G，包一年，预算 1 万')
  await session.send('第一个加入清单')
  assert.equal(session.cart()[0].memory,8)
  await session.send('内存改成16G')
  assert.equal(session.latest()[0].memory,16)
  assert.equal(session.cart()[0].memory,8)
  await session.send('导出清单')
  assert.equal(downloaded,true)
  querySelector('#reset').click()
  assert.equal(session.cart().length,1)
  assert.equal(session.latest().length,0)
})
