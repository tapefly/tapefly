export const buildxContent = `<style>
  :root { --bg:#0e1210; --panel:#161c19; --line:#2a332e; --text:#e6ece8; --muted:#9aa8a0; --accent:#e8a75b; --ok:#7fd49b; --todo:#ff7a6b; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans SC",sans-serif; }
  main { max-width:880px; margin:0 auto; padding:48px 20px 80px; }
  h1 { font-size:30px; line-height:1.25; margin:0 0 8px; }
  h2 { font-size:20px; margin:44px 0 12px; padding-bottom:8px; border-bottom:1px solid var(--line); }
  p.lead { color:var(--muted); margin:0 0 24px; }
  .en { color:var(--muted); font-size:14px; display:block; }
  table { width:100%; border-collapse:collapse; background:var(--panel); border:1px solid var(--line); border-radius:8px; overflow:hidden; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { width:34%; color:var(--muted); font-weight:500; }
  tr:last-child th, tr:last-child td { border-bottom:0; }
  code { font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; word-break:break-all; color:var(--accent); }
  .todo { color:var(--todo); font-weight:600; }
  ol.timeline { list-style:none; padding:0; margin:0; }
  ol.timeline li { background:var(--panel); border:1px solid var(--line); border-left:3px solid var(--accent); border-radius:6px; padding:12px 16px; margin:0 0 10px; }
  ol.timeline time { font:13px ui-monospace,monospace; color:var(--accent); display:block; }
  .before li { border-left-color:var(--line); opacity:.8; }
  pre { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:14px; overflow-x:auto; }
  a { color:var(--ok); }
  .note { font-size:14px; color:var(--muted); }
</style>

<h1>TapeFly：活动期间新增了什么</h1>
<p class="lead">X Layer TapeOut 开发者加速计划（2026 年 11 月至 12 月 7 日）期间完成的开发，按日期列出。每一项都附了可以自己核对的链接。活动开始前就有的功能单独列在最后，不计入本次评审。
<span class="en">What TapeFly built during X Layer TapeOut Accelerate, dated and linked so anyone can check. Pre-existing work is listed separately at the end.</span></p>

<h2>一、链上证据 <span class="en">On-chain evidence</span></h2>
<table>
  <tr><th>链</th><td>X Layer 主网，chain ID 196。TapeFly 所有上链内容都在 X Layer</td></tr>
  <tr><th>TapeFly 公共处理器</th><td><code>0x484f232CdDF96E57F40527D947cbB67eb99F5AB8</code> · <a href="https://www.okx.com/web3/explorer/xlayer/address/0x484f232CdDF96E57F40527D947cbB67eb99F5AB8">OKLink</a></td></tr>
  <tr><th>官方大脑</th><td>Circuit #1 · FFW-NAND/1 · 12 输入 → 3 输出 · 50 个 NAND 门 · 深度 9 · 350 字节</td></tr>
  <tr><th>网表 SHA-256</th><td><code>a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd</code></td></tr>
  <tr><th>官方大脑流片交易（2026-11-19）</th><td><code>0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a</code> · <a href="https://www.okx.com/web3/explorer/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a">OKLink</a></td></tr>
  <tr><th>研究大脑流片交易（2026-11-27）</th><td><code>0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017</code> · <a href="https://www.okx.com/web3/explorer/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017">OKLink</a></td></tr>
  <tr><th>研究处理器</th><td><code>0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322</code> · <a href="https://www.okx.com/web3/explorer/xlayer/address/0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322">OKLink</a></td></tr>
  <tr><th>核验结果</th><td>全部 4,096 种输入在链上调用 <code>eval()</code>，4,096 / 4,096 与参考模型一致</td></tr>
  <tr><th>Genesis Passport 合约</th><td><code>0xa9dbC85dCd7B12fe122034D911739C56CCa74C1A</code> · <a href="https://www.okx.com/web3/explorer/xlayer/address/0xa9dbC85dCd7B12fe122034D911739C56CCa74C1A">OKLink</a> · 6,666 / 6,666 已领取</td></tr>
</table>

<h2>二、活动期间新增 <span class="en">Built during the hackathon</span></h2>
<ol class="timeline">
  <li><time>2026-11-04</time><strong>Workshop：记忆与计数</strong><br>新增感官接线、逻辑、记忆、触发器、节拍器、芯片视图和 Verilog 导出。玩家可以把自己设计的大脑导出成标准硬件描述语言。<br><a href="https://github.com/tapefly/tapefly/blob/main/CHANGELOG.md">CHANGELOG</a></li>
  <li><time>2026-11-13</time><strong>Workshop 成为主游戏；TapeOut 独立板块</strong><br>首页、导航、设计库统一到 Workshop；新增 TapeOut 板块，集中放流片、Proof、Verify、Lineage、Calibrate；新增存档导出导入和错误恢复。<br><a href="https://github.com/tapefly/tapefly/blob/main/CHANGELOG.md">CHANGELOG</a></li>
  <li><time>2026-11-17</time><strong>Genesis Passport 开发版</strong><br>Workshop 通关和对战结果经服务器重新计算后生成通行证。<br><a href="https://github.com/tapefly/tapefly/blob/main/CHANGELOG.md">CHANGELOG</a></li>
  <li><time>2026-11-19</time><strong>官方大脑在 X Layer 流片为 Circuit #1</strong><br>50 门果蝇大脑通过 X Layer TapeOut 工厂创建的 TapeFly 公共处理器上链，4,096 种输入全部链上核验一致。<br><a href="https://www.okx.com/web3/explorer/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a">交易 0x1c29…214a</a></li>
  <li><time>2026-11-20</time><strong>统一 ERC-721 Genesis Passport</strong><br>Workshop、Brain Brawl 和旧纪念凭证合并为一个可转让的 ERC-721 系列，上限 6,666，每个钱包可领一枚。<br>合约 <code>0xa9dbC85dCd7B12fe122034D911739C56CCa74C1A</code></li>
  <li><time>2026-11-27</time><strong>研究大脑在 X Layer 流片</strong><br><a href="https://www.okx.com/web3/explorer/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017">交易 0xf0dc…d017</a> 研究处理器 <code>0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322</code> 上的 Circuit #1，337 门。大脑有 11 位输入，共 2<sup>11</sup> = 2,048 种可能，全部在链上核验通过（2,048 / 2,048）。</li>
  <li><time>2026-12-05</time><strong>BEM 通关奖励合约与服务端重放</strong><br><code>0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF</code> · <a href="https://www.okx.com/web3/explorer/xlayer/tx/0x2d5e38da53f5f9e2d5f19fd161d0d3379c11913a1b5b135e1a8a8a242b4b6ef2">部署交易</a>。链上硬上限：单笔 3 BEM / 每钱包 5 BEM / 全池 100 BEM。客户端逐帧输入日志由服务端用同一份引擎重放，只有重放得到 VICTORY 才发奖。</li>
</ol>

<h2>三、自己核验（不需要钱包）<span class="en">Verify it yourself, no wallet needed</span></h2>
<pre><code>git clone https://github.com/tapefly/tapefly
cd tapefly
npm ci
npm run judge:check</code></pre>
<p>这会运行本地测试，并把仓库里的网表字节与链上对比，再在链上重放全部 4,096 个 <code>eval()</code> 结果。浏览器版本：<a href="/verify">/verify</a> · <a href="/proof">/proof</a></p>

<h2>四、谁会用、怎么赚钱 <span class="en">Users and business model</span></h2>
<p><strong>用户：</strong>喜欢解谜和自走棋的加密玩家；想弄懂逻辑电路的学习者；需要可验证决策电路的 AI Agent 开发者。</p>
<p><strong>已上线：</strong>免费玩；钱包持有 1 BEM 的玩家通关可获得 BEM。奖励来自项目方自己出资的 BEM 奖池（目前约 0.38 BEM，上限 100 BEM），不是官方 PoD 挖矿，也不靠增发；奖励为当前池子的 1% / 3% / 8%，通关才发。</p>
<p><strong>收入模式（规划中，尚未上线）：</strong></p>
<ul>
  <li>锦标赛报名费，从奖池中抽成</li>
  <li>大脑设计市场：设计作为 NFT 交易，创作者拿转售版税</li>
  <li>赞助关卡：项目方赞助主题关卡和奖励</li>
  <li>教育授权：21 关电路课程授权给学校和课程平台</li>
</ul>
<p class="note">目前没有代币、没有预售，也不承诺任何收益。</p>

<h2>五、使用数据 <span class="en">Usage</span></h2>
<table>
  <tr><th>玩家数</th><td>暂无公开统计</td></tr>
  <tr><th>已流片的大脑数</th><td><a href="https://tapefly.xyz/brains">/brains，链上逐条核验</a></td></tr>
  <tr><th>对战场次</th><td>暂无公开统计</td></tr>
  <tr><th>Genesis Passport 已领取</th><td>6,666 / 6,666（<a href="https://www.okx.com/web3/explorer/xlayer/address/0xa9dbC85dCd7B12fe122034D911739C56CCa74C1A">链上合约</a>）</td></tr>
</table>

<h2>六、活动开始前已有的功能（不计入本次评审）<span class="en">Existed before the hackathon</span></h2>
<ol class="timeline before">
  <li>确定性模拟引擎（UTC 日期种子，每帧 SHA-256 哈希链）、Brain School 关卡、季度榜、每日回放 </li>
</ol>

<h2>七、诚实说明 <span class="en">Honest state</span></h2>
<ul>
  <li>每日谱系哈希写入 X Layer：代码已完成，尚未发出第一笔交易</li>
  <li>TAP 接口草案（DUEL-12x3/1、FLY-12x3/1）尚未提交给 TapeOut 社区</li>
  <li>TapeFly 不参与官方 PoD（BEM）挖矿</li>
  <li>独立项目，不是 TapeOut、OKX 或 X Layer 官方出品</li>
</ul>

`;
