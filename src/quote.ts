import { InputError, type Need } from './core/need.ts'
export type Spec = {code:string, cpu:number, memory:number, arch:string, family:string, monthly?:number, catalogCents?:number, raw?:any}
type QuoteNeed = Omit<Need,'region'> & {region?:string}
export type Request = Required<Pick<QuoteNeed,'region'|'cpu'|'memory'|'quantity'|'months'|'disk'>> & QuoteNeed
export type CatalogQuery = QuoteNeed & {region:string;months:number}
export type Provider = {
  catalog: (n:CatalogQuery)=>Promise<Spec[]>
  quote: (n:Request,s:Spec)=>Promise<number>
}
export const demo:Provider = {
  async catalog(n){
    const families:[string,string,number,number[]][]=[
      ['s6','x86',100,[2,4,8,16]],['c7','x86',128,[2,4,8,16,32]],['kc1','ARM',88,[4,8,16,32]]
    ]
    const specs:Spec[]=[]
    for(const [family,arch,rate,sizes] of families) for(const cpu of sizes) for(const ratio of [2,4,8]){
      const memory=cpu*ratio
      const regional: number=({上海:100,北京:96,广州:102} as Record<string,number>)[n.region]
      specs.push({code:'demo-'+family+'-'+cpu+'c'+memory+'g',cpu,memory,arch,family,
        monthly:Math.round((cpu*3200+memory*800)*rate*regional/10000)})
    }
    return specs
  },
  async quote(n,s){
    return (s.monthly! + n.disk*50)*n.months*n.quantity
  }
}

// Shared by the web quote flow and the MCP discovery and estimate tools.
export async function findSpecs(n:CatalogQuery, provider:Provider){
  const catalog=await provider.catalog(n)
  if(!catalog.length)throw new InputError('未取得可识别的 Linux 实例目录，请检查数据接口或计费周期。')
  const pool=catalog.filter(s=>(!n.arch||n.arch==='不限'||s.arch===n.arch)&&
    (!n.family||n.family==='不限'||s.family===n.family.toLowerCase()))
  const matches=pool.filter(s=>
    (!n.cpu||(n.cpuMin?s.cpu>=n.cpu:s.cpu===n.cpu))&&
    (!n.memory||(n.memoryMin?s.memory>=n.memory:s.memory===n.memory)))
  return {pool,matches}
}
export async function resolve(need:QuoteNeed,source:'demo'|'live'|'catalog'|'snapshot', provider:Provider){
  const missing=[!need.region&&'地域（上海、北京或广州）',!need.cpu&&'核数',!need.memory&&'内存'].filter(Boolean)
  if(missing.length) return {status:'ask',message:'还需要'+missing.join('、')+'。已填写的条件会保留。',items:[]}
  const n={quantity:1,months:1,disk:0,...need} as Request
  if(source!=='demo'&&n.disk) return {status:'ask',message:'当前模式仅支持计算实例。回复「去掉系统盘」可单独查询实例费用。',items:[],alternatives:['去掉系统盘']}
  if(source==='snapshot'&&(n.region!=='上海'||n.cpu!==4||![8,16].includes(n.memory)||n.months===10||n.months===11))
    return {status:'ask',message:'快照只收录上海一 4 核 8G 和 16G 样本，支持 1–9 个月或 1–3 年。',items:[],alternatives:['上海4核8G包一年','上海4核16G包一年']}
  const {pool,matches}=await findSpecs(n,provider)
  if(!matches.length){
    const distance=(s:Spec)=>Math.abs(s.cpu-n.cpu)*8+Math.abs(s.memory-n.memory)
    const alternatives=[...new Set(pool.sort((a,b)=>distance(a)-distance(b)).map(s=>s.cpu+'核'+s.memory+'G'))].slice(0,3)
    return {status:'none',message:alternatives.length?'没有完全匹配的规格。可改为 '+alternatives.join('、')+'，原条件仍保留。':'当前架构或系列没有可选项，可试试「架构不限，系列不限」。',items:[],alternatives}
  }
  const priced=[]
  const subset=source==='live'?matches.sort((a,b)=>(a.catalogCents??Infinity)-(b.catalogCents??Infinity)).slice(0,8):matches
  let failed=0
  for(const s of subset){
    try {
      const total=await provider.quote(n,s)
      if(!Number.isSafeInteger(total)||total<=0)throw new Error('金额无效')
      const {code,cpu,memory,family,arch}=s
      priced.push({code,cpu,memory,family,arch,source,total,catalogTotal:s.catalogCents?s.catalogCents*n.quantity:undefined,quantity:n.quantity,months:n.months,region:n.region,disk:n.disk})
    }catch{failed++}
  }
  if(!priced.length)throw new InputError(source==='live'?'没有取得有效的在线价格，请检查询价接口。可切换「实时目录价」单独查看目录估算。':'没有可用的目录金额，请检查当前周期的计划。')
  priced.sort((a,b)=>a.total-b.total)
  const available=priced.filter(p=>!n.budget||p.total<=n.budget*100)
  const label=source==='snapshot'?'上海一快照估算。':source==='catalog'?'实时目录估算。':source==='live'?'询价接口返回。':''
  const scope=label+(priced.length<matches.length?'匹配 '+matches.length+' 个规格，成功计价 '+priced.length+' 个，仅比较已计价项。':'')
  const counts={matched:matches.length,priced:priced.length,withinBudget:available.length}
  if(!available.length) return {status:'budget',counts,message:scope+'已报价项均超出预算，最低合计 ¥'+(priced[0].total/100).toFixed(2)+'。可以调整台数或取消预算。',items:[],alternatives:['取消预算']}
  const items=available.slice(0,3)
  return {status:'ok',message:scope+'找到 '+available.length+' 个符合条件的方案，按总价从低到高展示'+(available.length>3?'前 3 个':'')+'。'+
    (failed?'有 '+failed+' 个询价失败。':'')+(items.some(i=>i.arch==='ARM')?'ARM 方案需确认软件兼容性。':''),items,counts}
}
