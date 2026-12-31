import {csv, duration, money, scope, total} from './cart.js'
const $=s=>document.querySelector(s)
const source=$('#source'), parser=$('#parser'), input=$('textarea'), thread=$('#thread'), historyBox=$('#history')
let cart=[],need={},busy=false,latest=[]
const key=()=> 'ecs.cart.v1.'+source.value
function element(tag,text,cls){
  const el=document.createElement(tag)
  if(text!==undefined)el.textContent=text
  if(cls)el.className=cls
  return el
}
function button(label,fn,cls){
  const b=element('button',label,cls)
  b.onclick=fn
  return b
}
function describe(i){
  return i.region+' · '+i.cpu+' 核 '+i.memory+'G · '+i.quantity+' 台 × '+duration(i.months)
}
function renderCart(){
  const list=$('#cart')
  list.replaceChildren()
  $('#count').textContent=cart.length
  $('#total').textContent=money(total(cart))
  $('#export').disabled=$('#clear').disabled=!cart.length
  if(!cart.length){
    const empty=element('div',undefined,'empty')
    empty.innerHTML='<svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="35" fill="#eff4fc"/><g fill="white" stroke="#99afd7" stroke-width="2"><rect x="23" y="15" rx="4" width="28" height="37" transform="rotate(10 37 34)"/><rect x="18" y="21" rx="4" width="29" height="36"/><path d="M25 31h15m-15 7h11m-11 7h8"/></g><circle cx="48" cy="49" r="10" fill="#5e82e7"/><path d="M43 49h10m-5-5v10" stroke="white" stroke-width="2"/></svg><b>还没有添加方案</b><p>选好规格后，点击「加入清单」</p>'
    list.append(empty)
  }
  cart.forEach((i,idx)=>{
    const line=element('div',undefined,'line')
    const remove=button('×',()=>{cart.splice(idx,1);saveCart()},'remove')
    remove.setAttribute('aria-label','移除第 '+(idx+1)+' 项')
    line.append(remove,element('b',i.family+' · '+i.arch),element('p',describe(i)),
      element('p',scope(i)),element('strong',money(i.total)))
    list.append(line)
  })
}
function saveCart(){
  try{localStorage.setItem(key(),JSON.stringify(cart))}catch{$('.summary small').textContent='浏览器存储不可用，请及时导出'}
  renderCart()
}
$('#clear').onclick=()=>{if(confirm('清空当前数据源的报价清单？')){cart=[];saveCart()}}
$('#export').onclick=()=>{
  const a=element('a')
  a.href=URL.createObjectURL(new Blob([csv(cart)],{type:'text/csv;charset=utf-8;'}))
  a.download='ECS-'+source.value+'-报价清单.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function reset(){
  need={}
  latest=[]
  thread.replaceChildren()
  $('#conditions').replaceChildren()
  $('#welcome').hidden=false
  input.value=''
  historyBox.scrollTop=0
  input.focus()
}
function init(){
  reset()
  const live=source.value!=='demo'
  $('#notice').textContent={
    catalog:'实时读取华为云目录 · 仅估算计算实例，未核验库存、活动资格和成交价。',
    live:'在线询价试验 · 仅计算实例，报价需复核，不代表库存或成交价。',
    snapshot:'2026-12-31 上海一目录快照 · 仅 4 核 8G / 16G 样本，非实时成交价。',
    demo:'演示费率，非官网报价 · 默认 1 台、1 个月，仅含实例及明确指定的系统盘。'
  }[source.value]
  const examples=source.value==='snapshot'?[
    ['多台比价','上海 4核8G，3 台，包一年'],
    ['跨年比价','上海 x86，4核16G，买 2 年'],
    ['限定架构','上海 ARM 4核8G，包 6 个月']
  ]:[
    ['多台比价','上海 4核8G，3 台，包一年'],
    ['限定预算',live?'北京 8核16G，买 6 个月，总预算 5000 元':'北京 4核8G，系统盘 100G，包一年，预算 3000 元'],
    ['限定架构','广州 x86，至少 4 核 16G，2 台，包月']
  ]
  $('#examples').replaceChildren()
  for(const [label,text] of examples){
    const b=button('',()=>send(text),'example')
    b.append(element('span',label),element('div',text),element('i','↗'))
    $('#examples').append(b)
  }
  try{cart=JSON.parse(localStorage.getItem(key())||'[]').filter(i=>i.source===source.value&&Number.isSafeInteger(i.total))}catch{cart=[]}
  renderCart()
}
function conditions(){
  const n=need
  const chips=[n.region,n.cpu&&(n.cpuMin?'≥ ':'')+n.cpu+' 核',n.memory&&(n.memoryMin?'≥ ':'')+n.memory+'G',
    n.arch,n.family,(n.quantity||1)+' 台',duration(n.months||1),n.disk?'系统盘 '+n.disk+'G':'仅实例',n.budget?'预算 ¥'+n.budget:'']
  $('#conditions').replaceChildren(...chips.filter(Boolean).map(t=>element('span',t)))
}
function answer(box,data){
  box.replaceChildren(element('p',data.message))
  if(data.status==='error')box.classList.add('error')
  latest=data.items
  for(const [index,i] of data.items.entries()){
    const row=element('div',undefined,'offer')
    const info=element('div')
    info.append(element('b',(index+1)+'. '+i.family+' · '+i.arch+'  /  '+i.cpu+' 核 '+i.memory+'G'),
      element('small',i.region+' · '+i.quantity+' 台 × '+duration(i.months)+' · '+scope(i)))
    if(i.source!=='demo')info.append(element('small',i.code))
    if(i.source==='live'&&i.catalogTotal)info.append(element('small','目录估算 '+money(i.catalogTotal)+' · 右侧为询价结果'))
    const add=button('加入清单',()=>{
      cart.push(i)
      saveCart()
      add.disabled=true
      add.textContent='已加入 ✓'
      setTimeout(()=>{add.textContent='加入清单';add.disabled=false},1300)
    },'add')
    row.append(info,element('strong',money(i.total)),add)
    box.append(row)
  }
  const options=data.alternatives||[]
  for(const opt of options)box.append(button(opt,()=>send(opt),'suggest'))
  if(data.items.length)box.append(element('small','全周期总价，不含公网、数据盘及付费镜像。可说「内存改成 16G」或「第一个加入清单」。'))
}
function cartCommand(text){
  const cmd=text.replace(/[\s。，！]/g,'')
  if(/^(?:帮我)?导出(?:报价)?(?:清单|CSV|Excel)?$/i.test(cmd)){
    if(!cart.length)return '清单还是空的，请先加入一个方案。'
    $('#export').click()
    return '已发起 CSV 下载，可用 Excel 打开。'
  }
  const select=cmd.match(/^(?:帮我)?(?:把|将|选择|选|要)?(?:方案)?第?([一二三123])(?:个|项|种)?(?:方案)?(?:加到|加入|添加到)(?:报价)?清单$/)
  if(!select)return ''
  const item=latest[Number(select[1]||0)-1]||latest['一二三'.indexOf(select[1])]
  if(!item)return '请从最近一次报价中选择已有的方案。'
  cart.push(item)
  saveCart()
  return '已加入 '+item.family+'，'+describe(item)+'。清单合计 '+money(total(cart))+'。'
}
async function send(text) {
  if(!text.trim()||busy)return
  busy=true
  for(const b of [source,parser,$('#reset'),$('#send')])b.disabled=true
  $('#welcome').hidden=true
  input.value=''
  const question=element('div',text,'user')
  const box=element('div','正在筛选规格并核算费用…','reply')
  thread.append(question,box)
  historyBox.scrollTop=historyBox.scrollHeight
  try{
    const reply=cartCommand(text)
    if(reply){box.textContent=reply;return}
    latest=[]
    const data=await requestQuote({message:text,need,source:source.value,model:parser.value==='model'})
    need=data.need
    conditions()
    answer(box,data)
  }catch(e){box.textContent=e.message==='Failed to fetch'?'连接失败，请检查本地服务。':e.message;box.classList.add('error')}
  finally{
    for(const b of [source,parser,$('#reset'),$('#send')])b.disabled=false
    busy=false
    historyBox.scrollTop=historyBox.scrollHeight
    input.focus({preventScroll:true})
  }
}
$('#reset').onclick=reset
source.onchange=init
parser.onchange=()=>{$('#mode').textContent=parser.value==='model'?'模型解析 · 需求将发往配置的模型服务':'本地解析 · Enter 发送'}
$('form').onsubmit=e=>{e.preventDefault();send(input.value)}
input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send(input.value)}}
const offline=typeof offlineQuote==='function'
if(offline) {
  source.replaceChildren(new Option('上海一快照','snapshot'),new Option('模拟数据','demo'))
  source.value='snapshot'
} else {
  fetch('/api/status').then(r=>r.json()).then(d=>{parser.hidden=!d.modelAvailable}).catch(()=>{})
}
init()
async function requestQuote(payload){
  if(offline)return offlineQuote(payload)
  const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
  const data=await res.json()
  if(!res.ok)throw new Error(data.error)
  return data
}
