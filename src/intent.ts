import { InputError, regions, validate, type Need } from './core/need.ts'
export { InputError, regions, validate, type Need } from './core/need.ts'
function normalize(message:string) {
  const digits='零一二三四五六七八九'
  return message.normalize('NFKC').replace(/(?<=\d)\s+(?=\d)|(?<=[a-z])\s+(?=[a-z])/gi,',')
    .replace(/\s+/g,'').replace(/两/g,'二')
    .replace(/[零一二三四五六七八九十百千]+(?=个?月|年|台|核|[gGcC]|万|元|块|套)/g, v=>{
      let total=0, digit=0
      for(const c of v) {
        if(digits.includes(c)) digit=digit*10+digits.indexOf(c)
        else {total+=(digit||1)*({十:10,百:100,千:1000}[c]||0);digit=0}
      }
      return String(total+digit)
    })
}
export function localPatch(message:string):Need {
  const s=normalize(message)
  const p:Need={}
  for(const name of Object.keys(regions) as (keyof typeof regions)[]) {
    if(s.includes(name)||s.includes(regions[name])) p.region=name
  }
  const cpu=s.replace(/x86/ig,',').match(/(\d+)(?:个?核|v?cpu|c(?![a-z]))/i) || s.match(/(?:cpu|核数)(?:改成|改为|换成|为|要)?(\d+)/i)
  if(cpu) {p.cpu=+cpu[1];p.cpuMin=/(?:至少|最低|不低于|起步)\d+(?:核|c)|\d+(?:核|c)以上/i.test(s)}
  const d=s.match(/(?:系统盘|硬盘|磁盘|云盘|盘)(?:容量)?(?:改为|改成|换成|加到|为|要|配)?(\d+)(?:gb?|吉)?/i)
    || s.match(/(\d+)gb?(?:的)?(?:系统盘|硬盘|磁盘|云盘|盘)/i)
  if(d) p.disk=Number(d[1])
  if(/(?:去掉|不含|不要|取消|不算)(?:系统盘|硬盘|磁盘)|只算(?:主机|实例)/.test(s))p.disk=0
  const rest=d?s.replace(d[0],''):s
  const mem=rest.match(/(\d+)(?:gb?|吉)(?![a-z])/i)||rest.match(/内存(?:改为|改成|换成|加到|为|要)?(\d+)/)
  if(mem) {p.memory=+mem[1];p.memoryMin=/(?:至少|最低|不低于)(?:\d+(?:核|c))?(?:内存)?\d+g|\d+g(?:b)?以上/i.test(rest)}
  const qty=s.match(/(\d+)(?:台|套)/)
  if(qty)p.quantity=+qty[1]
  const duration=s.match(/(\d+)(年|个?月)/)
  if(duration) p.months=+duration[1]*(duration[2]==='年'?12:1)
  else if(/半年/.test(s))p.months=6
  else if(/包年|年付/.test(s))p.months=12
  else if(/包月|月付/.test(s))p.months=1
  const budget=s.match(/(?:预算|不超过|不高于|控制在|最多)(?:改成|改为|为|是|在)?[¥￥]?(\d+(?:\.\d+)?)(万)?|(\d+(?:\.\d+)?)(万)?(?:块|元)?以内/)
  if(budget){
    p.budget=Number(budget[1]||budget[3])*(budget[2]||budget[4]?10000:1)
    if(!p.budget)throw new InputError('总预算需要大于 0 元。移除上限请说「取消预算」。')
  }
  if(/(?:取消|去掉|不限|不设)预算|预算不限/.test(s))p.budget=0
  if(/x86/i.test(s))p.arch='x86'
  if(/arm|鲲鹏/i.test(s))p.arch='ARM'
  if(/架构不限|不限架构/.test(s))p.arch='不限'
  const family=s.match(/(?:系列(?:改成|换成|改为)?)([a-z]+\d+[a-z]*(?:-[a-z]+\d+)?)|([a-z]+\d+[a-z]*(?:-[a-z]+\d+)?)(?:系列|型)/i)
    ||message.trim().match(/^(?:改用|换成|改成|用|选)?\s*([a-z]+\d+[a-z]*(?:-[a-z]+\d+)?)$/i)
  if(family&&!/^(?:x86|arm64)$/i.test(family[1]||family[2]))p.family=(family[1]||family[2]).toLowerCase()
  if(/系列不限|不限系列/.test(s))p.family='不限'
  return p
}

export async function interpret(message:string, prior:Need, model?: (s:string,n:Need)=>Promise<Need>) {
  const s=normalize(message)
  if(/windows|按需|小时|带宽|公网|数据盘|rds|mysql|redis|数据库|gpu|竞价|包年包月|每月预算|每台预算|月预算|单台预算|数据卷|[0-9]tb/i.test(s))
    throw new InputError('本版仅估算 Linux ECS 包月或包年费用，预算按全部实例的整段周期计算。可另选演示系统盘。')
  if(/深圳|香港|杭州|成都|贵阳|南京|乌兰察布|新加坡|上海二|北京一|北京三|上海2(?!\d|台|核|年|个|月|[cg])/i.test(s))
    throw new InputError('当前仅支持上海一、北京四和广州，请指定其中一个地域。')
  if(/(?:^|[^a-z\d])-\d|[0-9]\.\d+(?:g|核|台|月|年)|\d+(?:核|g)?[至到~\-]\d+|(?:最多|不超过)\d+(?:核|g)/i.test(s.replace(/x86/ig,'')))
    throw new InputError('核数、内存和台数请用正整数。本版支持精确值和「至少」，暂不支持区间。')
  const fixed=localPatch(message)
  const patch=validate(model ? {...validate(await model(message,prior)),...fixed}:fixed)
  if(!Object.keys(patch).length && !/重新报价|再查|最便宜|低价|多少钱|便宜|linux|ecs|服务器/i.test(s))
    throw new InputError('没识别到配置变更。可以说「内存改成 16G」「改成 2 台」或「取消预算」。')
  const next={...prior,...patch}
  if(patch.cpu!==undefined)next.cpuMin=patch.cpuMin??false
  if(patch.memory!==undefined)next.memoryMin=patch.memoryMin??false
  return validate(next)
}
