import { InputError } from '../core/need.ts'
import { readPortal, regionId } from '../providers.ts'

type Row=Record<string,any>
export type Product={product:Record<string,Row[]>;period?:Record<string,Row[][]>}
export type DataProvider={
  menu:()=>Promise<Row>
  product:(service:string,region:string)=>Promise<Product>
}
export const httpData:DataProvider={
  menu:()=>readPortal('menuInfo',{sign:'common',language:'zh-cn'}),
  product:(urlPath,region)=>readPortal('productInfo',{urlPath,tag:'general.online.portal',region,tab:'calc',sign:'common'})
}

export async function services(data:DataProvider) {
  const menu=await data.menu()
  if(!Array.isArray(menu?.menuInfos))throw new InputError('menuInfo 缺少菜单。')
  const result=new Map<string,{service:string;name:string;regions:Record<string,string>;canEstimate:boolean}>()
  for(const category of menu.menuInfos)for(const sub of category.subCategoryLists??[]){
    const id=sub?.urlPath,ids=sub?.regionOnline?.regionList
    if(!sub?.hasCalculator||sub.hideCalculator||typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)||!Array.isArray(ids))continue
    const item=result.get(id)??{service:id,name:String(sub.categoryName||id).slice(0,120),regions:Object.create(null),canEstimate:id==='ecs'}
    for(const code of ids){
      if(typeof code!=='string'||!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(code))continue
      const label=menu.global?.[code]
      item.regions[code]=typeof label==='string'?label:code
    }
    if(Object.keys(item.regions).length)result.set(id,item)
  }
  return [...result.values()]
}

export async function describe(data:DataProvider,service:string){
  const item=(await services(data)).find(s=>s.service===service)
  if(!item)throw new InputError('当前菜单未开放该服务，请先调用 list_services。')
  return item
}

export function selectRegion(regions:Record<string,string>,value:string){
  const code=regionId(value)
  if(Object.hasOwn(regions,code))return code
  const items=Object.keys(regions).filter(k=>regions[k]===value)
  if(items.length===1)return items[0]
  throw new InputError('该服务未开放此地域或名称不唯一，请按 describe_service 返回的地域代码查询。')
}

type Scalar=number|string|boolean
type Criterion={field:string;op:'eq'|'gte'|'lte';value:Scalar}
type Search={bucket?:string;filters?:Criterion[];billingMode?:string;limit:number;offset:number}
const unsafe=/secret|token|passw|credential|accesskey|privatekey|auth|(?:^|_)key$|url|script|html|description|remark|price|amount|cost|(?:product|sku|plan|tenant|account|user|order)id|^resourceSpecCode$|^(?:constructor|prototype)$/i
function scalar(v:unknown):Scalar|undefined{
  if(typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean')return v
  if(typeof v!=='string'||!v.trim()||v.length>100||/[<>\r\n]/.test(v))return
  const s=v.trim()
  const numeric=s.match(/^(-?(?:0|[1-9]\d*)(?:\.\d+)?)(?:BSSUNIT\.[\w.]+(?:\s+dataInfo_\d+_)?)?$/i)
  return numeric&&Math.abs(Number(numeric[1]))<=Number.MAX_SAFE_INTEGER?Number(numeric[1]):s
}
function attributes(row:Row){
  const source=row.productData??row.attributes??row
  const fields:Record<string,Scalar>=Object.create(null)
  for(const [key,value] of Object.entries(source)){
    if(!/^[a-z][a-z0-9_.-]{0,63}$/i.test(key)||unsafe.test(key))continue
    const parsed=scalar(value)
    if(parsed!==undefined)fields[key]=parsed
  }
  return fields
}
function matches(value:Scalar|undefined,c:Criterion){
  if(value===undefined)return false
  if(c.op==='eq')return String(value).toLowerCase()===String(c.value).toLowerCase()
  if(typeof c.value!=='number')throw new InputError('范围筛选需要数值。')
  return typeof value==='number'&&(c.op==='gte'?value>=c.value:value<=c.value)
}
function visible(row:Row){
  return row&&row.type!=='hidden'&&row.attributes?.type!=='hidden'&&row.productData?.type!=='hidden'&&row.hidden!==true
}
export function inspect(doc:Product,args:Search,includeItems:boolean){
  if(!doc?.product||typeof doc.product!=='object'||Array.isArray(doc.product))throw new InputError('productInfo 缺少规格目录。')
  const groups=Object.entries(doc.product).filter(([name,rows])=>Array.isArray(rows)&&/^[a-z0-9_.-]{1,128}$/i.test(name))
    .map(([bucket,rows])=>({bucket,count:rows.filter(visible).length})).filter(g=>g.count)
  const bucket=args.bucket??(groups.length===1?groups[0].bucket:undefined)
  if(!bucket){
    if(groups.length>1&&(includeItems||args.filters?.length||args.billingMode))throw new InputError('存在多个资源分组，请先调用 describe_service 并指定 bucket。')
    return {groups,status:groups.length?'select_bucket':'none',items:[]}
  }
  if(!groups.some(g=>g.bucket===bucket))throw new InputError('没有该资源分组，请查看 describe_service。')
  const rows=doc.product[bucket].filter(visible)
  const criteria=args.filters??[]
  const available=new Set<string>(),modes=new Set<string>()
  const fields=new Map<string,Set<Scalar>>()
  const periods=new Map<string,Set<number>>()
  const items:Row[]=[]
  let count=0
  for(const row of rows){
    const attrs=attributes(row)
    for(const f of Object.keys(attrs))available.add(f)
    if(!criteria.every(c=>matches(attrs[c.field],c)))continue
    const plans=Array.isArray(row.planList)?row.planList:[]
    const billingModes=[...new Set<string>(plans.map(p=>p?.billingMode).filter(v=>typeof v==='string'&&v.length<=64))]
    if(args.billingMode&&!billingModes.includes(args.billingMode))continue
    const selectedModes=args.billingMode?[args.billingMode]:billingModes
    for(const mode of selectedModes)modes.add(mode)
    const list=Array.isArray(row.periodList)?row.periodList:doc.period?.[bucket]?.[row.periodList]
    if(Array.isArray(list))for(const p of list){
      const unit=p?.periodType
      if(typeof unit!=='string'||unit.length>32)continue
      for(const v of [p,...(Array.isArray(p.periodValueList)?p.periodValueList:[])]){
        const n=Number(v?.value)
        if(!Number.isFinite(n)||n<=0)continue
        if(!periods.has(unit))periods.set(unit,new Set())
        periods.get(unit)!.add(n)
      }
    }
    for(const [k,v] of Object.entries(attrs)){
      if(!fields.has(k))fields.set(k,new Set())
      fields.get(k)!.add(v)
    }
    if(includeItems&&count>=args.offset&&items.length<args.limit)
      items.push({code:row.resourceSpecCode,attributes:attrs,billingModes:selectedModes})
    count++
  }
  if(criteria.some(c=>!available.has(c.field)))throw new InputError('未知筛选属性，请按 describe_service 的字段名查询。')
  const attributesList=[...fields].map(([field,values])=>{
    const all=[...values],types=[...new Set(all.map(v=>typeof v))]
    if(types.length===1&&types[0]==='number')all.sort((a,b)=>Number(a)-Number(b))
    return {field,types,count:values.size,options:all.slice(0,20)}
  })
  return {groups,bucket,count,status:count?'ok':'none',fields:attributesList,billingModes:[...modes],
    periods:Object.fromEntries([...periods].map(([k,v])=>[k,[...v].sort((a,b)=>a-b)])),
    ...(includeItems?{items,nextOffset:args.offset+args.limit<count?args.offset+args.limit:null}:{})}
}
