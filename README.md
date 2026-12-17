# 住有所算 · Copenhagen home finance

**在线应用：** [https://yiliang23333.github.io/CPH_House_Finacing/](https://yiliang23333.github.io/CPH_House_Finacing/)（GitHub Pages，由 Actions 自动部署）

**源代码仓库：** [https://github.com/yiliang23333/CPH_House_Finacing](https://github.com/yiliang23333/CPH_House_Finacing)

中文丹麦购房贷款与家庭现金流 Web App。React、TypeScript、Vite；纯静态，可部署 GitHub Pages。**不预测银行批准，不是贷款报价或税务建议。**

**语言 / Language：** 界面完整支持中文与英文。默认中文，右上角“EN / 中文”按钮一键切换，选择保存在本机浏览器（`cph-finance:lang:v1`，只存语言，不含财务数据）。所有步骤、工资单识别、校正字段、贷款配置、分析结论、错误与空状态、图表说明、按钮及 CSV 表头均随语言切换。

> **English:** A privacy-first web app for Danish home purchase loans and household cash flow. Step 1 – household finances (local-only payslip OCR, gross salary, 0–15% share plan → estimated net income, itemised spending); step 2 – price, down payment, loan amounts and interest models (fixed, FlexKort, F3, F5); step 3 – analysis with payments, after-tax cash flow, LTV, upfront cash, reserve and rate stress tests. Chinese by default; switch with the “EN” button in the top bar. Reference figures only — not a credit decision, loan offer or tax advice.

## 本地运行

需要 Node.js 22.12+。

```powershell
npm ci
npm run dev
```

```powershell
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

如特定 npm 10 版本出现可选 peer 依赖解析错误，可升级 npm，或首次安装使用 `npm install --legacy-peer-deps`；锁文件已包含实际解析结果。构建与测试无需银行账号。

## 使用

首次显示**匿名演示**，全部工资、贷款、利率及 bidrag 都是假设，并非需求文档中的个人财务数据。选择“新建我的方案”后，bidrag 清空，必须从适用价目表输入费率、来源、生效日期并确认核验，才能得到精确数值。

三步向导，可随时点步骤条或“上一步”返回修改：

1. **经济状况**：上传工资单图片生成预设（见下文“工资单识别”），或手动填写；填写税前月工资、拖动 0–15% 购股计划比例，自动估算税后月收入并显示每一步计算；也可直接输入税后收入。另填家庭其他收入、可动用现金、已有债务、最低结余目标，以及车、餐饮、娱乐、交通等细分开支。
2. **购房与贷款**：买房总价、银行估值、首付；四个净放款对比额度（可按“房价 − 首付”与 80% 上限一键生成）；勾选要比较的利息模式（Obligationslån 固定、FlexKort、F3、F5）并核验各自利率与 bidrag；住宅持有费用、银行贷款与一次性费用。
3. **分析结果**：参考结论（较从容 / 偏紧 / 吃力 / 资金缺口）、消费后结余、Rådighedsbeløb、负债比、成交后流动资金；所选模式并列对比月供、税后月供、还本、LTV、一次性现金与重置后 +3 个百分点结余；结合细分支出给出提示；额度 × 模式对比表、月供拆解、压力测试与逐年摊还。

- 支持本金摊还、0–10 年先息后本后在剩余年限摊还、付款频率、手动利率重置及 +1/+2/+3 百分点压力测试。
- 房产费用、日常消费均可选总额或逐项输入，二者不会重复相加。
- 方案显式本机保存、可选自动保存（默认关闭）、JSON 导入/导出（版本 2；旧版本 1 自动升级为“直接输入税后”）、对比及逐月计划 CSV 导出；提供基础、保守与压力演示模板。
- 深浅模式、可访问表单、手机布局；宽表格仅在自身容器滚动。

### 工资单识别（仅本机）

- 选择 PNG / JPEG / WebP 工资单图片后，由随本站打包的 [tesseract.js](https://github.com/naptha/tesseract.js)（Apache-2.0）与丹麦语模型在浏览器 Web Worker 中识别；**图片不上传、不调用第三方 OCR 或 CDN**，模型文件位于本站 `ocr/` 目录，仅在上传时加载（约 13 MB）。
- 识别出的税前工资、购股扣款、养老金、ATP、AM-bidrag、A-skat、扣税比例、扣除额、实发金额逐项显示来源行，必须由用户勾选、核对或修改后才应用；置信度低时明确提示。识别失败或不可靠时可“跳过识别，手动填写”。
- 原图不保存；“保存为本机工资预设”只保存数字参数到 `localStorage`。图片和识别文字不写入仓库、构建产物、日志或遥测。
- `npm run dev` / `npm run build` 前会自动运行 `scripts/copy-ocr-assets.mjs`，把 worker、WASM 核心和语言模型从 `node_modules` 复制到 `public/ocr/`（已在 `.gitignore`）。

### 税后收入估算

```text
购股 = 税前 × 购股比例；养老金 = 税前 × 养老金比例
AM 基数 = 税前 − 购股 − 养老金 − ATP + 应税福利
AM-bidrag = AM 基数 × 8%
A-skat = max(0, AM 基数 − AM-bidrag − 月度扣除额) × 扣税比例
税后 = 税前 − 购股 − 养老金 − ATP − AM-bidrag − A-skat − 其他税后扣款 (+ 校准差额)
```

所有比例与扣除额均可修改。可选用一张真实工资单校准：模型与实发之间的固定差额会加到其他购股比例的估算上。这只是参数化估算，不是工资系统或税务结论；未含加班、奖金、假期补贴等。仓库测试只使用匿名数字。

## 计算口径

比较金额是**用于房款的抵押贷款净放款**，不是名义本金。固定贷款的债券交割价 `q` 须已扣 kursfradrag：

```text
不融资费用：名义本金 = 净放款 / (q / 100)
融资费用：名义本金 = (净放款 + 设立费 + 抵押登记费) / ((q / 100) × (1 − 交割费率))
银行贷款本金 = max(0, 房价 − 现金首付 − 抵押净放款)
LTV = 抵押债券现金价值（名义本金 × q / 100）/ 房产估值
负债比 = (抵押本金 + 银行本金 + 已有债务 + 未用信贷额度) / ((本人税前工资 + 其他家庭税前收入) × 12)
```

自住房最高 80% 抵押 LTV 采用现金价值口径，固定债券折价会增加名义债务，不能简单将增大的名义本金误当成超出现金贷款上限；另列名义本金 / 估值比率。该口径经 RD 计算器匿名案例与债券贷款限额规则交叉核对。实际银行适用的估值、交割价格和日期仍需确认，超限不输出可执行月供。不将房价资金缺口隐藏成“已完成融资”。银行贷款默认补房款缺口，银行费用现金付；不自动借钱支付首付、律师或交易税费。

利息按剩余本金和每期利率计算，annuity 使用剩余期限重算；先息后本期间本金不下降。原始现金价值 LTV 分段加权的 bidrag 年费率乘逐期剩余名义本金，不会因为还本自动重新降档。IO 仅在 IO 期加收已输入的分段附加；季付另加核验后的年费率附加。季付按真实季度摊还，展示月均计提值，**不是每月扣款承诺**。

税收估计抵减仅适用于利息和 bidrag，不包括本金、设立费、登记税费。25.6% 是可编辑示例假设，不是个人税率。若税后工资已包含本次贷款抵税，应勾选对应选项，避免重复抵减。银行贷款仅对利息估计税效。

首月、首年平均、重置后 12 个月和 IO 结束后窗口分别计算。固定票息不施加浮动重置压力；银行利率在抵押压力测试中保持不变，并非完整宏观压力模型。最后不满 12 个月的压力窗口包含到期后零月供。

`Rådighedsbeløb` 为扣除贷款、住宅及固定开支后，尚未扣日常消费的参考额；并非银行认定的口径。消费后结余再扣日常消费并与用户目标比较。还本为现金流出但形成权益，未预测房价、计入卖房成本或把股票变现计作经常收入。

未计算 ÅOP、银行个性化加点、精确个税、赎回、再融资、最低 bidrag 金额或逐日计息/实际交割日。所有费用手动输入，默认 0 代表待填写，**不是免费**。不能替代授信、估价、税务或法律专业意见。

## 官方数据与授权边界

核验日期：2026-12-17。读过 RD 原始价目表（当时文件标注 2026-09-23 生效）及预测页；不把旧需求快照误称为当前报价。RD 网站条款对内容再利用要求事先许可，未确认可公开再分发的稳定接口，因此**未启用 RD 自动抓取、未打包其 PDF、未发布其内容镜像**，不绕过认证或 CORS。演示费率独立虚构并显式标注；正式方案需要手动核验。

官方核验入口：

- [当前利率与债券价格](https://rd.dk/kurser-og-renter)
- [预测，绝非当前可执行报价](https://rd.dk/kurser-og-renter/renteprognose)
- [RD 最新价目表](https://rd.dk/PDF/Privat/Prisblad-privat.pdf)
- [RD 计算器](https://rd.dk/laaneberegnere) / [使用条款](https://rd.dk/kundeservice/vilkaar-for-brug)
- [RD 税前与税后说明](https://rd.dk/kundeservice/faq-and-guides/faq/brutto-netto-ved-huskoeb) / [SKAT 利息抵扣](https://skat.dk/borger/fradrag/fradrag-for-renter)
- [Danske Bank 购房能力与负债比说明](https://danskebank.dk/privat/mit-liv/bolig/koebe-bolig/hvor-meget-kan-jeg-koebe-bolig-for)

### 经授权来源的可选更新

`public/market-data.json` 是本站公共快照，默认 `manual-only`。前端仅从同源加载此文件，不向银行发送家庭数据，不携带用户输入、cookies 或自定义查询参数。

若获得可公开再分发数据的许可，仓库维护者可配置：

- Actions Secret `AUTHORIZED_RATE_FEED_URL`：HTTPS JSON 数据源。
- 可选 Secret `AUTHORIZED_RATE_FEED_TOKEN`。
- Actions Variable `APPROVED_BIDRAG_VERSION`：人工核对原文件后的准确版本标识。

工作日 14:30 UTC（冬令时丹麦 15:30，夏令时 16:30）或手动运行刷新。调度可能延迟，不是实时承诺；长期不活跃公共仓库的定时任务可能被 GitHub 暂停。默认未配置时仅记录手动回退状态，不抓取银行网页。

数据格式由 `src/market.ts` 中严格 schema 定义，必含 `permission: "authorized-for-public-redistribution"`、`schemaVersion: 1`、经批准 `bidragVersion`、四种产品的报价及贡献费率。每个报价独立提供 `kind`、实际 `asOf` 时间和 `source`；每项贡献费率含三个 LTV 档、IO 附加、生效日期与来源。保留最后成功获取时间，**不将获取时间替代报价时间**。

新价目表版本必须重新人工审阅后更新批准版本；同版本费率表内容变化也会拦截，须提供新的审阅版本。格式变化、缺少价格、过期、未来日期、获取失败均不会静默替换。失败快照仅作为历史参考，界面显示失败并阻止“应用”；用户需显式应用有效数据，手动输入不会自动被覆盖。当前值三天、预测 45 天、最后获取 30 天后判为过期。这些是本工具保守策略，不是金融机构保证。

## 隐私

没有后台、注册、遥测、第三方脚本、远程字体或外部图片。所有计算、JSON 导入及工资单 OCR 均在浏览器；`localStorage` 默认关闭自动保存，点击保存或开启后才持久化（语言偏好单独保存）。可只清除本工具的命名空间（方案、自动保存、工资预设），不影响同域其他应用。托管平台仍可能保留普通静态资源访问日志，但请求不含财务字段或图片。

**不要提交个人场景文件、薪资单、资产明细或原始私人需求文档。** `.gitignore` 排除了常用导出名、附件和 PDF，但仍须人工检查。下载的 JSON/CSV 自含财务输入，不能当作安全云备份。公共设备用完请清除本工具记录与下载文件。

## 验证与部署

单元测试覆盖 16 种额度/产品的支出及收入关系、分段加权、IO、债券折价、融资费用、80% LTV、税效、付款频率、重置压力、期末还清、无效输入、JSON（含版本 1 升级）与公共来源更新边界；税后收入公式、0–15% 购股单调性与边际影响、工资单校准、丹麦数字格式与工资单文本解析、分析结论与提示，以及所有引擎/校验/存储消息均有英文翻译。端到端测试覆盖 1440px / 320px：三步向导前进返回、购股滑块、利息模式选择、分析页、所有页面无横向溢出、两种主题；英文模式下全部页面不残留中文、刷新后保持、可切回中文；手动工资单回退与仅含数字的工资预设；合成匿名工资单图片的本机 OCR（只请求同源 `ocr/` 资源）；场景导入导出、显式保存与删除、缺失 bidrag、预测标签、数据故障与无第三方财务请求。

`.github/workflows/pages.yml` 在 `main` 推送或手动运行时测试、构建并部署 Pages；固定子路径为 `/CPH_House_Finacing/`。仓库 Settings → Pages 的 Source 为 **GitHub Actions**（已配置）。无需创建 PR，亦不更改仓库可见性。

2026-12-17 在 RD 官方计算器以三组匿名案例（房产均 300 万、首付分别 60 / 150 / 225 万 DKK）人工读取固定利率结果，对齐名义本金、票息、税效及原始分段位置后，用付款引擎单独对账。三组首年平均税前月供差约 9–28 DKK，税后差约 7–24 DKK，偏差均小于 0.23%，尚不完全一致。差异可能涉及 RD 的交割日、日历计息及本金千位取整，**未确认所有差异原因**；本工具采用规则等长期间，不把差异掩盖为精确银行报价。80% 案例取整后约 80.012%，本工具完整融资检查仍严格限制 80%，没有擅自扩大授信上限；该案例仅核对付款引擎，非完整贷款可行性通过。

原始银行表格 / PDF 不在本公开仓库镜像；自动化回归测试只用独立匿名假设。自动化测试不等于银行报价一致。实际 GitHub Pages 发布须从远端部署状态与 HTTP 页面确认，不能仅凭本地构建声称已上线。
