import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { Script } from 'node:vm'
function read(file){return readFileSync(new URL(file,import.meta.url),'utf8')}
function inline(file){
  const js=file.endsWith('.ts')?stripTypeScriptTypes(read(file)):read(file)
  return js.replace(/^(?:import .*|export \{.*\} from .*)$/gm,'').replace(/^export /gm,'')
}
const scripts=['src/core/need.ts','src/intent.ts','src/quote.ts','src/catalog.ts','src/snapshot.ts','public/cart.js','public/app.js'].map(inline)
scripts.push('async function offlineQuote({message,need,source}){const next=await interpret(message,need);return {need:next,...await resolve(next,source,source==="snapshot"?snapshot:demo)}}')
const bundle='"use strict";\n'+scripts.join('\n')
new Script(bundle)
const html=read('public/index.html')
  .replace('<link rel="stylesheet" href="/style.css">',()=>'<style>'+read('public/style.css')+'</style>')
  .replace('<script type="module" src="/app.js"></script>',()=>'<script>'+bundle.replaceAll('</script','<\\/script')+'</script>')
writeFileSync(new URL('./CalculatorAgent.html',import.meta.url),html)
