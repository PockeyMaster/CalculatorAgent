import { build } from 'esbuild'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const result = await build({
  entryPoints: ['mcp-server.ts'], platform: 'node', target: 'node22',
  bundle: true, format: 'esm', outfile: 'dist/calculator-mcp.mjs',
  metafile:true, minify:true, legalComments:'inline',
  banner:{js:"import { createRequire as createNodeRequire } from 'node:module';const require=createNodeRequire(import.meta.url);"}
})
const sources=Object.keys(result.metafile.outputs['dist/calculator-mcp.mjs'].inputs)
if(sources.some(path=>/^src\/(intent|adapters)\.ts$/.test(path)))throw Error('模型模块不应进入 MCP 启动包')
const packages=new Set()
for(const path of sources){
  const match=path.match(/^(.+\/)?node_modules\/((?:@[^/]+\/)?[^/]+)\//)
  if(match)packages.add(match[0])
}
const notices=[]
for(const folder of [...packages].sort()){
  const meta=JSON.parse(await readFile(join(folder,'package.json'),'utf8'))
  const license=(await readdir(folder)).find(file=>/^licen[cs]e(-MIT)?(\.(txt|md))?$/i.test(file))
  if(!license)throw Error('Missing license: '+meta.name)
  notices.push(meta.name+' '+meta.version+'\n'+await readFile(join(folder,license),'utf8'))
}
await writeFile('dist/THIRD-PARTY-NOTICES.txt',notices.join('\n\n'))
console.log('MCP bundle built, '+packages.size+' third-party packages.')
