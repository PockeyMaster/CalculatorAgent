import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { interpret, validate, InputError } from './src/intent.ts'
import { resolve, demo } from './src/quote.ts'
import { online, directory, extractWithModel, modelAvailable } from './src/adapters.ts'
import { snapshot } from './src/snapshot.ts'
const providers={catalog:directory(),live:online(),snapshot,demo}

const assets=new Map([['/','index.html'],['/app.js','app.js'],['/cart.js','cart.js'],['/style.css','style.css']])
async function payload(req:IncomingMessage) {
  let body=''
  req.setEncoding('utf8')
  for await(const chunk of req){
    body+=chunk
    if(body.length>8192)throw new InputError('输入过长。')
  }
  return JSON.parse(body)
}
export const server=createServer(async (req,res)=>{
  const path=req.url||'/'
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'")
  const json=(status:number,value:unknown)=>{
    res.writeHead(status,{'content-type':'application/json; charset=utf-8'})
    res.end(JSON.stringify(value))
  }
  try{
    if(req.method==='GET'&&assets.has(path)){
      const file=assets.get(path)!
      const data=await readFile(new URL('./public/'+file,import.meta.url))
      res.writeHead(200,{'content-type':(file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html')+'; charset=utf-8'})
      res.end(data)
      return
    }
    if(req.method==='GET'&&path==='/api/status')return json(200,{modelAvailable})
    if(req.method!=='POST'||path!=='/api/chat')return json(404,{error:'找不到该路径'})
    if(!req.headers['content-type']?.startsWith('application/json')||
       (req.headers.origin&&req.headers.origin!=='http://'+req.headers.host))return json(403,{error:'仅接受本页请求'})
    const {message,need={},source='catalog',model=false}=await payload(req)
    if(typeof message!=='string'||!message.trim()||message.length>500||typeof source!=='string'||!Object.hasOwn(providers,source))
      throw new InputError('请用 1–500 字说明需求。')
    if(model&&!modelAvailable)throw new InputError('未配置模型。')
    const next=await interpret(message,validate(need),model?extractWithModel:undefined)
    try {
      const mode=source as keyof typeof providers
      return json(200,{need:next,...await resolve(next,mode,providers[mode])})
    }catch(e){
      if(e instanceof InputError)return json(200,{need:next,status:'error',message:e.message,items:[]})
      throw e
    }
  }catch(e){
    if(e instanceof InputError||e instanceof SyntaxError)return json(400,{error:e instanceof InputError?e.message:'请求格式错误。'})
    json(500,{error:'服务暂时不可用，请重试。'})
  }
})
if(import.meta.main){
  const port=Number(process.env.PORT||3210)
  server.listen(port,'127.0.0.1',()=>console.log('CalculatorAgent http://127.0.0.1:'+port))
}
