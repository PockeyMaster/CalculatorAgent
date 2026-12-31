import { normalizeCatalog, directoryQuote } from './catalog.ts'
import type { Provider } from './quote.ts'

// Shanghai cn-east-3, 2026-12-31. Compact projection of regular Linux SKUs.
// Columns: resourceSpecCode prefix, one month, one year, two years, three years (CNY).
const samples: [number,[string,number,number,number,number][]][]=[
 [8,[
  ['x3e.4u.8g',324,1918.08,2903.04,3732.48],
  ['x1i.4u.8g',324,1918.08,2903.04,3732.48],
  ['ac9s.xlarge.2',275.95,2759.5,4635.96,5463.81],
  ['ac9.xlarge.2',353.13,3517.17,5932.58,6991.97],
  ['x2e.4u.8g',324,1918.08,2903.04,3732.48],
  ['kx1.4u.8g',162,1321.92,2021.76,2566.08],
  ['c9.xlarge.2',390.4,3904,6558.72,7729.92],
  ['x1-c3.xlarge.2',439.1,4215.1,6849.5,7587.1],
  ['at7.xlarge.2',46.24,462.4,924.8,1387.2],
  ['ac8.xlarge.2',369.92,2885.38,4882.94,5726.36],
  ['x1e.4u.8g',324,1918.08,2903.04,3732.48],
  ['kc2.xlarge.2',267.16,2671.6,4488.29,5289.77],
  ['s7n.xlarge.2',313.25,3132.5,5262.6,6202.35],
  ['x1.4u.8g',216,1762.56,2695.68,3421.44],
  ['c7t.xlarge.2',452.1,4521,7595.28,8951.58],
  ['t7.xlarge.2',54.4,544,1088,1632],
  ['s7.xlarge.2',319.64,3196.4,5369.95,6328.87],
  ['ac7.xlarge.2',300.04,3000.4,5040.67,5940.79],
  ['c7.xlarge.2',411,4110,6904.8,8137.8],
  ['t6.xlarge.2',209.5,2095,3519,4148.1],
  ['kc1.xlarge.2',288,2880,4838.4,5184],
  ['c6s.xlarge.2',354,3540,5947.2,7009.2],
  ['c3.xlarge.2',439.1,4215.1,6849.5,7587.1],
  ['s3.xlarge.2',304.3,3043,5112.2,5477.4],
  ['c6.xlarge.2',417.2,4004.4,6507,8260.56],
  ['s6.xlarge.2',304.3,3043,5112.2,6025.14]
 ]],
 [16,[
  ['x3e.4u.16g',432,2799.36,4250.88,5443.2],
  ['x1i.4u.16g',432,2799.36,4250.88,5443.2],
  ['ac9s.xlarge.4',415.14,4151.4,6974.35,8219.77],
  ['c9e.xlarge.4',548.24,5482.4,9210.43,10855.15],
  ['ac9.xlarge.4',465.48,4636.18,7820.06,9216.5],
  ['x2e.4u.16g',432,2799.36,4250.88,5443.2],
  ['kx1.4u.16g',259.2,2115.07,3234.82,4105.73],
  ['c9.xlarge.4',498.4,4984,8373.12,9868.32],
  ['x1-c3.xlarge.4',499.8,4798.4,7797.4,8637.1],
  ['at7.xlarge.4',164.05,1640.5,3281,4921.5],
  ['ac8.xlarge.4',488.08,3807.02,6442.66,7555.48],
  ['x1e.4u.16g',432,2799.36,4250.88,5443.2],
  ['kc2.xlarge.4',393.6,3936,6612.48,7793.28],
  ['s7n.xlarge.4',443.7,4437,7454.16,8785.26],
  ['c7e.xlarge.4',577.28,5772.8,9698.3,11430.14],
  ['x1.4u.16g',324,2643.84,4043.52,5132.16],
  ['t7.xlarge.4',193,1930,3860,5790],
  ['ir7.xlarge.4',676.2,6762,11360.16,13388.76],
  ['s7.xlarge.4',452.76,4527.6,7606.37,8964.65],
  ['ac7.xlarge.4',446.08,4460.8,7494.14,8832.38],
  ['c7.xlarge.4',524.8,5248,8816.64,10391.04],
  ['g6.xlarge.4',3036.4,30364,51011.52,60120.72],
  ['t6.xlarge.4',326.4,3264,5484,6462.72],
  ['d6.xlarge.4',786.2,7862,13208.16,15566.76],
  ['ir3.xlarge.4',614.74,6147.4,10327.63,12171.85],
  ['kc1.xlarge.4',390,3900,6552,7020],
  ['c3.xlarge.4',499.8,4798.4,7797.4,8637.1],
  ['s3.xlarge.4',431.2,4139.6,6726.7,7451.1],
  ['c6.xlarge.4',499.8,4798.4,7797.4,9896.04],
  ['s6.xlarge.4',431.2,4139.6,6726.7,8537.76]
 ]]
]
const snapshotRows=samples.flatMap(([mem,rows])=>rows.map(([spec,...prices])=>({
  resourceSpecCode:spec+'.linux',cloudServiceType:'hws.service.type.ec2',resourceType:'hws.resource.type.vm',
  type:'normal',cpu:'4BSSUNIT.pluralUnit.23',memshow:mem+'BSSUNIT.pluralUnit.102 dataInfo_44_',
  instanceArch:/^(kx1|kc1|kc2)\./.test(spec)?'arm64':'x86',periodList:0,
  planList:prices.map((amount,i)=>({billingMode:i?'YEARLY':'MONTHLY',periodNum:i||1,amount,planType:'PRICEPLAN'}))
})))
const periods=[...Array.from({length:9},(_,i)=>({periodType:'MONTH',value:i+1})),...[1,2,3].map(value=>({periodType:'YEAR',value}))]
export const snapshot:Provider={
  async catalog(n){
    return n.region==='上海'?normalizeCatalog({product:{ec2_vm:snapshotRows},period:{ec2_vm:[periods]}},n):[]
  },
  quote:directoryQuote
}
