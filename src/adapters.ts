import { InputError, type Need } from './core/need.ts'
export { online, directory, normalizeCatalog, priceRequest } from './providers.ts'

const {MODEL_URL, MODEL_NAME, MODEL_KEY}=process.env
export const modelAvailable=Boolean(MODEL_URL&&MODEL_NAME)
export async function extractWithModel(message:string,prior:Need,http:typeof fetch=fetch):Promise<Need>{
  try{
    const deepSeek=MODEL_URL==='https://api.deepseek.com/chat/completions'
    const response=await http(MODEL_URL!,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'content-type':'application/json',...(MODEL_KEY?{authorization:'Bearer '+MODEL_KEY}:{})},
      body:JSON.stringify({model:MODEL_NAME,temperature:0,
        ...(deepSeek?{response_format:{type:'json_object'},thinking:{type:'disabled'},max_tokens:512}:{}),messages:[
        {role:'system',content:'提取 Linux ECS 配置变更，只输出一个 JSON 对象。仅输出本轮明确修改的键。可用键 region(上海/北京/广州)、cpu(核)、memory(GB)、cpuMin和memoryMin(布尔，下限为true)、arch(x86/ARM/不限)、family(系列)、quantity(台)、months(月)、disk(系统盘GB，移除为0)、budget(全周期全部实例人民币总预算，取消为0)。数值用整数。不可猜测其他配置，不支持则返回空对象。'},
        {role:'user',content:JSON.stringify({prior,message})}
      ]})})
    if(!response.ok){
      const reason:Record<number,string>={401:'密钥无效',402:'余额不足',403:'权限不足',429:'请求过于频繁'}
      throw new InputError('模型请求失败，'+(reason[response.status]||'HTTP '+response.status)+'。')
    }
    const data:any=await response.json()
    return JSON.parse(data.choices[0].message.content.replace(/^.*?```(?:json)?\s*|```\s*$/g,''))
  }catch(e){
    if(e instanceof InputError)throw e
    throw new InputError('模型解析失败，请检查网络或模型配置，或切换到本地解析。')
  }
}

