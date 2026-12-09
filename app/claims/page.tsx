import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteNav } from "../components/ui/Shell";
import { configuredClaimContract, passport721SoldOut } from "@/sim/circuit-claims";

export const metadata: Metadata = {
  title: "Genesis Passport — TapeFly",
  description: "Workshop 和 Brain Brawl 的可验证 Genesis Passport 领取系统。",
};

export default function ClaimsHub() {
  const contract = configuredClaimContract();
  const live = !!contract;
  const soldOut = passport721SoldOut();

  return (
    <main>
      <SiteNav here="/claims" />
      <article className="page claims-hub">
        <header className="claims-hub-head">
          <span className={`dtag ${soldOut ? "next" : live ? "live" : "next"}`}>
            {soldOut ? "X Layer · 首轮已全部领取" : live ? "X Layer · 已开放" : "X Layer · 合约待部署"}
          </span>
          <p className="kicker">COMMEMORATIVE GENESIS PASSPORTS</p>
          <h1>把验证过的电路，留成一张 Genesis Passport。</h1>
          <p className="lede">
            工坊在当前赛季通关 3 个不同关卡，或在当前 Brawl 赛季的单局赢下至少 3 场后，服务器会重新验证结果，再把门数、深度和电路哈希封装成一张 X Layer ERC-721 纪念凭证。
          </p>
          <div className="row">
            <Link className="btn primary big" href="/workshop">去工坊造一只</Link>
            <Link className="btn big" href="/brawl">去打一局 Brawl</Link>
            <Link className="btn big" href="/claims/my">我的 Passport</Link>
            <Link className="btn big" href="/tapeout">流片真实 Circuit NFT</Link>
          </div>
        </header>

        <section className="claims-preview">
          <div className="claim-art-preview" aria-hidden>
            <div className="claim-art-top">
              <span>TAPEFLY GENESIS PASSPORT</span>
              <span>WORKSHOP / 3 LEVELS</span>
            </div>
            <svg viewBox="0 0 720 420" role="presentation">
              <defs>
                <radialGradient id="claim-glow">
                  <stop stopColor="#63e7c0" stopOpacity=".42" />
                  <stop offset="1" stopColor="#63e7c0" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="585" cy="76" r="180" fill="url(#claim-glow)" />
              {Array.from({ length: 24 }, (_, i) => {
                const x = 60 + (i % 8) * 78;
                const y = 130 + Math.floor(i / 8) * 64;
                return <g key={i} opacity={i % 3 === 0 ? ".95" : ".42"}><circle cx={x} cy={y} r="7" fill="#63e7c0" /><path d={`M${x + 7} ${y} H${x + 35}`} stroke="#315f59" strokeWidth="2" /></g>;
              })}
            </svg>
            <div className="claim-art-foot">
              <div><small>CIRCUIT HASH</small><b>3DA820CC456B3757…</b></div>
              <div><small>GATES</small><b>23</b></div>
              <div><small>DEPTH</small><b>6</b></div>
              <div><small>STATE</small><b>4</b></div>
            </div>
          </div>

          <div className="claims-hub-side">
            <section className="panel">
              <p className="kicker">Workshop</p>
              <h2>通关电路拓片</h2>
              <p>只记录当前赛季完成、经过关卡重跑和全量输入核对的电路。每个钱包在整个 Genesis 系列中领取一张 Passport，工坊和对战共用一个 6,666 枚的 ERC-721 收藏。</p>
              <ul className="claims-facts">
                <li><b>3 关</b><span>三个不同关卡全部重算</span></li>
                <li><b>NAND</b><span>记录三份设计的真实门数</span></li>
                <li><b>Circuit</b><span>记录合并后的电路证明哈希</span></li>
              </ul>
            </section>
            <section className="panel">
              <p className="kicker">Brain Brawl</p>
              <h2>赛季 Brawl Genesis Passport</h2>
              <p>当前赛季提交一局至少 3 胜的正式对战。服务器从开局逐项重放购买、卖出、刷新和战斗操作，浏览器不能自己填写胜负；未来日期和其他赛季的数据不会签发。</p>
              <ul className="claims-facts">
                <li><b>日期</b><span>当天的固定对手</span></li>
                <li><b>胜场</b><span>完整对局结果</span></li>
                <li><b>电路</b><span>最终大脑的字节哈希</span></li>
              </ul>
            </section>
          </div>
        </section>

        <section className="claims-how">
          <h2>领取怎么工作</h2>
          <ol>
            <li><b>1</b><span>玩家在当前赛季通关 3 个不同工坊关卡，或在当前 Brawl 赛季的单局赢下至少 3 场正式对战。</span></li>
            <li><b>2</b><span>服务器重新运行游戏结果，拒绝未来日期、旧赛季和沙盒设计。</span></li>
            <li><b>3</b><span>服务器签发短时、绑定钱包的一次性验证凭证，再换取 EIP-712 领取签名。</span></li>
            <li><b>4</b><span>玩家确认 X Layer gas 后铸造 ERC-721；Passport 可转让，工坊、Brain Brawl 和历史迁移地址共用同一个合约，交易哈希会保存在本机。</span></li>
          </ol>
        </section>

        <section className="claims-how">
          <h2>为什么叫 Genesis Passport</h2>
          <p>
            Passport 不是可执行电路，而是一份可验证、可转让的早期参与记录。它记录玩家亲自完成并验证过的电路，也是 TapeFly 早期建设者的 ERC-721 链上身份。
          </p>
          <p>
            TapeFly 未来发行官方 token 时，将向 Genesis Passport 持有人进行空投。快照时间、分配比例和领取规则以后公布；Passport 本身不承诺价格、收益或固定代币数量。
          </p>
        </section>

        <section className="claims-boundary">
          <b>边界写清楚</b>
          <p>
            这是限量 6,666 枚、可转让的统一 ERC-721 Genesis Passport，记录电路哈希和验证属性；它不是可以在 TapeOut 上直接调用 <code>eval</code> 的 Circuit NFT。想要真正可执行、可组合的电路，请从 <Link href="/tapeout">TapeOut 流片面板</Link> 单独流片。
          </p>
          {contract && (
            <p>
              X Layer 合约：
              <a
                className="link"
                href={`https://www.okx.com/web3/explorer/xlayer/address/${contract}`}
                target="_blank"
                rel="noreferrer"
              >
                <code>{contract}</code>
              </a>
            </p>
          )}
        </section>
      </article>
      <SiteFooter />
    </main>
  );
}

