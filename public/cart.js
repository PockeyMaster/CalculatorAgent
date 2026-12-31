export const money=cents=>'¥'+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export const duration=m=>m%12===0?m/12+' 年':m+' 个月'
export const scope=i=>i.disk?'含 '+i.disk+' GB 演示系统盘':'仅计算实例'
export const total=cart=>cart.reduce((sum,item)=>sum+item.total,0)
export function csv(cart){
  const rows=[['来源','服务','地域','系列','规格标识','架构','核数','内存 GB','系统','系统盘 GB','台数','月数','费用范围（均不含公网、数据盘及付费镜像）','合计 CNY']]
  const labels={catalog:'华为云目录估算',snapshot:'上海一目录快照 2026-12-31',live:'在线试验报价，需复核',demo:'演示数据，非官网报价'}
  for(const i of cart) rows.push([labels[i.source],'ECS',i.region,i.family,i.code,i.arch,i.cpu,i.memory,'Linux',i.disk,i.quantity,i.months,scope(i),(i.total/100).toFixed(2)])
  rows.push(['总计',...Array(12).fill(''),(total(cart)/100).toFixed(2)])
  const escape=v=>'"'+String(v).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n')
}
