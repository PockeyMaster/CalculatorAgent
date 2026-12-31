import { regions, InputError } from './core/need.ts'
import type { Provider, Request, Spec } from './quote.ts'
import { normalizeCatalog, directoryQuote } from './catalog.ts'
export { normalizeCatalog }

const origin='https://portal.huaweicloud.com'
const apiBase=process.env.CALCULATOR_API_BASE??origin+'/api/calculator/rest/cbc/portalcalculatornodeservice/v4/api'
const productUrl=process.env.PRODUCT_URL||apiBase.replace(/\/+$/,'')+'/productInfo'
export function requirePriceEndpoint(){
  if((process.env.CALCULATOR_API_BASE||process.env.PRODUCT_URL||process.env.MENU_URL)&&!process.env.PRICE_URL)
    throw new InputError('自定义目录使用 live 时请指定 PRICE_URL。')
}
const priceUrl=process.env.PRICE_URL||origin+'/api/cbc/global/rest/BSS/billing/ratingservice/v2/inquiry/resource?servieName=ecs'

export function regionId(value:string) {
  return Object.hasOwn(regions,value)?regions[value as keyof typeof regions]:value
}

export function priceRequest(n:Request,s:Spec) {
  const r=s.raw,p=r.plan
  const product={id:'ecs-'+Date.now(),cloudServiceType:r.cloudServiceType,resourceType:r.resourceType,
    resourceSpecCode:s.code,productNum:1,...(p.skuCode&&p.productId?{skuCode:p.skuCode,productId:p.productId}:{})}
  return {regionId:regionId(n.region),chargingMode:0,periodType:n.months>=12?3:2,
    periodNum:n.months>=12?n.months/12:n.months,subscriptionNum:n.quantity,
    siteCode:r.siteCode||p.siteCode||'HWC',availableZoneId:r.locationCode||r.location_code||undefined,productInfos:[product]}
}
export async function readPortal(endpoint:'menuInfo'|'productInfo',params:Record<string,string>,http=fetch):Promise<any>{
  let url:URL
  try{
    url=new URL(endpoint==='menuInfo'?(process.env.MENU_URL||new URL('./menuInfo',productUrl)):productUrl)
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error()
  }catch{throw new InputError(endpoint+' 地址无效，请检查计算器接口配置。')}

  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v)
  try{
    const response=await http(url,{credentials:'omit',signal:AbortSignal.timeout(20000)})
    if(!response.ok)throw new InputError('无法读取在线规格，'+endpoint+' 返回 HTTP '+response.status+'。')
    return await response.json()
  }catch(e){
    if(e instanceof InputError)throw e
    const reason=e instanceof SyntaxError?'响应不是 JSON':e instanceof Error&&e.name==='TimeoutError'?'请求超时':
      ['ENOTFOUND','EAI_AGAIN'].includes((e as any)?.cause?.code)?'域名解析失败':'网络连接失败'
    throw new InputError('无法读取在线规格，'+endpoint+' '+reason+'。请检查网络或接口地址。')
  }
}

export function online(http=fetch):Provider{
  return {
    async catalog(n){
      const data=await readPortal('productInfo',{urlPath:'ecs',tag:'general.online.portal',region:regionId(n.region),tab:'calc',sign:'common'},http)
      if(!Array.isArray(data?.product?.ec2_vm)||!data.product.ec2_vm.length)
        throw new InputError('productInfo 缺少非空的 product.ec2_vm 目录。')
      const rows=normalizeCatalog(data,n)
      if(!rows.length)throw new InputError('目录已返回，但该周期没有可识别的常规 Linux 计划。可试试包月或包一年。')
      return rows
    },
    async quote(n,s){
      requirePriceEndpoint()
      const response=await http(priceUrl,{method:'POST',credentials:'omit',headers:{'content-type':'application/json'},
        body:JSON.stringify(priceRequest(n,s)),signal:AbortSignal.timeout(4000)})
      if(!response.ok)throw new Error()
      const data:any=await response.json()
      if(data.error_code||data.errorCode||data.currency&&data.currency!=='CNY'||!Number(data.amount))throw new Error()
      return Math.round(Number(data.amount)*100)
    }
  }
}
export function directory(http=fetch):Provider{
  return {catalog:online(http).catalog,quote:directoryQuote}
}

