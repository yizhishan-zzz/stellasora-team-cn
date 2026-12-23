# DPS 计算方法

> 本地计算器：`assets/js/dps.js`。总览页：`dps-report.html`。数据源：`tools/ss-data/character.json`、`tools/ss-data/EN/bin/*.json`、`assets/data/*.json`。

## 1. 角色面板

```text
ATK_Base = 90级基础ATK + 纹章/潜能固定ATK + 6张秘纹主属性ATK + 纪录3136
HP_Base  = 90级基础HP  + 纹章/潜能固定HP  + 6张秘纹主属性HP + 纪录29270
ATK_Final = ATK_Base × (1 + Total%_ATK)
HP_Final  = HP_Base  × (1 + Total%_HP)
ScalingStat = 尘沙（源初）取 HP_Final，其他角色取 ATK_Final
```

暴击率封顶到 `[0, 1]`；基础暴击率 5%，基础暴击伤害 150%。

## 2. 每秒倍率

```text
周期：普攻 3 秒一套；主控技、援护技、绝招按各自冷却
槽位倍率 = Σ(每次施放该槽位各命中段总倍率) / 槽位周期
每秒倍率 rate_type = 普攻/主控技/援护技/绝招按槽位相加 + potExtra 每秒额外倍率
```

- 命中时间轴来自 `HitDamage.json` 与技能文本/工具提示：文本次数、`areaEffectVariants`、`hitSources`、持续/间隔公式；多段重复参数按引用次数累计；互斥旋转变体保守取单 emitter 最大值。
- 已由脚本/原文确认的显式次数：赤霞绝招 P1=15；缇莉娅绝招 P2=7；璟麟援护 P1=15；希娅普攻 P1/P3 约 20 发；焦糖援护 Param2=5 枚音符；希娅绝招 40 发、选潜能 515543 后 50 发；圣夜小禾按持续时间/间隔/弹数 modifier 重算。
- 三条孤立残留引用（赤霞 141400002/141400003、圣夜菈露 158400001）在公开表无行、无工具提示且描述从不引用，按 0 倍率且不计 DPS 处理，不猜数值。

## 3. 伤害公式

```text
slotDmg[t]        = 1 + 类型增伤 + 全伤加成
elementDmg        = 1 + 本角色元素增伤
skillIntensity[t] = 1 + 匹配伤害类型的特定技能倍率
dmgMultiplier     = 1 + 文本明确“全部伤害”的通用倍率
critRate[t]       = clamp(基础5% + 通用暴击率 + 分类型暴击率, 0, 1)
critFactor[t]     = 1 + critRate[t] × (基础150% + 通用暴伤 + 分类型暴伤 − 1)
defAmend          = 1 − 40×Effective_DEF/(32×Effective_DEF+24000)，Effective_DEF=敌方DEF−defPen
resAmend          = 按有效 RES、PEN、VUL 的三段抗性曲线
slotDmgTaken[t]   = 1 + 敌方类型易伤[t] + 通用易伤
elementDmgTaken   = 1 + 敌方本元素易伤 + 全元素易伤
breakFactor       = 破韧开启 1.5，否则 1

parts[t] = ScalingStat × rate_type × slotDmg[t] × elementDmg × skillIntensity[t]
         × dmgMultiplier × critFactor[t] × resAmend × defAmend
         × slotDmgTaken[t] × elementDmgTaken × breakFactor

角色 DPS = Σ_t parts[t]       全队 DPS = Σ 角色 DPS
```

## 4. 潜能、天赋与条件

- 44 人 / 1276 潜能：按自身、全队、主控位、援护位、指定元素、敌方易伤分桶（`dps-scope.json`）。
- 动态效果按“持续时间/触发间隔 × 概率/层数”折算为稳态有效值；Maygi 有正参考时优先参考 Uptime，参考 Uptime=0 只代表该参考构建/条件未启用，不直接当作零收益。
- 天赋只结算每组第一条主动天赋；`boost` 中重复的被动面板按名称/参数/类型去重后计入固定属性（`talent-scope.json`）。
- 条件场景默认：敌方首领、满血、无盾、我方满血；敌方状态按本队技能/潜能能施加的状态；自身形态按可维持处理。条件不满足的分支不计。
- 协奏初始音符只计三张辅位秘纹：`teamNotes` 与面板音符都只汇总 `st.sub`。

## 5. 额外伤害 `potExtra`

- 命中触发的额外伤害：触发频率取对应技能命中时间轴的 `hitsPerCast`，受原文周期/概率上限约束，输出每秒额外倍率（`pot-extra.json`）。
- 已用原文/脚本确认的修正：多娜 130310003 只由灵巧态普攻计一次；多娜 513023 一轮 9 次射击→每 3 次生成 1 股=3 股/14 秒；翡冷翠 511005 基础 40% 概率，全暗队或目标带暗灼时追加 40%（等效 80%）；火垂 511525 Glow 20 层只计技能增伤。
- 其余低置信假设：缇莉娅 510703（8s/0.25s）、赤霞 514124（首只 16s 有效/18s 周期）、焦糖 514712（按主控 CD 10.5s 占满上界）、希娅 515521/515522（跟随兔按 1.5s 间隔）等；数值逐级写入但保持假设标记，不当作实测。

## 6. 时间窗口

```text
前 30 秒：25% → 100% 线性增长（积分面积 18.75 秒）
60 秒伤害  = 稳态 DPS × (18.75 + 30) = 48.75 × DPS
180 秒伤害 = 稳态 DPS × (18.75 + 150) = 168.75 × DPS
```

## 7. 已知简化

- 普攻固定 3 秒循环；技能/绝招只按冷却，不模拟能量、SP、暖机、爆发轴、卡刀。
- 攻速、冷却缩减、部分缩短间隔潜能未完整进入全部技能轴。
- Buff/debuff 与敌方状态按稳态有效值计算，不是逐帧覆盖/掉层/刷新模拟。
- 火垂主控浮游炮频率、希娅主控雪兔/夜兔频率、多娜人偶存续时间与首跳、雾语影灵攻击频率仍缺直接证据，保留基础倍率占位。
- 对逐技能模型明显漏算或放大的部分预设队，`dps.js` 另有一层社区推荐校准系数；**内置角色、站位、潜能、秘纹均保持预设不变**，不按推荐表替换潜能。依据包括 B 站星塔攻略组《薇洛（盛夏）一图流攻略》中千多双C/千印记/多娜单C≈1:1:0.95，以及各预设说明中的梯队对比（格芮四代、斯帕克拉四代、二代土印记、枫/猫眼/冬香火队等）。校准系数只是让大致伤害回到社区相对位置，属于近似修正。

## 8. 重建与验证

```bash
node tools/build-dps-scope.js
node tools/build-talent-scope.js
node tools/build-hit-schedule.js --check
node tools/build-pot-extra.js
node tools/check-dps.js
node tools/check-data.js
node tools/build-dps-report.js
```

回归覆盖面板恒等式、part/全队求和、防御/抗性内核、条件分支、hit-schedule 关键命中、potExtra 覆盖率、已确认的 bug/原文修正。总览页为静态快照，重新计算后需再次运行 `build-dps-report.js`。
