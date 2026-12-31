# CalculatorAgent · 多服务规格查询与 ECS 对话估价

## 内网分发与公网目录

独立包使用 Node.js 24 和 stdio。DSH 或 agentcli 在用户机器上启动 MCP，MCP 通过 HTTP 访问现有 CalculatorNodeService。数据由后台集中维护，用户无需本地数据库、npm 安装或个人模型密钥。没有修改后台服务。

1. 内网分发的 MCP 默认请求华为云中国站公网 Portal。客户端机器需要能访问 `https://portal.huaweicloud.com/api/calculator/rest/cbc/portalcalculatornodeservice/v4/api` 下的 `menuInfo` 和 `productInfo`。无需设置 `CALCULATOR_API_BASE`。升级时请清除旧配置中覆盖地址的 CALCULATOR_API_BASE、MENU_URL 和 PRODUCT_URL。
2. 在解压目录执行以下命令。自检通过 stdio 读取菜单，再按实际可见服务抽查 ECS、RDS、EVS 的地域和规格。它不调用计费接口。

```powershell
node scripts/check-mcp.mjs --http
```

3. 使用 `config/mcp.example.json`，将 args 改为独立包入口的实际绝对路径，按客户端格式合并配置并重启。
4. 使用 `list_services` 确认可见服务。若网络受限、接口鉴权或响应格式有误，工具返回错误，不会自动回退到快照。

| 变量 | 说明 |
| --- | --- |
| CALCULATOR_API_BASE | 菜单和产品接口的公共路径。未设置时默认华为云中国站公网目录 |
| PRODUCT_URL、MENU_URL | 分别覆盖完整接口地址。没有 MENU_URL 时按 PRODUCT_URL 的同级路径解析 menuInfo |
| CALCULATOR_SOURCE | 默认 catalog 目录估价，snapshot 为离线样本，live 为实验性独立询价 |
| PRICE_URL | 只在 live 下使用。MCP 配置自定义目录时，live 必须显式配置此项 |
| CHECK_REGION | 仅用于 HTTP 自检，指定抽查服务共用的地域代码 |

### 数据范围与选型步骤

使用中文菜单 `language=zh-cn`、`sign=common`、产品标签 `general.online.portal` 和 `calc` 页签。菜单过滤隐藏和缺少在线地域的服务。读取规格时使用接口返回的属性、计费计划和周期。网页继续使用原有 ECS 流程。

1. 调用 `list_services` 获取 service。每个服务的 canEstimate 标明是否已有估价逻辑。
2. 调用 `describe_service` 传 service 取地域，再传 region 查看 groups。多分组时传 bucket，避免把实例和磁盘属性混在一起。
3. 从 fields 读取实际字段、数据类型、选项数量和最多 20 个示例值。用 filters 传多个条件，按 AND 联动，支持 eq、gte、lte。例子 `{"service":"rds","region":"cn-east-3","bucket":"instance","filters":[{"field":"engine","value":"MySQL"},{"field":"cores","op":"gte","value":4}]}` 使用示意字段，实际以接口返回为准。可传 billingMode 筛选含该计划的规格。periods 是匹配规格所列周期的并集，不能据此保证某个组合可购买。
4. 调用 `search_specs` 分页看匹配项。通用筛选与 ECS 的 cpu、memory、months 等专用参数分开使用。普通 ECS 预付费估价要传地域、核数、内存等专用条件。通用筛选结果不会自动继承到报价中。

当前通用属性取自简短标量字段，不解析页面专用脚本、组件依赖、复杂嵌套属性或库存。RDS、EVS 等服务还需单独核对定价规则和资源组合。

## DSH / agentcli 接入 MCP

项目提供独立的 **stdio MCP Server**，可直接在客户端所在的机器上启动。客户端负责自然语言理解和多轮上下文，四个只读工具直接调用选型和计价代码。无需启动网页、开放端口或配置个人 DeepSeek 密钥。独立启动包只需 Node.js 24，可与完整源码分开使用。

1. 在客户端运行环境解压，进入包含 `dist` 和 `scripts` 的目录。运行 `node scripts/check-mcp.mjs`。该命令固定使用快照，成功时打印 `PASS`、4 个工具、26 条匹配规格及 1387.20 元。
2. 参考 `config/mcp.example.json` 添加本地 stdio 服务。命令为 `node`，参数为 `dist/calculator-mcp.mjs` 在客户端机器上的**绝对路径**。如果客户端找不到 Node，请使用 node 可执行文件的绝对路径。配置片段仅为通用格式，按当前版本的客户端说明合并，保留已有服务。
3. 首次离线联调可以把 `CALCULATOR_SOURCE` 设为 `snapshot`。正式查询使用 `catalog`，默认访问公网 Portal。修改后重启该服务。
4. 让 Agent 查询「上海 4 核 8G，3 台 Linux ECS，包一年，按总费用列出前三项，标明数据来源」。再说「只看 ARM」或「内存改成 16G」。核对调用记录中第二轮仍包含台数、周期、地域等要求。服务不保存会话。

| 工具 | 输入 | 结果 |
| --- | --- | --- |
| `list_services` | 空对象 | 可见服务、地域数量和估价能力，快照仅含 ECS |
| `describe_service` | `{"service":"ecs","region":"cn-east-3"}` | 地域、分组，选定分组后返回属性及计费选项 |
| `search_specs` | `{"region":"cn-east-3","cpu":4,"months":12,"limit":5}` | 符合条件的规格、内存选项和 nextOffset。翻页时传入 offset |
| `estimate_price` | `{"region":"上海","cpu":4,"memory":8,"months":12,"quantity":3}` | 最多三项，totalCny 为所有台数和周期合计的人民币元，含来源、筛选数量和费用范围 |

地域支持中文简称或对应的 region ID。核数和内存默认精确匹配，设置 cpuMin 或 memoryMin 为 true 可改成下限。budget 是全周期总预算（元）。MCP 不接受磁盘、带宽、任意接口地址或自定义单价。查询失败会返回工具错误；无匹配、超预算和需要补充条件分别返回 none、budget 和 ask。请根据工具返回的来源说明报价，切勿把快照用于确认实时可售或成交价。

数据源由部署环境指定，不能通过模型参数修改。catalog 使用实时目录，snapshot 使用上海一离线样本，live 为独立询价试验。内网客户机如果仅支持远程 MCP，需要另行部署 Streamable HTTP 服务。当前网页的 `/api/chat` 是普通 HTTP 接口。

### 开发与测试

目前直接使用 Portal 的菜单和产品接口，在 MCP 内完成属性联动。若后续需要服务端按条件筛选规格或分页，优先在 PepCalculatorManageService 评估新增专用查询接口。当前版本没有该依赖。

完整源码使用 Node.js 24。按锁文件安装可用 `pnpm install --frozen-lockfile`（pnpm 8.15.9），也可在有 npm 仓库访问权限的环境运行 `npm install`。使用 `npm run build:mcp` 重新打包，`npm run check:mcp` 自检，`npm test` 回归。开发时可以使用 `node mcp-server.ts` 跑源码。用 MCP Inspector 时选 stdio，填写和客户端相同的命令、绝对路径及环境变量。直接在终端运行服务器会等待标准输入，协议 stdout 不输出启动提示。

完整包中 `src/core/need.ts` 管理字段约束，`src/quote.ts` 共享筛选与估价，`src/providers.ts` 对接产品和价格服务，`src/mcp/server.ts` 声明工具。MCP 不加载网页的模型解析代码。内网部署请保留随包的第三方许可声明。

## 立即试用

**离线版**  直接双击 `CalculatorAgent.html`，用 Chrome 或 Edge 打开，无需安装依赖，无需登录。下载后请用浏览器打开，聊天窗口内的静态预览可能无法执行脚本。

**服务版**  项目使用 Node.js 24，已在 24.15.0 下执行测试。进入项目目录运行 `node server.ts`，等终端打印地址后访问 [本地演示](http://127.0.0.1:3210/)。也可以双击 Windows 下的 `start.cmd`。服务仅监听本机，按 Ctrl+C 停止。没有第三方运行依赖。

两版默认采用本地中文解析。离线版默认使用 2026-12-31 的上海一真实目录快照，不发送网络请求。服务版默认直接读取实时目录，只有配置模型后才会出现模型选项。右上角可以切换来源，各来源单独保存清单，切换时重置对话。

| 数据来源 | 范围和计费方式 |
| --- | --- |
| 实时目录价（服务版默认） | 匿名 GET [华为云 productInfo 上海一样例](https://portal.huaweicloud.com/api/calculator/rest/cbc/portalcalculatornodeservice/v4/api/productInfo?urlPath=ecs&tag=general.online.portal&region=cn-east-3&tab=calc&sign=common)，以 planList 金额估算，比较全部匹配项 |
| 上海一快照（离线版默认） | 包含 26 条 4 核 8G 和 30 条 4 核 16G 的 Linux 样本，覆盖 1–9 个月及 1–3 年。只在样本内比价 |
| 在线询价（服务版试验） | 按目录总价升序取前 8 个匹配项向 resource 接口逐项询价，展示返回金额与目录估算。只比较成功询价的方案 |
| 模拟数据 | 虚构费率，可演示系统盘。单独选择此模式后再输入含磁盘的例子 |

**目录估算仅含计算实例。** 未核验页面可见性、库存、优惠资格和实际成交价。在线请求失败会报告错误，不会自动切换为其他来源。

按顺序输入下面四句话，观察费用和清单如何变化。

1. 上海 3 台 4 核 8G，包一年，预算 1 万
2. 内存改成 16G
3. 第一个加入清单
4. 导出清单

在上海一快照中，第一轮最低的 at7 实例三台合计 1,387.20 元，改成 16G 后是 4,921.50 元。还可以说「换成 X3e」「改成两年」「取消预算」。实时目录会随现网变动。

## 真实接口核验

上海一响应的 product.ec2_vm 含 3,395 行。按 4 核 8G 和 .linux 后缀筛选得到 28 行，去掉两条 hidden 后为 26 行。快照保存整理后的常规样本和价格，未复制完整响应。16G 样本未包含使用其他特殊周期表的两条 AI 规格。

- 优先使用 instanceArch 识别 x86 与 arm64。cpu、memshow 含 BSSUNIT 单位编码，提取开头的数值。过滤非常规类型，保留原始规格编码。
- periodList 可为索引 0，需读取 period.ec2_vm[0]。该表只提供 1–9 个月与 1–3 年，不能直接推算 10 或 11 个月。
- 对包年选取购买年数完全一致的 YEARLY 计划。对包月优先选同月数的 MONTHLY 计划，在允许的周期内可按单月价乘月数。整段费用按分计算后乘台数。以 x3e.4u.8g.linux 为例，一年目录价 1,918.08 元，两年整段 2,903.04 元。

## 任务拆解与验收标准

| 顺序 | 交付 | 验收 |
| --- | --- | --- |
| 1 | 需求解析 | 提取地域、核数、内存、数量、周期、预算、系统盘，保留多轮修改前仍有效的条件。缺地域或规格时追问 |
| 2 | 匹配与报价 | 过滤整条规格，处理精确值和下限。无匹配时展示接近配置，不能自动放宽。用整数分计算总价，按同口径总价排序 |
| 3 | 对话界面 | 有示例入口、可见的当前条件、可比较的候选和可操作的报价清单。修改需求不篡改已加入的条目 |
| 4 | 接口集成 | 对接 productInfo 和公开询价，分离演示及在线来源。模型接入可选，模型只能提取需求，不能生成价格 |
| 5 | 验证 | 单元测试、模拟接口契约测试、浏览器走查及 CSV 核对，单独记录线上联调结果 |

## 第一版范围

优先做中国站 ECS Linux 包月、包年估算。演示模式使用虚构费率，可包含系统盘。在线模式先验证纯计算实例。所有报价都要展示计费范围。暂不支持下单、账号折扣、库存承诺、RDS 或自动做容量规划。先用一个本地进程承载对话和选型，避免为演示部署多个服务。

## 网页已实现的行为

- 支持上海一、北京四、广州。未填数量或周期时按 1 台、1 个月处理。支持 1–100 台、1–11 个月或 1–3 整年。演示系统盘为每台 40–32768 GB，可说「去掉系统盘」。默认只算实例，完整服务器落地还可能涉及磁盘、镜像和公网等费用。
- 支持精确值、下限、x86 或 ARM、系列、总预算。预算覆盖全部实例和完整周期。可说「架构不限」「系列不限」「取消预算」。最多展示 3 个结果，不对不同系列的工作负载适用性作保证。使用 ARM 前确认应用兼容。
- 每轮只修改提取到的字段。清单保存加入时的配置和价格，新对话不会清空清单。演示和在线清单分开保存在当前浏览器的 localStorage，私密模式或本地文件权限可能影响持久化。对话刷新后重置。CSV 使用 UTF-8 BOM，金额单位为人民币元。
- 本地规则覆盖常见短句，每次请核对输入框上方的条件，复杂否定、跨地域比较和多种机型请分开提问。模拟费率在 `src/quote.ts`，快照在 `src/snapshot.ts`，目录解析在 `src/catalog.ts`。

## 接口配置

环境变量只在服务端读取，可在项目根目录自行创建不提交的 `.env`，使用 `node --env-file-if-exists=.env server.ts` 启动。真实密钥不要写进前端或压缩包。

| 变量 | 说明 |
| --- | --- |
| PORT | 默认 3210。改端口后按终端打印的地址访问 |
| PRODUCT_URL | 可选，覆盖中国站 productInfo 完整地址。服务会添加 urlPath、region、tag、tab、sign |
| PRICE_URL | 可选，覆盖公开询价 resource 完整地址，包括必要的查询参数 |
| MODEL_URL、MODEL_NAME | 同时填写后可选模型解析。地址应指向兼容 Chat Completions 的完整 POST 端点 |
| MODEL_KEY | 模型服务需要时配置 Bearer 密钥。使用模型解析会将本轮文本及已有结构化条件发往该服务 |

服务版通过 `POST /api/chat` 接收 JSON，例如 `{"message":"上海4核8G","need":{},"source":"catalog","model":false}`。下一轮把响应中的 need 原样传回，并修改 message。source 支持 catalog（默认）、snapshot、live、demo。items 中 total 和 catalogTotal 的单位均为分。状态包括 ask、none、budget、ok、error。输入格式错误返回 HTTP 400。

## 验证与后续任务

执行 `node build.mjs` 从同一套源代码重新生成单文件版，然后运行 `node --test test/*.test.ts`。构建使用 Node 内置的类型擦除功能，可能输出实验特性提示。

| 工作项 | 当前状态 | 下一步 |
| --- | --- | --- |
| 需求解析、匹配、清单、导出 | 已实现 | 继续加入实际业务问句作为回归用例 |
| 页面和本地服务 | 本地 HTTP 测试与离线脚本模拟交互通过 | 浏览器访问端口超时，工具也限制 file 协议，待人工核验布局和下载 |
| 真实规格与价格 | Chrome 已取得上海一 productInfo，已用真实样本回放。终端无法解析华为云域名，Node 直连及 resource 实时询价仍待核验 | 用官网同区域、同规格、同台数、同周期的纯实例报价逐项对账，核对计划、数量字段和折扣口径 |
| 模型解析 | 已实现可选接入，未配置真实模型 | 验证真实模型结构化输出、拒答和超时 |
| MCP | 已通过 TypeScript、Python 客户端与独立打包程序的 stdio 验证 | DSH、agentcli 内网客户端待联调，云宝接入协议待确认 |
| 后续扩展 | 待开发 | 验证系统盘及镜像后加入整机询价，按需要增加远程 MCP |
