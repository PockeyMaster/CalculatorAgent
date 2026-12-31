import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { InputError, regions, validate } from '../core/need.ts'
import { directory, online, regionId, requirePriceEndpoint } from '../providers.ts'
import { httpData, describe, services, selectRegion, inspect, type DataProvider } from './data.ts'
import { findSpecs, resolve } from '../quote.ts'
import { snapshot } from '../snapshot.ts'

const scope = '仅 Linux ECS 计算实例，不含磁盘、带宽、付费镜像。未确认库存、活动资格或成交价。'
const service=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/i).default('ecs')
const region=z.string().trim().min(1).max(128).describe('优先用 describe_service 返回的地域代码')
const browse={
  bucket:z.string().regex(/^[a-z0-9_.-]{1,128}$/i).optional(),
  filters:z.array(z.strictObject({
    field:z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/i),
    op:z.enum(['eq','gte','lte']).default('eq'),value:z.union([z.number(),z.string().max(100),z.boolean()])
  })).max(16).optional(),
  billingMode:z.string().min(1).max(64).optional()
}
const filters = {
  service:z.literal('ecs').default('ecs'),region,
  cpu: z.number().int().min(1).max(1024).optional().describe('vCPU 核数，默认精确匹配'),
  memory: z.number().int().min(1).max(8192).optional().describe('内存 GB，默认精确匹配'),
  cpuMin: z.boolean().optional().describe('true 表示至少所填核数'),
  memoryMin: z.boolean().optional().describe('true 表示至少所填内存'),
  arch: z.enum(['x86','ARM','不限']).optional(),
  family: z.string().regex(/^(?:不限|[a-zA-Z][a-zA-Z0-9_-]{0,20})$/).optional().describe('如 c7、at7，不指定则跨系列比较'),
  months: z.number().int().min(1).max(36).default(1).describe('月数，1–11 或 12、24、36，以目录支持为准')
}
const search = z.strictObject({
  ...filters,service,...browse,months:filters.months.unwrap().optional(),
  limit: z.number().int().min(1).max(30).default(10),
  offset: z.number().int().min(0).max(100000).default(0)
})
const estimate = z.strictObject({
  ...filters,
  cpu: filters.cpu.unwrap(),
  memory: filters.memory.unwrap(),
  quantity: z.number().int().min(1).max(100).default(1).describe('实例台数'),
  budget: z.number().int().positive().max(100000000).optional().describe('所有实例整个购买周期的人民币预算上限，元')
})

async function parameters<T extends {region:string;cpuMin?:boolean;memoryMin?:boolean;cpu?:number;memory?:number}>(args:T,data?:DataProvider) {
  if (args.cpuMin && !args.cpu) throw new InputError('cpuMin 需要 cpu')
  if (args.memoryMin && !args.memory) throw new InputError('memoryMin 需要 memory')
  const {region,...rest}=args
  validate(rest)
  const known=Object.keys(regions).find(name=>regionId(name)===regionId(region))
  if(!data&&!known)throw new InputError('快照仅支持上海一。')
  // Keep the original productInfo-only path for established HTTP regions.
  const code=data&&!known?selectRegion((await describe(data,'ecs')).regions,region):known!
  return {...rest,region:code}
}
async function reply(action:()=>Promise<Record<string,unknown>>):Promise<CallToolResult> {
  try {
    const result = await action()
    return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result}
  } catch (error) {
    const message = error instanceof InputError ? error.message : '选型服务暂不可用，请稍后重试。'
    return {content:[{type:'text',text:message}],isError:true}
  }
}
export function createCalculatorServer(mode='catalog') {
  if(mode!=='catalog' && mode!=='snapshot' && mode!=='live')throw new InputError('CALCULATOR_SOURCE 仅支持 catalog、snapshot、live')
  const backend=process.env.DATA_PROVIDER??(mode==='snapshot'?'snapshot':'http')
  if(!['http','snapshot'].includes(backend))throw new InputError('DATA_PROVIDER 仅支持 http 或 snapshot，请更新 MCP 配置')
  if((mode==='snapshot'&&backend!=='snapshot')||(mode==='live'&&backend!=='http'))
    throw new InputError('数据源组合冲突，live 仅支持 HTTP。')
  if(mode==='live')requirePriceEndpoint()
  const source=backend==='snapshot'?'snapshot':mode
  const isSnapshot=source==='snapshot'
  const data=isSnapshot?undefined:httpData
  const provider=isSnapshot?snapshot:source==='live'?online():directory()
  const origin={source,dataProvider:backend}
  const details = {
    ...origin, scope,
    pricing: isSnapshot?'2026-12-31 上海一目录快照，仅 4 核 8G / 16G 样本，不代表实时价格。':
      source==='catalog'?'实时 productInfo 目录估算。':'先按目录价选出最多 8 项，再调用询价接口比较成功返回的方案。'
  }
  const server=new McpServer({name:'calculator-agent',version:'0.5.0'},{
    instructions:'先查服务和地域，指定地域后查资源分组和属性，用原字段名筛选。只有 Linux ECS 可估价。每次调用传完整条件，地域和核数、内存未知时先追问。回复需标明来源、范围和总价单位。'
  })
  const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:!isSnapshot}
  server.registerTool('list_services',{
    title:'列出云服务',description:'查看当前可见的计算器服务。canEstimate 表示已实现估价，实际规格需按地域查询。',
    inputSchema:z.strictObject({}),annotations
  },async()=>reply(async()=>{
    if(!data)return {...details,services:[{service:'ecs',name:'弹性云服务器',os:'Linux',canEstimate:true}]}
    const list=await services(data)
    return {...origin,services:list.map(({regions,...s})=>({...s,regionCount:Object.keys(regions).length}))}
  }))

  async function discover(service:string,region:string|undefined,options:Parameters<typeof inspect>[1],search:boolean){
    if(!data)throw new InputError('快照仅支持 ECS 样本，不支持通用属性查询。')
    const item=await describe(data,service)
    const info={...origin,...item,...(item.canEstimate?{estimateRequired:['region','cpu','memory'],pricing:details.pricing}:{}),
      scope:'当前目录属性，仅供筛选，未验证购买页规则或库存。周期为匹配规格的并集，不保证适用每个计费模式。'}
    if(!region){
      if(options.bucket||options.filters?.length||options.billingMode)throw new InputError('查询属性需要地域。')
      return info
    }
    const code=selectRegion(item.regions,region)
    const doc=await data.product(service,code)
    return {...info,region:code,...inspect(doc,options,search)}
  }

  server.registerTool('describe_service',{
    title:'查看地域、资源分组和属性',description:'传 service 查地域，再带 region 查分组。多分组时指定 bucket。fields 列出属性类型和前 20 个选项，可用 filters 联动筛选。',
    inputSchema:z.strictObject({service,region:region.optional(),...browse}),annotations
  },async({service,region,...options})=>reply(async()=>{
    if(data)return discover(service,region,{...options,limit:0,offset:0},false)
    if(service!=='ecs'||region&&regionId(region)!==regions.上海||options.bucket||options.filters||options.billingMode)
      throw new InputError('快照仅支持上海一 ECS 样本。')
    return {...details,service,regions:{上海:regions.上海},estimateRequired:['region','cpu','memory'],
      months:[1,2,3,4,5,6,7,8,9,12,24,36],units:{memory:'GB',budget:'CNY 整段总预算',totalCny:'CNY 整段总价'}}
  }))

  server.registerTool('search_specs',{
    title:'筛选规格',description:'通用目录查询使用 service、region、bucket、filters、billingMode。ECS Linux 预付费选型使用 cpu、memory、arch 等专用参数，两种用法不能混用。',
    inputSchema:search,annotations
  },async({service,limit,offset,bucket,filters,billingMode,region,...args})=>reply(async()=>{
    if(service!=='ecs'||bucket||filters||billingMode){
      if(Object.keys(args).length)throw new InputError('通用查询请用 filters，不能混用 ECS 专用参数。')
      return discover(service,region,{limit,offset,bucket,filters,billingMode},true)
    }
    const query=await parameters({...args,region,months:args.months??1},data)
    if(isSnapshot && (query.region!=='上海'||[10,11].includes(query.months))) {
      throw new InputError('快照仅支持上海一，1–9 个月或 1–3 年。')
    }
    const {matches}=await findSpecs(query,provider)
    matches.sort((a,b)=>a.cpu-b.cpu || a.memory-b.memory || a.code.localeCompare(b.code))
    const values=(key:'cpu'|'memory')=>[...new Set(matches.map(s=>s[key]))].sort((a,b)=>a-b)
    return {
      ...details,query,status:matches.length?'ok':'none',count:matches.length,
      cpuOptions:values('cpu'),memoryGbOptions:values('memory'),
      nextOffset:offset+limit<matches.length?offset+limit:null,
      items:matches.slice(offset,offset+limit).map(({code,family,arch,cpu,memory})=>({code,family,arch,cpu,memory}))
    }
  }))

  server.registerTool('estimate_price',{
    title:'估算 ECS 总价',description:'已知地域、核数、内存时直接使用。按整个购买周期、全部台数合计，返回符合预算的最低三项，金额单位为人民币元。'+details.pricing+scope,
    inputSchema:estimate,annotations
  },async({service:_,...args})=>reply(async()=>{
    const query=await parameters(args,data)
    const result=await resolve(query,source,provider)
    const items=result.items.map(({total,catalogTotal,source:_,disk:__,...spec})=>({
      ...spec,totalCny:total/100,
      ...(source==='live'&&catalogTotal?{catalogTotalCny:catalogTotal/100}:{})
    }))
    return {...details,query,...result,items,currency:'CNY'}
  }))
  return server
}
