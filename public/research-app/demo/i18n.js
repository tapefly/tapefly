/* Research exhibit language switch. English is the default; the choice uses
   the same tapefly.lang cookie as the rest of the site. */
(function () {
  "use strict";

  const html = document.documentElement;
  const lang = html.dataset.researchLang === "zh" ? "zh" : "en";
  const switchButton = document.getElementById("researchLang");
  if (switchButton) {
    switchButton.addEventListener("click", function () {
      document.cookie = "tapefly.lang=" + (lang === "en" ? "zh" : "en") + "; path=/; max-age=31536000; samesite=lax";
      location.reload();
    });
  }

  if (lang !== "en") {
    html.lang = "zh-CN";
    return;
  }

  const exact = {
    "果蝇 1 号": "Fruit Fly 1",
    "公开": "Public",
    "抑制": "Inhibitory",
    "果蝇的视野：点任何地方，放一个逼近的黑影": "Fruit-fly visual field: click anywhere to place a looming shadow",
    "Vitalik 说了什么，我们做了什么": "What Vitalik said, and what we built",
    "选择一个神经元": "Choose a neuron",
    "第一步：从突触到硅片": "Step 1: from synapse to silicon",
    "受这个神经元影响的门": "Gates affected by this neuron",
    "果蝇 1 号的 GDS 版图": "GDS layout of Fruit Fly 1",
    "第二步：芯片实验台": "Step 2: chip bench",
    "选择芯片样品": "Choose a chip sample",
    "芯片显微视图": "Chip microscope view",
    "果蝇": "Fruit fly",
    "引脚波形": "Pin waveforms",
    "突触连接图": "Synapse connection graph",
    "第三步：链上那一份": "Step 3: the on-chain copy",
    "不是你的芯片，": "Not your silicon,",
    "就不是你的果蝇。": "not your fruit fly.",
    "Vitalik 说：芯片要开源到最底层，才能确认它没被动手脚。": "Vitalik's test: open hardware all the way down, so you can verify it was not tampered with.",
    "我们导入 FlyWire 783 真实连接组，把果蝇的逃逸回路编译成": "We imported the real FlyWire 783 connectome and compiled the fly's escape circuit to",
    "我们导入 FlyWire 783 真实连接组，编译出 370 门逻辑；删除 33 个未被输出依赖的门后，以": "We imported real FlyWire 783 data and compiled 370 logical gates. After removing 33 gates outside the output cones,",
    "个 NAND 门。": "NAND gates.",
    "个 NAND 门流片上链。": "NAND gates were taped out on-chain.",
    "点屏幕任何地方，让一个黑影朝它压下来。": "Click anywhere to send a looming shadow toward it.",
    "放一个黑影": "Loom a shadow",
    "让一个小黑点路过": "Sweep a small dot",
    "进入开放实验台": "Open the experiment rig",
    "FlyWire 783 · 真实连接组已导入并编译 ·": "FlyWire 783 · real connectome imported and compiled ·",
    "FlyWire 783 · 337 门 · X Layer Circuit #1 ·": "FlyWire 783 · 337 gates · X Layer Circuit #1 ·",
    "流片交易": "Tape-out transaction",
    "构建报告": "Build report",
    "合成示例节点": "Synthetic example node",
    "他的意思是：硬件要默认开源、能检查、能验证，而且要一直开放到 GDS 芯片版图，只开放 Verilog 不够。否则芯片在出厂前被换成外观一样、内部动过手脚的版本，你根本查不出来。": "His point: hardware must be open, inspectable and verifiable all the way down to the GDS layout, not just Verilog. Otherwise a tampered chip can leave the factory looking identical and you would never know.",
    "走一遍": "Trace it",
    "从 FlyWire 真实连接组、神经元模型、NAND 网表一直走到版图流程": "Follow the real FlyWire connectome through the neuron model and NAND netlist into the layout pipeline.",
    "你来抓": "Catch the fake",
    "三颗芯片指纹一样，两颗被调包，亲手把它们找出来": "Three chips share one fingerprint. Two were swapped. Find them yourself.",
    "计划上链": "Planned on-chain step",
    "已上链": "Live on-chain",
    "337 门电路已在 X Layer 流片为 Circuit #1，可免费复算": "The 337-gate circuit is live on X Layer as Circuit #1 and can be recomputed for free.",
    "接下来，同一份电路会刻上 X Layer；当前尚未部署": "Next, the same circuit will be written to X Layer. It is not deployed yet.",
    "从突触，": "From synapse",
    "到硅片。": "to silicon.",
    "FlyWire 783 的连接、细胞类型和坐标数据已经导入。我们取出巨型纤维逃逸回路，编译成真实的 370 门 NAND 网表，并逐层保留可复算记录。": "FlyWire 783 connection, cell-type and coordinate data have been imported. We extracted the giant-fiber escape circuit, compiled the real 370-gate NAND netlist and kept every layer independently recomputable.",
    "挑一个神经元，看它穿过每一层。": "Pick a neuron and follow it through every layer.",
    "突触": "Synapse",
    "模型": "Model",
    "model.json · 每个巨型纤维的放电条件": "model.json · firing condition for each giant fiber",
    "网表": "Netlist",
    "完整网表": "Full netlist",
    "行，一个神经元一个模块；Yosys 证明它等于上面的加权求和。": "lines, one module per neuron. Yosys proves it matches the weighted sum above.",
    "门": "Gates",
    "GDS 版图": "GDS layout",
    "提交后生成": "Generated after submission",
    "同一份网表交给 Tiny Tapeout 的开源流程（Yosys 综合，OpenROAD 布局布线，SKY130 工艺），生成芯片版图。": "The same netlist goes through Tiny Tapeout's open flow — Yosys synthesis, OpenROAD place-and-route, SKY130 — to produce a chip layout.",
    "流程跑完后，版图放在这里。造出来的芯片可以用显微镜对照它检查。": "The finished layout will appear here. A fabricated chip can then be checked against it under a microscope.",
    "链上": "On-chain",
    "待刻": "Not yet deployed",
    "下一步": "Next",
    "已刻": "Deployed",
    "已在 X Layer 流片为": "Taped out on X Layer as",
    "：处理器": ": processor",
    "。2,048 个抽样答案和链上保存的字节均已核对一致。": ". 2,048 sampled answers and the stored bytes match.",
    "接下来，同一份电路会刻上 X Layer；当前尚未部署。": "Next, the same circuit will be written to X Layer. It is not deployed yet.",
    "行，一个神经元一个模块；Yosys 证明它等于上面的加权求和。96,000 组输入向量与参考模型逐条一致。": "lines, one module per neuron. Yosys proves it matches the weighted sum above, and 96,000 input vectors match the reference model exactly.",
    "同一份 NAND 列表刻上 X Layer 后，谁都能把同一个场景交给它，拿到同一个答案。": "Once the same NAND list is on X Layer, anyone can submit the same scene and get the same answer.",
    "为检查而设计": "Designed to be inspected",
    "每块都能单独测。": "Every block can be tested alone.",
    "一个神经元一个模块，各有自己的测试向量。": "One module per neuron, each with its own test vectors.",
    "只有一种零件。": "One primitive only.",
    "全部是两输入 NAND，加上存放放电状态的几个触发器，没有隐藏的存储。": "Everything is built from two-input NAND gates plus explicit flip-flops for firing state. There is no hidden memory.",
    "每层能对上下一层。": "Every layer checks against the next.",
    "FlyWire 连接、神经元模型、Verilog 和网表已经用同一组测试向量核对；链上电路会在部署后加入同一套核对。": "The FlyWire connections, neuron model, Verilog and netlist are checked against the same vectors. The on-chain circuit will join the same checks after deployment.",
    "FlyWire 连接、神经元模型、Verilog 和网表已经用同一组测试向量核对；链上 Circuit #1 也已完成 2,048 个抽样答案和存储字节的核对。": "The FlyWire connections, neuron model, Verilog and netlist are checked against the same vectors. On-chain Circuit #1 has also passed 2,048 sampled answers and the stored-byte check.",
    "三颗示例芯片，": "Three demo chips.",
    "三颗果蝇芯片，": "Three fruit-fly chips.",
    "哪颗被调包了？": "Which ones were swapped?",
    "这是为实体芯片准备的可检查流程。三颗示例芯片都自称装着同一份 370 门网表，指纹也完全一样，正是 Vitalik 说的那种外观一样、内部动过手脚的芯片。用三种方法查一查。": "This is the inspection flow prepared for physical chips. All three demo chips claim to contain the same 370-gate netlist and even share a fingerprint — exactly the look-alike, internally modified chip Vitalik warned about. Test them three ways.",
    "这是演示：芯片在浏览器里由真实编译网表模拟，「显微镜」对照的是门级排布，不是真实照片或 GDS 版图。": "This is a demo: the chips are simulated from the real compiled netlist in the browser, and the 'microscope' compares gate placement rather than a real photograph or GDS layout.",
    "显微镜下的芯片": "Chip under the microscope",
    "按网表排布的门（示意，不是 GDS 版图）": "Gates laid out from the netlist (illustration, not GDS)",
    "装在芯片上的果蝇": "Fly mounted on the chip",
    "高速摄像": "High-speed camera",
    "逻辑分析仪": "Logic analyser",
    "芯片引脚：LOAD 移入场景，STEP 走一步，uo_out 是巨型纤维": "Chip pins: LOAD shifts in a scene, STEP advances one tick, uo_out drives the giant fiber",
    "跑公开测试向量": "Run public test vectors",
    "把同一组场景喂给芯片，和公开网表的答案逐条对": "Feed the same scenes to the chip and compare every answer with the public netlist",
    "显微镜对照网表": "Compare microscope image with netlist",
    "数门、对位置：多一个门、少一个门都看得见": "Count gates and compare placement: one extra or missing gate is visible",
    "给果蝇做行为实验": "Run behaviour experiments",
    "左边逼近、右边逼近、小黑点路过，各 10 次": "Ten left looms, ten right looms and ten harmless passes",
    "选一颗芯片，再选一种查法。": "Choose a chip, then choose a test.",
    "芯片": "Chip",
    "测试向量": "Vectors",
    "显微对照": "Die check",
    "行为实验": "Behaviour",
    "结论": "Verdict",
    "链上那一份，": "The on-chain copy",
    "接下来，": "Next,",
    "同一份电路会上链。": "the same circuit will go on-chain.",
    "同一份电路，": "The same circuit,",
    "已经刻上 X Layer。": "is now on X Layer.",
    "没人能悄悄换。": "cannot be silently swapped.",
    "真实 FlyWire 数据编译完成并核对门数后，下一步才是把同一份电路刻上 X Layer。当前页面尚未部署链上电路。": "After real FlyWire data is compiled and its gate count verified, the next step is to write the same circuit to X Layer. This page is not deployed on-chain yet.",
    "337 门科研电路已在 TapeFly Research 处理器上流片为 Circuit #1。2,048 个抽样输入与链上电路一致，链上保存的 2,359 字节也与公开网表一致。": "The 337-gate research circuit is live as Circuit #1 on the TapeFly Research processor 0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322. With 11 input bits there are 2^11 = 2,048 possible inputs; all 2,048 match the on-chain circuit, and the stored 2,359 bytes match the public netlist.",
    "上链之后，": "Once on-chain,",
    "它没有时间。": "it has no time.",
    "链上电路会像 ZK 电路一样成为一个纯函数：同样的输入，永远同样的输出，谁都能复算。": "The on-chain circuit will be a pure function like a ZK circuit: same input, same output, always recomputable.",
    "链上电路像 ZK 电路一样是一个纯函数：同样的输入，永远同样的输出，谁都能复算。": "The on-chain circuit is a pure function, like a ZK circuit: same input, same output, always recomputable.",
    "在硅片里，": "In silicon,",
    "它有时间。": "it has time.",
    "真实芯片有时钟、有延迟，会出错，也可能被调包。所以它必须能被打开检查，一直查到版图。": "Real silicon has clocks, delays and failures. It can also be swapped, so it must remain inspectable all the way to the layout.",
    "它保护的是电路本身。链上节点仍然跑在闭源硬件上，那一层要靠 Vitalik 说的开源芯片来解决。": "This protects the circuit itself. On-chain nodes still run on proprietary hardware; that layer needs the open silicon Vitalik described.",
    "Vitalik 讲的验证流程，": "The verification flow Vitalik described",
    "我们先用合成示例做成了人人能上手的实验。": "is now a hands-on experiment built with a synthetic sample.",
    "我们用 FlyWire 真实数据和 X Layer Circuit #1 做成了人人能上手的实验。": "is now a hands-on experiment built from real FlyWire data and X Layer Circuit #1.",
    "再放一个黑影": "Loom another shadow",
    "数据：": "Data: ",
    "FlyWire Codex snapshot 783；FlyWire Consortium，Dorkenwald et al.,": "FlyWire Codex snapshot 783; FlyWire Consortium, Dorkenwald et al.,",
    "，CC BY 4.0 ·": ", CC BY 4.0 ·",
    "模型": "Model",
    "Verilog 网表": "Verilog netlist",
    "TapeOut 字节": "TapeOut bytes",
    "数据清单与哈希": "Data manifest and hashes",
    "TapeFly 是独立项目，不是 TapeOut 团队出品": "TapeFly is an independent project, not a TapeOut team product",
    "开放实验台": "Open experiment rig",
    "实验方案": "Protocol",
    "视觉刺激": "Visual stimulus",
    "逼近": "Loom",
    "平移": "Sweep",
    "无": "None",
    "逼近速度 l/v": "Loom speed l/v",
    "物体半径 ÷ 速度，越小越快": "object radius ÷ speed; smaller is faster",
    "方位": "Azimuth",
    "左 150°": "Left 150°",
    "正前": "Center",
    "右 150°": "Right 150°",
    "遗传操作": "Genetic manipulation",
    "沉默 LPLC2": "Silence LPLC2",
    "Kir2.1，让这类神经元不再放电": "Kir2.1; prevents these neurons from firing",
    "沉默 LC4": "Silence LC4",
    "沉默抑制性输入": "Silence inhibitory input",
    "去掉 GABA / 谷氨酸输入": "remove GABA / glutamate input",
    "光遗传激活巨型纤维": "Optogenetically activate the giant fiber",
    "CsChrimson，刺激开始时 635 nm 红光 50 ms": "CsChrimson; 635 nm red light for 50 ms at stimulus onset",
    "开始实验": "Start experiment",
    "批量：每档 10 次": "Batch: 10 trials per level",
    "选好方案，点「开始实验」。": "Choose a protocol, then start the experiment.",
    "侧面 · 背光": "Side view · backlit",
    "双光子成像": "Two-photon imaging",
    "GCaMP · 视叶 · 点一个神经元插电极": "GCaMP · optic lobe · click a neuron to insert an electrode",
    "电极记录": "Electrode recording",
    "巨型纤维 · 加权和 u（不是真实膜电位）": "Giant fiber · weighted sum u (not a real membrane potential)",
    "放电栅格图": "Spike raster",
    "每行一个神经元 · 对齐到刺激开始": "One row per neuron · aligned to stimulus onset",
    "逃跑概率": "Escape probability",
    "你做的所有逼近实验": "all looming trials you have run",
    "实验记录": "Experiment log",
    "导出 CSV": "Export CSV",
    "清空": "Clear",
    "刺激": "Stimulus",
    "操作": "Condition",
    "起飞": "Takeoff",
    "潜伏期": "Latency",
    "起飞时视角": "Angle at takeoff",
    "距碰撞": "To collision",
    "电路指纹": "Circuit fingerprint",
    "TapeFly 是独立项目，不是 TapeOut 团队出品": "TapeFly is an independent project, not a TapeOut team product",
    "未查": "Untested",
    "一致": "Match",
    "不一致": "Mismatch",
    "还没查完": "Not fully tested",
    "正品": "Genuine",
    "被调包了": "Swapped",
    "门数相同": "Same gate count",
    "离线": "offline",
    "左眼": "Left eye",
    "右眼": "Right eye",
    "左": "left",
    "右": "right",
    "第 0 步": "Step 0",
    "0 个视觉神经元在放电": "0 visual neurons firing",
    "逃。": "Escaped.",
    "不理。": "No response.",
    "没逃掉。": "Did not escape.",
    "它被遥控起飞了。": "It was remotely triggered.",
    "逃了。": "Escaped.",
    "待机": "Idle",
    "左边逼近": "left loom",
    "右边逼近": "right loom",
    "小黑点路过": "small-dot pass",
    "记录中……": "Recording…",
    "没有起飞。黑影撞上来了。": "No takeoff. The shadow hit.",
    "没有起飞。路过的东西不算威胁。": "No takeoff. A passing dot is not a threat.",
    "没有起飞。": "No takeoff.",
    "巨型纤维": "giant fiber",
    "阈值": "threshold",
    "个输入": "inputs",
    "抑制性": "inhibitory",
    "抑制": "inhibitory",
    "放电，当": "fires when",
    "受它影响的门：": "Affected gates:",
    "个门": "gates",
    "个视觉神经元在放电": "visual neurons firing",
    "第 ": "Step ",
  };

  const patterns = [
    [/^第 (\d+) 步$/, "Step $1"],
    [/^1 \/ 3 走一遍$/, "1 / 3 · Trace it"],
    [/^2 \/ 3 你来抓$/, "2 / 3 · Catch the fake"],
    [/^3 \/ 3 已上链$/, "3 / 3 · Live on-chain"],
    [/^(\d+) 个视觉神经元在放电$/, "$1 visual neurons firing"],
    [/^样品 (\d+)$/, "Sample $1"],
    [/^外壳印着：果蝇 1 号 · 指纹 ([0-9a-f]+)$/, "Package says: Fruit Fly 1 · fingerprint $1"],
    [/^左 (\d+) · 右 (\d+) · 路过 (\d+)$/, "left $1 · right $2 · pass $3"],
    [/^(\d+) 个视觉神经元同时放电，没过阈值$/, "$1 visual neurons fired together; threshold not reached"],
    [/^第 (\d+) 步 · 巨型纤维放电 · ([\d,]+) 个 NAND 门做的决定$/, "Step $1 · giant fiber fired · decided by $2 NAND gates"],
    [/^最多 (\d+) 个视觉神经元同时放电，没过阈值$/, "At most $1 visual neurons fired together; threshold not reached"],
    [/^([\d,]+) 个两输入 NAND 门 · 逻辑深度 (\d+) · 这一步 ([\d,—]+) 个输出 1 · 红色是巨型纤维的输出$/, "$1 two-input NAND gates · depth $2 · $3 outputs are 1 · red is the giant-fiber output"],
    [/^X Layer #([\d,]+)$/, "X Layer #$1"],
    [/^X Layer · 离线$/, "X Layer · offline"],
    [/^flyone_step\.v · 它是输入\s+(x\[\d+\])\s*，在网表里被\s*(\d+)\s*个门直接读取：$/, "flyone_step.v · It is input $1; the netlist reads it directly in $2 gates:"],
    [/^门数待真实数据编译 · 示例逻辑深度 (\d+) · 指纹 ([0-9a-f]+) · 等价检查 ([✓✗]) ([\d,]+) 组(?: · 合成示例数据)?$/, "Gate count pending real-data compilation · sample depth $1 · fingerprint $2 · equivalence $3 on $4 cases$5"],
    [/^实验台电路 = 示例果蝇回路 \+ 1 根红光输入线。(\d+) 个输入，(\d+) 个巨型纤维，门数待公布。$/, "Rig circuit = synthetic fruit-fly circuit + 1 red-light input. $1 inputs, $2 giant fibers, gate count pending."],
    [/^起飞。刺激后 (\d+) ms，黑影张到 ([\d.]+)°，离碰撞还有 (\d+) ms。$/, "Takeoff. $1 ms after stimulus, the shadow reached $2°, with $3 ms to collision."],
    [/^起飞。刺激后 (\d+) ms。没有任何黑影，是红光直接点亮了巨型纤维。$/, "Takeoff. $1 ms after stimulus. No shadow was present; red light drove the giant fiber directly."],
    [/^批量完成：(\d+) 次逼近实验（(.+)），(\d+) 次起飞。$/, "Batch complete: $1 looming trials ($2), $3 takeoffs."],
    [/^巨型纤维 · 加权和 u（不是真实膜电位） · 电极在 GF (左|右)$/, "Giant fiber · weighted sum u (not a real membrane potential) · electrode on GF $1"],
    [/^巨型纤维 · 加权和 u · 电极在 (.+) #(.+)$/, "Giant fiber · weighted sum u · electrode on $1 #$2"],
    [/^(无|沉默 LPLC2|沉默 LC4|沉默抑制|光遗传)( \+ (.+))?$/, "$1$2"],
    [/^样品 (\d+) 已装上实验台。选一种查法。$/, "Sample $1 is on the bench. Choose a test."],
    [/^受它影响的门：(\d+) \/ (\d+)（红色），一路传到 (.+) 的输出。$/, "Affected gates: $1 / $2 (red), reaching $3 output."],
    [/^FlyWire · (.+) 给巨型纤维 (\d+) 个突触$/, "FlyWire · $1 has $2 synapses onto the giant fiber"],
    [/^([\d,]+) 个 NAND 门 · 深度 (\d+) · 指纹 ([0-9a-f]+) · 等价检查 ([✓✗]) ([\d,]+) 组 · FlyWire 783$/, "$1 NAND gates · depth $2 · fingerprint $3 · equivalence $4 on $5 cases · FlyWire 783"],
    [/^实验台电路 = 果蝇回路 \+ 1 根红光输入线。(\d+) 个输入，(\d+) 个巨型纤维，([\d,]+) 个门。$/, "Rig circuit = fruit-fly circuit + 1 red-light input. $1 inputs, $2 giant fibers, $3 gates."],
    [/^已刻在 X Layer：处理器 (.+) · 电路 #(.+)。谁都能把同一个场景交给它，拿到同一个答案。$/, "Live on X Layer: processor $1 · circuit #$2. Anyone can submit the same scene and get the same answer."],
    [/^(.+)：数出来 (\d+) 个门，公开网表是 (\d+) 个。多出来的 (\d+) 个门藏在「(.+)」的模块里，已经用红框标出来。$/, "$1: counted $2 gates; the public netlist has $3. The $4 extra gates are hidden inside '$5' and marked in red."],
    [/^(.+)：(\d+) 个门，和公开网表逐格一致。$/, "$1: $2 gates, matching the public netlist cell for cell."],
    [/^(.+)：左边逼近 (\d+)\/(\d+) 次起飞，右边逼近 (\d+)\/(\d+)，小黑点路过 (\d+)\/(\d+)。(.+)$/, "$1: left loom escaped $2/$3, right loom $4/$5, dot pass $6/$7. $8"],
  ];

  const exactTerms = [
    ["个 NAND 门", " NAND gates"],
    ["门数会在真实数据编译后公布", "gate count pending real-data compilation"],
    ["门数待真实数据编译", "gate count pending real-data compilation"],
    ["门数待公布", "gate count pending"],
    ["当前页面尚未部署链上电路", "this page is not deployed on-chain yet"],
    ["计划上链", "planned on-chain step"],
    ["示例果蝇回路", "synthetic fruit-fly circuit"],
    ["示例逻辑深度", "synthetic logic depth"],
    ["示例门级电路", "synthetic gate-level circuit"],
    ["示例门级网表", "synthetic gate-level netlist"],
    ["合成示例", "synthetic sample"],
    ["刺激屏 θ", "visual field θ"],
    ["刺激屏", "visual field"],
    ["距碰撞", "time to collision"],
    ["碰撞", "collision"],
    ["635 nm 红光", "635 nm red light"],
    ["短模式起飞 · 巨型纤维驱动，翅膀来不及抬", "short-mode takeoff · giant fiber drives it before the wings lift"],
    ["左视叶", "left optic lobe"],
    ["右视叶", "right optic lobe"],
    ["抑制性输入", "inhibitory input"],
    ["等待实验……", "Awaiting experiment…"],
    ["刺激开始", "stimulus onset"],
    ["同时放电", "coincident spikes"],
    ["沉默抑制", "silence inhibition"],
    ["光遗传", "optogenetic"],
    ["其他组合", "other combinations"],
    ["正常", "normal"],
    ["没有起飞。黑影撞上来了。", "No takeoff. The shadow hit."],
    ["没有起飞。路过的东西不算威胁。", "No takeoff. A passing object is not a threat."],
    ["没有起飞。", "No takeoff."],
    ["记录中……", "Recording…"],
    ["还没有实验。", "No experiments yet."],
    ["做几次逼近实验，曲线会出现在这里。", "Run a few looming trials and the curve will appear here."],
    ["次逼近实验", "looming trials"],
    ["次起飞", "takeoffs"],
    ["起飞（", "takeoff ("],
    ["没有", "No"],
    ["给巨型纤维", "onto the giant fiber"],
    ["给", "onto "],
    ["抑制", "Inhibitory"],
    ["GF 左", "GF left"],
    ["GF 右", "GF right"],
    ["放电，当", "fires when"],
    ["神经元简化为", "neurons are simplified to "],
    ["阈值单元", "threshold units"],
    ["它是输入", "It is input"],
    ["在网表里被", "the netlist reads it directly in"],
    ["个门直接读取", "gates"],
    ["个视觉神经元", " visual neurons"],
    ["巨型纤维", "giant fiber"],
    ["左眼", "left eye"],
    ["右眼", "right eye"],
    ["阈值", "threshold"],
    ["个输入", "inputs"],
    ["个突触", "synapses"],
    ["输出 1", "outputs = 1"],
    ["门数相同", "same gate count"],
    ["还没查完", "not fully tested"],
    ["被调包了", "swapped"],
    ["未查", "untested"],
    ["不一致", "mismatch"],
    ["一致", "match"],
    ["正品", "genuine"],
    ["左边逼近", "left loom"],
    ["右边逼近", "right loom"],
    ["小黑点路过", "small-dot pass"],
    ["待机", "idle"],
    ["离线", "offline"],
    ["红光", "red light"],
    ["输入线", "input line"],
    ["（红色），一路传到 ", " (red), reaching "],
    [" 的输出。", " output."],
    ["数据：", "Data: "],
    ["神经元简化为阈值单元", "neurons are simplified to threshold units"],
    ["，详见模型文件", "; see the model file"],
    ["是独立项目，不是 TapeOut 团队出品", "is an independent project, not a TapeOut team product"],
    ["（", " ("],
    ["）", ")"],
    ["。", "."],
    ["：", ":"],
    ["，", ", "],
    ["门", "gates"],
  ];

  function translate(value) {
    if (!value || typeof value !== "string" || !/[\u3400-\u9fff]/.test(value)) return value;
    const trimmed = value.trim().replace(/\s+/g, " ");
    if (!trimmed) return value;
    if (exact[trimmed]) return value.replace(value.trim(), exact[trimmed]);
    for (const [pattern, replacement] of patterns) {
      if (pattern.test(trimmed)) return value.replace(value.trim(), trimmed.replace(pattern, replacement));
    }
    let out = value;
    for (const [from, to] of exactTerms) out = out.split(from).join(to);
    return out;
  }

  function translateElement(el) {
    if (!(el instanceof Element)) return;
    if (el.closest("script, style, textarea, input") || el.id === "researchLang") return;
    for (const attr of ["aria-label", "title", "alt"]) {
      const value = el.getAttribute(attr);
      if (value) el.setAttribute(attr, translate(value));
    }
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let pending = 0;
  function translateDom() {
    pending = 0;
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement;
        if (parent && !parent.closest("script, style, textarea, input") && parent.id !== "researchLang") {
          const next = translate(node.nodeValue);
          if (next !== node.nodeValue) node.nodeValue = next;
        }
      } else {
        translateElement(node);
      }
    }
    walker.currentNode = document.body;
  }

  function schedule() {
    if (!pending) pending = requestAnimationFrame(translateDom);
  }

  try {
    translateDom();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-label", "title", "alt"] });

    const originalFillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      return originalFillText.call(this, translate(String(text)), ...args);
    };
  } finally {
    html.classList.add("research-i18n-ready");
  }
})();
