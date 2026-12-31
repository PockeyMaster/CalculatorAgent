export const regions = { '上海': 'cn-east-3', '北京': 'cn-north-4', '广州': 'cn-south-1' } as const
export type Need = {
  region?: keyof typeof regions
  cpu?: number
  memory?: number
  cpuMin?: boolean
  memoryMin?: boolean
  quantity?: number
  months?: number
  disk?: number
  budget?: number
  arch?: 'x86' | 'ARM' | '不限'
  family?: string
}
export class InputError extends Error {}
const ranges = {cpu:[1,1024], memory:[1,8192], quantity:[1,100], months:[1,36], disk:[0,32768], budget:[0,100000000]}
export function validate(input: unknown): Need {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('需求格式有误，请重新描述。')
  for (const [key, value] of Object.entries(input)) {
    if (Object.hasOwn(ranges,key)) {
      const [lo,hi] = ranges[key as keyof typeof ranges]
      if (typeof value === 'number' && Number.isSafeInteger(value) && value>=lo && value<=hi) continue
    } else if (key==='region' && typeof value==='string' && Object.hasOwn(regions,value)) continue
    else if (key==='arch' && ['ARM','x86','不限'].includes(String(value)) && typeof value==='string') continue
    else if (key==='family' && typeof value==='string' && /^(?:不限|[a-z][a-z0-9_-]{0,20})$/i.test(value)) continue
    else if (['cpuMin','memoryMin'].includes(key) && typeof value==='boolean') continue
    throw new InputError('无法识别参数 '+key+'，请输入有效的正整数或支持的选项。')
  }
  const n = input as Need
  if (n.months && n.months>11 && n.months%12) throw new InputError('支持 1–11 个月或 1–3 整年。')
  if (n.disk && n.disk<40) throw new InputError('演示系统盘支持 40–32768 GB。')
  return n
}
