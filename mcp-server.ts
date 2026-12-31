import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createCalculatorServer } from './src/mcp/server.ts'

// stdout belongs to the protocol. Diagnostics must go to stderr.
try {
  const server = createCalculatorServer(process.env.CALCULATOR_SOURCE)
  await server.connect(new StdioServerTransport())
  process.stdin.once('end',()=>{void server.close()})
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Calculator MCP 启动失败')
  process.exitCode = 1
}
