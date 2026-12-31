import { InputError } from './core/need.ts'
import type { CatalogQuery, Request, Spec } from './quote.ts'

type Period = { periodType: string, value?: number, periodValueList?: {value:number}[] }
type Plan = { billingMode:string, periodNum?:number, amount?:number, feeInstallMode?:string, planType?:string, condition?:unknown, divisionList?:unknown[] }

function supportsPeriod(periods:Period[],unit:string,count:number) {
  return periods.some(p=>p.periodType===unit && (Number(p.value)===count||
    p.periodValueList?.some(v=>Number(v.value)===count)))
}

// For prepaid ECS an exact multi-year plan already includes all years.
// Monthly plans can repeat only inside the SKU's published period list.
function choosePlan(plans:Plan[],yearly:boolean,count:number) {
  const mode=yearly?'YEARLY':'MONTHLY'
  const candidates=plans.filter(p=>p.billingMode===mode&&!p.feeInstallMode&&
    p.condition==null&&!p.divisionList?.length&&(!p.planType||p.planType==='PRICEPLAN'))
  return candidates.find(p=>Number(p.periodNum??1)===count)
    ?? (!yearly?candidates.find(p=>Number(p.periodNum??1)===1):undefined)
}

function numeric(value:unknown) {
  const part=String(value??'').trim().match(/^(\d+)(?=$|\s|BSSUNIT\.|GB|核)/i)
  return part?Number(part[1]):0
}
export function normalizeCatalog(data:any,n:CatalogQuery):Spec[]{
  const rows=data?.product?.ec2_vm
  if(!Array.isArray(rows))return []
  const yearly=n.months>=12
  const count=yearly?n.months/12:n.months
  const out:Spec[]=[]
  for(const raw of rows){
    if(!raw||!Array.isArray(raw.planList)||!raw.resourceType||!raw.cloudServiceType)continue
    const code=String(raw.resourceSpecCode||'')
    if(!/^[a-z0-9_-]+\.[a-z0-9._-]+\.linux$/i.test(code))continue
    const attrs=raw.productData||raw.attributes||raw
    if([raw.type,attrs.type].some(t=>t&&t!=='normal'))continue
    const cpu=numeric(attrs.cpu),memory=numeric(attrs.memshow)||numeric(attrs.mem)
    if(!cpu||!memory)continue
    const idx=raw.periodList
    if(idx!=null){
      const periods=Array.isArray(idx)?idx:data.period?.ec2_vm?.[idx]
      if(!Array.isArray(periods)||!supportsPeriod(periods,yearly?'YEAR':'MONTH',count))continue
    }
    const plan=choosePlan(raw.planList,yearly,count)
    if(!plan)continue
    const family=String(attrs.series||code.split('.')[0]).toLowerCase()
    const archName=attrs.instanceArch||attrs.arch
    const arch=/arm|鲲鹏|aarch64/i.test(archName)?'ARM':/x86|amd|intel/i.test(archName)?'x86':'未知'
    const price=Number(plan.amount)
    const catalogCents=Number.isFinite(price)&&price>0
      ?Math.round(price*100)*(count/Number(plan.periodNum??1)):undefined
    out.push({code,cpu,memory,family,arch,catalogCents,raw:{...raw,plan}})
  }
  return out
}

export async function directoryQuote(n:Request,s:Spec){
  if(!s.catalogCents)throw new InputError('该计划没有可计算的目录价。')
  return s.catalogCents*n.quantity
}
