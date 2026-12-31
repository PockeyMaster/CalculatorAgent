import { InputError } from './src/intent.ts'

const model='deepseek-flash'
export async function checkDeepSeek(key:string, http=fetch){
  if(!key || /\s/.test(key))throw new InputError('请在本机输入有效的新密钥。')
  const response=await http('https://api.deepseek.com/models',{
    headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(12000)
  })
  if(response.status===401||response.status===403)throw new InputError('鉴权失败，请检查密钥和权限。')
  if(!response.ok)throw new InputError('读取 DeepSeek 模型列表失败，HTTP '+response.status)
  const result:any=await response.json()
  if(!result.data?.some((entry:any)=>entry?.id===model))throw new InputError('当前账号未返回 deepseek-flash 模型。')
}

if(import.meta.main){
  try{
    await checkDeepSeek(process.env.MODEL_KEY||'')
    process.env.MODEL_URL='https://api.deepseek.com/chat/completions'
    process.env.MODEL_NAME=model
    const {server}=await import('./server.ts')
    delete process.env.MODEL_KEY
    server.once('error',()=>{console.error('无法启动本地服务，请检查 3210 端口是否被占用。');process.exitCode=1})
    server.listen(3210,'127.0.0.1',()=>{
      console.log('模型列表验证成功。打开 http://127.0.0.1:3210/ 并选择「模型解析」。关闭此窗口即停止服务。')
    })
  }catch(e){
    console.error(e instanceof InputError?e.message:'无法访问 DeepSeek，请检查网络后重试。')
    process.exitCode=1
  }
}
