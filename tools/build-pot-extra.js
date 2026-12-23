#!/usr/bin/env node
/**
 * tools/build-pot-extra.js —— 潜能「额外伤害机制」声明式/通用解析器（第二版）
 *
 * 用法：
 *   node tools/build-pot-extra.js            生成 assets/data/pot-extra.json
 *   node tools/build-pot-extra.js --report   打印解析/覆盖明细与六条补齐项的数值
 *   node tools/build-pot-extra.js --check    在内存中重建并执行自测（不写文件）
 *
 * 只读输入（均可从 DATA_DIR/TOOLS_DIR 找到）：
 *   assets/data/characters.json / potential-levels.json / dps-data.json
 *   tools/ss-data/character.json（原始潜能/技能 params + paramsTooltips）
 *   assets/data/hit-schedule.json（可选；存在则优先读取实际每次施放命中数）
 * 唯一写入：assets/data/pot-extra.json（仅非 --check/--report 的普通运行）
 *
 * 口径：
 *   levels[lv-1]    = 期望「每秒额外倍率」（面板为基，百分比转小数），沿用旧口径。
 *   maxRate[lv-1]   = 同形状的上限兜底（>= levels）；去掉概率折扣、命中触发按实际
 *                     hitsPerCast 上界、并保留文本周期上限，供运行时封顶/灵敏度使用。
 *   capLevels       = 仅当上限兜底在该条目的任一级与 levels 不同时输出，等于 maxRate。
 *   每条 entry：{name, group, slot, levels, maxRate, capLevels?, basis, confidence,
 *                assumption, capBasis, hitDamageIds}。
 *   slot: main=前排主控位生效 / support=援护位生效 / any=通用。
 *   levels 固定 13 项稀疏对象；lv 超过 params 数组长度时 clamp 到末级。
 *
 * 规则分层：
 *   1) 通用解析：直接用 row.desc / row.params 解析“造成…”事件、周期/持续/概率/份数/上限。
 *   2) DECLARATIVE_RULES：纯数据声明，无按角色 id 的函数分支；用于旧固定输出轴公式
 *      （516202/516205/513402）与需要结合 raw 技能持续/生命周期假设的周期机制。
 *   3) 覆盖率与 unresolved 也在构建时由 raw hitDamage 证据 + 显式分类表生成，可重复核对。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'assets', 'data');
const TOOLS_DIR = __dirname;
const OUT_FILE = path.join(DATA_DIR, 'pot-extra.json');
const RAW_CHARACTER_FILE = path.join(TOOLS_DIR, 'ss-data', 'character.json');
const HIT_SCHEDULE_FILE = path.join(DATA_DIR, 'hit-schedule.json');
const MAX_LEVEL = 13;
const NORMAL_CYCLE = 3; // dps.js 固定输出轴：普攻 1 套 / 3 秒

const SLOT_OF_GROUP = { mainCore: 'main', mainNormal: 'main', supportCore: 'support', supportNormal: 'support', common: 'any' };
const CD_KEY_OF_GROUP = { mainCore: 'main', mainNormal: 'main', supportCore: 'support', supportNormal: 'support', common: 'ult' };
const DEFAULT_CD = { main: 10, support: 12, ult: 30, normal: NORMAL_CYCLE };
const TYPE_KEY = { '普攻': 'normal', '技能': 'skill', '绝招': 'ult', '印记': 'mark', '仆从': 'minion' };
const CN_NUM = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

/*
 * 纯数据声明规则（无角色 id 函数分支）。每个 event：
 *   type: normal/skill/ult/mark/minion；terms:[{param:1-based, mult?:N}]，单次触发倍率=Σ pct(param)*mult。
 *   period: 固定秒数或 {cdKey:'main'} —— 固定输出轴：每秒倍率=Σ/period。
 *   intervalSec + activeSec + cdKey —— 周期机制：每秒倍率=Σ*(activeSec/intervalSec)/CD；
 *     maxActiveSec 可高于 activeSec，只作用于 maxRate 上限。
 * 已知旧公式不伪装成通用解析结论：其输出轴假设逐条写明，confidence 下调，方便审计。
 */
const DECLARATIVE_RULES = {
  '516202': {
    confidence: 'low',
    basis: '「流影光耀斩」6×P2，按每9秒获得一次折算；普攻冲刺流光3×P3，按每3秒一次折算。',
    assumption: '沿用旧版固定输出轴（不是实测）：raw只给17道流光阈值/60秒计数buff，未给平均触发间隔；本表取特殊主控技平均9秒一次、每3秒一次长剑冲刺（普攻基础文本允许每1.5秒可触发，旧口径更保守）。',
    capBasis: '确定性固定轴，无额外文本周期上限；maxRate=levels。',
    events: [
      { type: 'skill', terms: [{ param: 2, mult: 6 }], period: 9, label: '6×P2 / 9s' },
      { type: 'normal', terms: [{ param: 3, mult: 3 }], period: 3, label: '3×P3 / 3s' }
    ]
  },
  '516205': {
    confidence: 'low',
    basis: '折返流光的技能伤害9×P1/主控CD；折返流光的普攻伤害3×P1/3秒（P1最长9级，10–13级clamp到9级）。',
    assumption: '沿用旧版固定输出轴（不是实测）：假设每次主控技有9道可折返流光、每3秒普攻循环有3道可折返流光；若没有同时选择516201/相应普攻来源，9道与3道均是旧模型假设，不额外乘暴击率等静态增益。',
    capBasis: '确定性固定轴（skill用cd.main，normal用3s），无额外文本周期上限；maxRate=levels。',
    events: [
      { type: 'skill', terms: [{ param: 1, mult: 9 }], period: { cdKey: 'main' }, label: '9×P1 / cd.main' },
      { type: 'normal', terms: [{ param: 1, mult: 3 }], period: NORMAL_CYCLE, label: '3×P1 / 3s' }
    ]
  },
  '513402': {
    confidence: 'medium',
    basis: '爆炎拳追加三段普攻伤害：一段P1、二段P2、三段P3，三段合计按每3秒一套普攻循环折算（旧口径）。',
    assumption: 'raw明确三段均为火系普攻伤害及各自数值，但未写每次循环的触发间隔；按标准3秒一套普攻输出轴、一轮含完整三段折算，不是实测触发率，不模拟弹药/攻速。',
    capBasis: '确定性固定轴（/3s），无额外文本周期上限；maxRate=levels。',
    events: [
      { type: 'normal', terms: [{ param: 1 }, { param: 2 }, { param: 3 }], period: NORMAL_CYCLE, label: '(P1+P2+P3) / 3s' }
    ]
  },
  '511601': {
    confidence: 'medium',
    basis: '主控技「麦豆回旋」额外抛出 1 颗种子，种子造成 P1 技能伤害；每次主控技 1 颗。',
    assumption: '按每次施放主控技额外 1 颗种子、每颗结算 1 次 P1，按主控技 CD 折算。',
    capBasis: '每次主控技 1 颗种子，按主控 CD；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'main' }, hitsPerTick: 1 }]
  },
  '511922': {
    confidence: 'medium',
    basis: '援护技触发风系印记时产生爆炸，造成 P1 风系技能伤害；每次技能最多触发 1 次。',
    assumption: '按每次援护技触发 1 次爆炸、P1 结算 1 次；冷却缩短 3 秒未额外增加本次折算频率。',
    capBasis: '原文每次技能最多 1 次，按援护 CD；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'support' }, hitsPerTick: 1 }]
  },
  '515524': {
    confidence: 'medium',
    basis: '希娅冲浪后残留带电区域，每 0.3 秒造成 P1 光系技能伤害，持续 1 秒。',
    assumption: '按每次触发完整持续 1 秒、每 0.3 秒一跳（1/0.3 跳），归入援护技循环 CD 折算。',
    capBasis: '周期 0.3 秒 × 持续 1 秒 / 援护 CD；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], intervalSec: 0.3, activeSec: 1, maxActiveSec: 1, cdKey: 'support', hitsPerTick: 1 }]
  },
  '512301': {
    confidence: 'low',
    basis: '泡泡在场时，杏子造成伤害有 25% 概率生成风爆；风爆原始命中 123310004 为 P1 技能伤害。',
    assumption: '按 3 秒普攻循环约 4 次命中 ×25% = 每循环 1 次风爆估算；泡泡覆盖与额外技能命中未进一步展开。',
    capBasis: '按标准 3 秒普攻循环 1 次风爆；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: NORMAL_CYCLE, hitsPerTick: 1 }]
  },
  '513023': {
    confidence: 'low',
    basis: '全队均为水系时，援护技「穿海连潮」每 3 次射击生成 1 股霜浪；霜浪结算 P1 技能伤害。raw 13032000 一轮为 P1×1+P2×2+P3×3+P4×2+P5×1 = 9 次射击，P6 是原有“最后一箭霜浪”（独立命中），不算第 10 次射击。',
    assumption: '按 9 次射击 / 3 = 3 股霜浪每援护周期、援护 CD 14 秒折算；仅在队伍三人全为水系时生效。未含 513021 可能追加的箭矢（其是否计入“射击”次数另需实机）。',
    capBasis: '每 3 次射击 1 股 × 每轮 9 次射击 = 3 股 / 援护 CD14；maxRate=levels。',
    teamCondition: { type: 'allElement', element: 'water' },
    events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'support' }, hitsPerTick: 3 }]
  },
  '511005': {
    confidence: 'medium',
    basis: '翡冷翠每次造成技能伤害时，以概率 P2=40% 追加 P1 倍率暗系技能伤害；目标附带暗灼时概率提升为 P3=80%。主控技一轮 3 次技能命中，主控 CD6 秒；raw 上限为每秒最多触发 P4=2 次。',
    assumption: '基础事件按 P2 保守估算；默认场景下本队会施加暗灼，或全暗队按 StellaDB Bug List 对非暗灼目标也强制使用 P3，追加 P3−P2=40% 的条件加成。未模拟开场尚未挂上暗灼的窗口，触发上限仍取 min(3 次命中/6s, 2 次/s)。',
    capBasis: '基础概率事件与条件加成均按主控技 3 次命中 / CD6 秒；触发次数上限 2 次/秒高于该速率，期望与上限相同。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'main' }, hitsPerTick: 3, probParam: 2, label: '3 次技能命中/6s × 40% × P1' }],
    conditionalEvents: [{
      condition: { type: 'anyOf', conditions: [{ type: 'allElement', element: 'dark' }, { type: 'enemyHasStatus', anyOf: ['暗灼'] }] },
      confidence: 'medium',
      basis: 'StellaDB Bug List（High Risk）：全暗队对无暗灼目标仍按 80% 概率触发；有暗灼目标文本本身为 80%。条件成立时在基础 40% 上追加 40%（P3−P2）。',
      assumption: '条件加成为同一事件的概率差，不新增独立触发次数；全暗队/默认有暗灼时等效总概率 80%。',
      events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'main' }, hitsPerTick: 3, probDeltaParams: [3, 2], label: '条件成立追加 40%（P3−P2）× P1' }]
    }]
  },
  '512313': {
    confidence: 'low',
    basis: '杏子闪避时生成 2 次风爆，风爆按原始命中 123310004 结算 P1 技能伤害。',
    assumption: '闪避不是固定 CD；沿用社区/模拟器的基准频率约每 10 秒 1 次闪避，即 0.2 次风爆/秒。',
    capBasis: '每 10 秒闪避一次 × 2 次风爆；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: 10, hitsPerTick: 2 }]
  },
  '512121': {
    confidence: 'medium',
    basis: '枫「火花转轮」强化为攻击力 P1×4；援护技 12 秒庇护内每 1.5 秒一枚 → 8 次 × 4×P1 / 12 秒。',
    assumption: '按 12 秒庇护完整覆盖、火花转轮每 1.5 秒触发一次（与援护技文本一致）折算；未额外模拟需要靠暴击叠旋刃才维持庇护的启动时间，属于偏上限的稳态。',
    capBasis: '文本周期上限：1.5 秒/枚 × 12 秒庇护 / 援护 CD12；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1, mult: 4 }], intervalSec: 1.5, activeSec: 12, maxActiveSec: 12, cdKey: 'support', label: '8 次 × 4×P1 / 12s' }]
  },
  '512122': {
    confidence: 'medium',
    basis: '施放飞火庇护后每秒获得 1 层旋刃，最多 6 层；每次获得旋刃发射 1 枚「回旋魔刃」造成 P1 火系技能伤害 → 6 枚 / 援护 CD12。',
    assumption: '按获得满 6 层、每层均触发一枚回旋魔刃计算；未计入 512125 的额外一枚（该条独立建模），也不假定庇护以外的续存。',
    capBasis: '文本上限：6 层 = 6 枚/次援护，按援护 CD12；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], period: { cdKey: 'support' }, hitsPerTick: 6, label: '6×P1 / cd.support' }]
  },
  '515521': {
    confidence: 'low',
    basis: '援护技结束后呼叫 2 台雪兔跟随主控，持续 8 秒，每台发射子弹造成 P1 技能伤害。',
    assumption: 'raw 未给雪兔跟随状态下的射击间隔；沿用普通攻击轮转中单台雪兔约每 1.5 秒行动一次，2 台 × 8/1.5 ≈ 10.67 发/援护周期。',
    capBasis: '文本生命周期 8 秒、2 台雪兔，按 1.5 秒间隔；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], intervalSec: 1.5, activeSec: 8, maxActiveSec: 8, hitsPerTick: 2, cdKey: 'support', label: '2 台 × 8/1.5 × P1 / cd.support' }]
  },
  '515522': {
    confidence: 'low',
    basis: '援护技结束后呼叫 2 台夜兔，持续 4 秒，每台发射导弹造成 P1 技能伤害。',
    assumption: 'raw 未给夜兔跟随状态下的射击间隔；沿用普通攻击轮转中单台夜兔约每 1.5 秒行动一次，2 台 × 4/1.5 ≈ 5.33 发/援护周期。',
    capBasis: '文本生命周期 4 秒、2 台夜兔，按 1.5 秒间隔；maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], intervalSec: 1.5, activeSec: 4, maxActiveSec: 4, hitsPerTick: 2, cdKey: 'support', label: '2 台 × 4/1.5 × P1 / cd.support' }]
  },
  '510703': {
    confidence: 'medium',
    basis: '「戍卫」期间每0.25秒1次技能伤害×P2；raw主控技「圣盾强护」最多持续8秒，主控CD8秒→8/0.25=32跳/8秒=4跳/秒。',
    assumption: '按每次主控技打满8秒戍卫、每0.25秒一跳（完整间隔32跳，不计t=0额外首跳）的周期上限折算，非实测覆盖率；目标数不加乘，光易伤等静态效果归potFx。',
    capBasis: '文本周期上限4次/秒（0.25秒/跳）×持续8秒/CD8；无额外次数上限、无概率，maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 2 }], intervalSec: 0.25, activeSec: 8, maxActiveSec: 8, cdKey: 'main', label: '32跳×P2 / 8s' }]
  },
  '514124': {
    confidence: 'low',
    basis: '援护技首个赤龙/寅虎的「炽火结界」每0.5秒1次仆从伤害×P1；raw援护CD18秒、每2秒召唤1只共3只，仅首个带结界。',
    assumption: 'raw未给仆从生命周期。保守假设首只于施放后2秒出现、持续到下次援护施放（18秒）→有效16秒=32跳/18秒；maxRate上限按首只从t=0起占满18秒（36跳/18秒）兜底。均为有据假设，不是实测。',
    capBasis: '无文本次数上限；期望uplife=16/18，maxRate上限按uplife=18/18→2跳/秒（36跳/CD18）。',
    events: [{ type: 'minion', terms: [{ param: 1 }], intervalSec: 0.5, activeSec: 16, maxActiveSec: 18, cdKey: 'support', label: '32跳（上界36跳）×P1 / 18s' }]
  },
  '511501': {
    confidence: 'high',
    basis: '炮击形态期间「雪崩·浮游炮」每0.5秒造成P2×4的普攻伤害；raw主控技「炽星轮射」炮击形态持续14秒，主控CD20秒→28跳（每跳4×P2）/20秒=1.4跳/秒等效。',
    assumption: '假设每次主控技打满14秒炮击形态、每0.5秒同时齐射一次并结算P2×4（x4已作为单次倍率乘入，不再重复乘4次），未模拟raw所述“提升攻速可缩短间隔”（无数值），不乘目标数。',
    capBasis: '文本周期上限：0.5秒/跳×完整14秒形态/CD20；无额外次数上限/概率，maxRate=levels。',
    events: [{ type: 'normal', terms: [{ param: 2, mult: 4 }], intervalSec: 0.5, activeSec: 14, maxActiveSec: 14, cdKey: 'main', label: '28跳×(4×P2) / 20s' }]
  },
  '514712': {
    confidence: 'low',
    basis: '「恶魔音响」连接线每0.5秒1次暗系仆从伤害×P1；raw主控技「合奏舞台」CD10.5秒，raw未给连接线/音响持续时间。',
    assumption: '无明确持续时间，不能宣称实测覆盖；按明确假设“连接线占满整个主控技周期10.5秒”作为周期上限代理：21跳/10.5秒=2跳/秒（100%覆盖）。若实际有上线/断线，本值会高估。',
    capBasis: '无文本周期次数上限；以主控CD10.5秒作为连接线生命周期上限：2跳/秒×10.5/10.5；maxRate=levels（此条levels已是周期上限假设值）。',
    events: [{ type: 'minion', terms: [{ param: 1 }], intervalSec: 0.5, activeSec: 10.5, maxActiveSec: 10.5, cdKey: 'main', label: '21跳×P1 / 10.5s' }]
  },
  '512601': {
    confidence: 'medium',
    basis: '主控技「登台暖场」额外2顶魔术帽，每0.25秒造成P1技能伤害；raw潜能tooltip hitSources：AdventureBullet 14速/8秒寿命×1、2速/5秒寿命×1；主控CD12秒→(8/0.25+5/0.25)=32+20=52跳/12秒。',
    assumption: '假设每顶额外帽独立按自身寿命每0.25秒造成1次P1：8秒帽32跳、5秒帽20跳；前5秒两帽并存各自计跳（不串行、不额外乘目标数）。raw只列hitSources未给逐跳日志，非实测。',
    capBasis: '寿命上限即raw hitSources的8秒/5秒；总52跳/CD12；无额外文本次数上限/概率，maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 1 }], intervalSec: 0.25, activeSec: 13, maxActiveSec: 13, cdKey: 'main', label: '52跳×P1 / 12s' }]
  },
  '515902': {
    confidence: 'medium',
    basis: '施放主控技「玉石生春」额外生成1个瑞兆，瑞兆间光线每0.6秒造成P3技能伤害；raw主控技瑞兆持续8秒，主控CD14秒→(8/0.6)/14=13.333跳/14秒≈0.952381次/秒，用P3。',
    assumption: '假设每次主控技打满8秒、每0.6秒1次连线伤害，按连续速率8/0.6=13.333跳不向下取整；不额外乘瑞兆个数/连接条数。raw潜能tip无hitSources，非实测。',
    capBasis: '文本周期上限0.6秒/跳×持续8秒/CD14；无额外次数上限/概率，maxRate=levels。',
    events: [{ type: 'skill', terms: [{ param: 3 }], intervalSec: 0.6, activeSec: 8, maxActiveSec: 8, cdKey: 'main', label: '13.333跳×P3 / 14s' }]
  }
};

// 仅当 hit-schedule.json 与 raw 都无法给出命中数时的最后兜底；不再有固定 3 次。
const EXPLICIT_TRIGGERS_PER_CAST = { '510304': 6, '511705': 2 };

// 饱和度分类（基于 raw hitDamage 证据的逐条人工复核；仅这些不参与程序自动命中数推断）。
const UNRESOLVED_CLASSIFICATION = {
  '513311': { damageType: false, category: 'damage-enhancement', reason: '只提升风系伤害并赋予绝招触发风系印记的资格；没有独立的额外伤害实例，印记触发由通用印记率承接。' },
  '513323': { damageType: false, category: 'field-generation', reason: '延长花海持续时间并允许生成花海；本身不造成一次额外伤害，花海伤害由既有技能/机制承接。' },
  '510742': { damageType: false, category: 'shield', reason: '只有缇莉娅最大生命&Param2&的护盾（持续&Param3&秒），护盾量不是伤害。' },
  '514210': { damageType: false, category: 'shield', reason: '5次普攻后获得基础最大生命&Param1&的护盾（持续&Param2&秒），非伤害。' },
  '516012': { damageType: false, category: 'shield', reason: '「泡泡蛙」造成伤害时薇洛获得基础攻击力&Param1&的护盾（持续&Param2&秒），非额外伤害。' },
  '511601': { damageType: true, category: 'extra-damage', reason: '主控技额外抛出1颗种子造成伤害；系数见raw tip 116310001的P1，但描述没有“造成…攻击力&Param&”结构，尚未数值化。' },
  '511922': { damageType: true, category: 'extra-damage', reason: '援护技触发风印时爆炸，raw tip 119503001×P1；文本“造成&Param1&风系技能伤害”缺攻击力锚点并混有冷却缩减/触发次数，未自动解析。' },
  '512301': { damageType: true, category: 'extra-damage', reason: '「风爆」25%概率由造成伤害触发；伤害系数只在raw tip 123310004（P1技能伤害），描述仅写生成风爆与增益，未自动解析。' },
  '512313': { damageType: true, category: 'extra-damage', reason: '闪避时生成2次「风爆」；raw tip 123310004给出P1技能伤害，但描述未写伤害系数与触发输出轴，未数值化。' },
  '513023': { damageType: true, category: 'extra-damage', reason: '全水系队时援护每3次射击生成1股霜浪，raw tip 130523001×P1；生成频率依赖射击计数，无独立CD/持续模型，未数值化。' },
  '515524': { damageType: true, category: 'extra-damage', reason: '带电区域每0.3秒造成P1光系技能伤害持续1秒，raw tip 155322401；描述缺攻击力锚点，未自动解析（已由显式 DECLARATIVE_RULES 建模，此旧分类仅作兼容记录）。' },
  '511702': { damageType: false, category: 'damage-enhancement', reason: '只提高下次主控技的伤害倍率（最多叠3层），raw hitDamageId是被强化后的技能命中，不是额外伤害实例；属倍率强化，不是盾/疗/utility，但不计入potExtra独立实例分母。' },
  '512004': { damageType: false, category: 'attack-mode-enhancement', reason: '消耗涡量改变普攻出弹/伤害倍率，不生成独立于普攻的额外伤害次数；属普攻形态强化，由其它增伤/命中层处理。' },
  '512724': { damageType: false, category: 'damage-enhancement', reason: '提升「浪域」伤害倍率并持续击退，raw hitDamageId为被强化的既有技能命中，无新增伤害实例。' },
  '513905': { damageType: false, category: 'damage-conversion', reason: '将绝招二段命中由绝招伤害转成技能伤害并加自身技能增伤；raw hitDamageNote明确Replaces既有命中，是类型替换/强化而非额外实例。' },
  '513908': { damageType: false, category: 'damage-conversion', reason: '全水系时把既有绝招/普攻命中转为印记伤害并给增伤上限；raw hitDamageNote为Replaces，不是独立额外伤害实例。' }
};

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function round6(v) { return Math.round(v * 1e6) / 1e6; }
function isPctArray(arr) {
  return Array.isArray(arr) && arr.length > 0 && arr.every(function (v) { return typeof v === 'string' && v.indexOf('%') >= 0; });
}
function arrAt(arr, lv) { return arr[Math.max(0, Math.min(arr.length - 1, lv - 1))]; }
function pctAt(arr, lv) {
  const n = parseFloat(String(arrAt(arr, lv)).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n / 100 : NaN;
}
function numAt(arr, lv) {
  const n = parseFloat(String(arrAt(arr, lv)).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : NaN;
}
function pctParam(row, pidx, lv) {
  const arr = row.params && row.params[pidx - 1];
  if (!isPctArray(arr)) return NaN;
  return pctAt(arr, lv);
}
function numParam(row, pidx, lv) {
  const arr = row.params && row.params[pidx - 1];
  if (!arr || !arr.length) return NaN;
  const n = parseFloat(String(arrAt(arr, lv)).replace(/%/g, ''));
  return isFinite(n) ? n : NaN;
}

function roundSparse(obj) {
  const out = {};
  Object.keys(obj).forEach(function (k) {
    const v = obj[k];
    if (isFinite(v) && v > 0) out[k] = round6(v);
  });
  return out;
}
function sparseEqual(a, b) {
  const ka = Object.keys(a || {}), kb = Object.keys(b || {});
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || a[ka[i]] !== b[ka[i]]) return false;
  return true;
}
function addVals(dst, src) {
  Object.keys(src || {}).forEach(function (k) { dst[k] = (dst[k] || 0) + src[k]; });
}
function readRawMap(chars) {
  const map = {};
  if (!fs.existsSync(RAW_CHARACTER_FILE)) return map;
  let raw;
  try { raw = readJson(RAW_CHARACTER_FILE); } catch (e) { return map; }
  chars.forEach(function (c) {
    const r = raw[String(c.sid)];
    if (!r) return;
    Object.keys(r.potential || {}).forEach(function (g) {
      (r.potential[g] || []).forEach(function (p) {
        map[String(p.id)] = {
          raw: p, group: g, charId: c.id, charName: c.name, rawChar: r
        };
      });
    });
  });
  return map;
}
function hitIdsOf(rawInfo) {
  if (!rawInfo || !rawInfo.raw) return [];
  const p = rawInfo.raw;
  const ids = [];
  (p.paramsTooltips || []).concat(p.hiddenParamsTooltips || []).forEach(function (t) {
    if (t && t.hitDamageId != null && ids.indexOf(String(t.hitDamageId)) < 0) ids.push(String(t.hitDamageId));
  });
  return ids;
}

// ---------------------------------------------------------------------------
// 每次施放实际命中数：hit-schedule.json 优先；否则 raw tooltip 的重复段提示/
// hitSources 弹体来源；再否则用显式 maxTriggersPerCast 表或 1（绝不固定 3）。
// ---------------------------------------------------------------------------
const SOURCE_TO_SLOT = { normal: 'normalAtk', main: 'skill', support: 'supportSkill', ult: 'ultimate' };
const SLOT_ALIASES = {
  normalAtk: ['normalatk', 'normal', 'auto', 'autoattack', 'normal_attack'],
  skill: ['skill', 'skills', 'main', 'mainSkill', 'mainskill', 'main_skill'],
  supportSkill: ['supportskill', 'support', 'support_skill'],
  ultimate: ['ultimate', 'ult', 'ultimateskill', 'ultimate_skill']
};
function makeHitCounter(dpsData, rawMap) {
  let schedule = null;
  let scheduleState = { available: false, reason: 'file-missing', path: 'assets/data/hit-schedule.json' };
  if (fs.existsSync(HIT_SCHEDULE_FILE)) {
    try {
      schedule = readJson(HIT_SCHEDULE_FILE);
      scheduleState = {
        available: !!(schedule && schedule.chars), reason: schedule && schedule.chars ? 'loaded' : 'invalid-shape',
        path: 'assets/data/hit-schedule.json'
      };
    } catch (e) {
      scheduleState = { available: false, reason: 'json-error: ' + e.message, path: 'assets/data/hit-schedule.json' };
    }
  }
  let hitsLib = null, libTried = false;
  const rawCache = {}, resultCache = {}, usage = [];

  function canonSlot(slot) {
    const s = String(slot || '').toLowerCase();
    const keys = Object.keys(SLOT_ALIASES);
    for (let i = 0; i < keys.length; i++) if (SLOT_ALIASES[keys[i]].some(function (a) { return a.toLowerCase() === s; })) return keys[i];
    return null;
  }
  function allowedTypes(slot) {
    if (slot === 'normalAtk') return ['normal'];
    if (slot === 'ultimate') return ['ult', 'ultimate', 'skill'];
    return ['skill'];
  }
  function pickHits(hits, slot) {
    if (!Array.isArray(hits) || !hits.length) return 0;
    const allowed = allowedTypes(slot);
    let sum = 0, any = false;
    hits.forEach(function (h) {
      const tp = String((h && h.damageType && h.damageType.key) || (h && h.type) || '').toLowerCase();
      if (tp && allowed.indexOf(tp) >= 0) { sum += (Number(h.hitsPerCast) > 0 ? Number(h.hitsPerCast) : (Number(h.repeatFromDesc) > 0 ? Number(h.repeatFromDesc) : 1)); any = true; }
      else if (tp && tp.indexOf('skill') >= 0 && allowed.indexOf('skill') >= 0) { sum += Number(h.hitsPerCast) > 0 ? Number(h.hitsPerCast) : 1; any = true; }
    });
    if (any && sum > 0) return sum;
    // 无 type 字段的 schedule 条目：退而求其次全部相加
    let all = 0;
    hits.forEach(function (h) { const v = Number(h && h.hitsPerCast); if (isFinite(v) && v > 0) all += v; });
    return all;
  }
  function fromSchedule(cid, slot) {
    if (!schedule || !schedule.chars) return null;
    const ch = schedule.chars[cid];
    if (!ch) return null;
    if (ch.hitsPerCast && Number(ch.hitsPerCast[slot]) > 0) {
      return { hits: Number(ch.hitsPerCast[slot]), source: 'hit-schedule.json chars.' + cid + '.hitsPerCast.' + slot };
    }
    if (ch.hitCounts && Number(ch.hitCounts[slot]) > 0) {
      return { hits: Number(ch.hitCounts[slot]), source: 'hit-schedule.json chars.' + cid + '.hitCounts.' + slot };
    }
    if (Array.isArray(ch.entries) && ch.entries.length) {
      const es = ch.entries.filter(function (e) { return e && canonSlot(e.slot) === slot; });
      if (es.length) {
        const h = pickHits(es, slot);
        if (h > 0) return { hits: h, source: 'hit-schedule.json chars.' + cid + '.entries[' + slot + '].hitsPerCast' };
      }
    }
    return null;
  }
  function fromRaw(cid, slot) {
    const info = rawMap[cid];
    if (!info || !info.rawChar) return null;
    if (!libTried) {
      libTried = true;
      try { hitsLib = require('./dps-hit-lib.js'); } catch (e) { hitsLib = null; }
    }
    if (!hitsLib) return null;
    let built;
    try {
      if (!rawCache[info.rawChar.id]) rawCache[info.rawChar.id] = hitsLib.buildCharacterHits(info.rawChar);
      built = rawCache[info.rawChar.id];
    } catch (e) { return null; }
    const s = built && built.skills && built.skills[slot];
    if (!s || !Array.isArray(s.hits)) return null;
    const allowed = allowedTypes(slot);
    let sum = 0, any = false;
    s.hits.forEach(function (h) {
      if (!h || h.missing) return;
      const tp = String((h.damageType && h.damageType.key) || '').toLowerCase();
      if (!(allowed.indexOf(tp) >= 0 || (tp === 'skill' && allowed.indexOf('skill') >= 0))) return;
      let n = Number(h.repeatFromDesc);
      if (!(isFinite(n) && n > 0)) n = (Array.isArray(h.hitSources) && h.hitSources.length > 0) ? h.hitSources.length : 1;
      sum += n;
      any = true;
    });
    if (any && sum > 0) return {
      hits: sum,
      source: 'raw character.json ' + slot + ' hits (repeatFromDesc/hitSources, type=' + allowed.join('/') + ')'
    };
    return null;
  }
  function get(cid, slot, potId) {
    if (!RAW_CHARACTER_FILE) return null;
    const key = cid + '|' + slot;
    if (resultCache[key]) return resultCache[key];
    let res = fromSchedule(cid, slot);
    if (!res) res = fromRaw(cid, slot);
    if (!res) {
      const ex = potId ? Number(EXPLICIT_TRIGGERS_PER_CAST[String(potId)]) : NaN;
      if (isFinite(ex) && ex > 0) res = { hits: ex, source: 'explicit maxTriggersPerCast table' };
      else res = { hits: 1, source: 'explicit fallback 1 per cast (no schedule/raw hit count)' };
    }
    res = { hits: res.hits, source: res.source };
    resultCache[key] = res;
    return res;
  }
  return {
    get: get,
    remember: function (cid, potId, slot, info, usedForExpected) {
      usage.push({ charId: cid, potId: String(potId), slot: slot, hitsPerCast: info.hits, source: info.source, usedForExpected: !!usedForExpected });
    },
    scheduleState: function () { return scheduleState; },
    usage: function () {
      const seen = {}, out = [];
      usage.forEach(function (u) {
        const k = [u.charId, u.potId, u.slot, u.hitsPerCast, u.source].join('|');
        if (!seen[k]) { seen[k] = { charId: u.charId, potId: u.potId, slot: u.slot, hitsPerCast: u.hitsPerCast, source: u.source, usedForExpected: !!u.usedForExpected }; out.push(seen[k]); }
        else if (u.usedForExpected) seen[k].usedForExpected = true;
      });
      return out;
    }
  };
}

// 通用解析器在 evalAt 时使用：命中触发次数取当前角色该技能的 hit-schedule 实际每次施放命中数。
let ACTIVE_COUNTER = null, ACTIVE_CHAR = null, ACTIVE_POT = null;
function realHitsPerCast(src, groupCDKey) {
  if (!ACTIVE_COUNTER) return 1;
  let key = src && src.key ? src.key : (groupCDKey === 'main' ? 'main' : groupCDKey === 'support' ? 'support' : 'ult');
  if (key === 'normal') key = 'normal';
  const slot = SOURCE_TO_SLOT[key] || 'ultimate';
  const info = ACTIVE_COUNTER.get(ACTIVE_CHAR, slot, ACTIVE_POT);
  if (info) ACTIVE_COUNTER.remember(ACTIVE_CHAR, ACTIVE_POT, slot, info, !!(src && src.isHit));
  return Math.max(1, Number(info && info.hits) || 1);
}

// 声明式规则求值：返回单个事件在该级的每秒额外倍率；forMax 只放宽到 maxActiveSec 上界。
function evalRuleEvent(ev, row, cd, lv, forMax) {
  let base = 0;
  for (let i = 0; i < ev.terms.length; i++) {
    const t = ev.terms[i];
    const p = pctParam(row, t.param, lv);
    const m = Number(t.mult == null ? 1 : t.mult);
    if (!isFinite(p) || !isFinite(m)) return NaN;
    base += p * m;
  }
  if (!(base > 0)) return NaN;
  // 概率触发事件：probParam 为概率参数（如 40% → 0.4）；probDeltaParams:[高,低] 用于条件加成（80%-40%）。
  let prob = 1;
  if (ev.probParam != null) {
    prob = pctParam(row, Number(ev.probParam), lv);
    if (!(prob > 0)) return NaN;
  }
  if (Array.isArray(ev.probDeltaParams)) {
    const hi = pctParam(row, Number(ev.probDeltaParams[0]), lv);
    const lo = pctParam(row, Number(ev.probDeltaParams[1]), lv);
    prob = hi - lo;
    if (!(prob > 0)) return NaN;
  }
  let rate;
  if (ev.intervalSec != null) {
    const interval = Number(ev.intervalSec);
    const active = Number(forMax && ev.maxActiveSec != null ? ev.maxActiveSec : ev.activeSec);
    const refCd = Number(cd[ev.cdKey]);
    if (!(interval > 0) || !(active > 0) || !(refCd > 0)) return NaN;
    rate = (active / interval) / refCd;
  } else {
    let period;
    if (ev.period && typeof ev.period === 'object') period = Number(cd[ev.period.cdKey]);
    else period = Number(ev.period);
    if (!(period > 0)) return NaN;
    rate = 1 / period;
  }
  const v = base * rate * (Number(ev.hitsPerTick) > 0 ? Number(ev.hitsPerTick) : 1) * prob;
  return isFinite(v) && v > 0 ? v : NaN;
}

// 描述预处理：去掉 @@ 标记；把“攻击力&Param1&x3，&Param2&的风系技能伤害”这种跨逗号的多段倍率列表统一成顿号
function normalizeDesc(desc) {
  return String(desc || '')
    .replace(/@@/g, '')
    .replace(/((?:攻击力|最大生命|基础最大生命|基础攻击力|生命上限)&Param\d+&(?:(?:x|×|\*)(?:&Param\d+&|\d+(?:\.\d+)?))?)，(?=&Param\d+&)/g, '$1、');
}
function splitClauses(desc) {
  return normalizeDesc(desc).split(/[。；;]/).map(function (s) { return s.trim(); }).filter(Boolean);
}

// “发射 N 道 / 分裂为 N 枚 / 产生 N 个 / 追加 N 次 …” 的命中数量；紧跟在“每”后面的是阈值/周期，不算数量
const COUNT_VERBS = '(?:分裂产生|额外生成|额外扔出|额外发射|额外产生|连续生成|额外进行|发射|分裂为|分裂出|生成|产生|追加|挥舞|射出|扔出|出现|召唤|释放|打出|落下|丢出|投出|抛出|形成|斩出|挥出|放出|喷出|散布|留下|布置|放置|投下|丢下|洒出|撒出|掉落|进行|攻击|射击|弹射|挥动|横扫|轰炸|连斩|触发)';
const COUNT_UNITS = '(?:道|枚|颗|发|个|只|台|顶|面|瓶|根|把|滴|片|波|次)';
const COUNT_RE = new RegExp('(?<!每)' + COUNT_VERBS + '\\s*(?:了)?\\s*(?:&Param(\\d+)&|([一二两三四五六七八九十]+)|(\\d+(?:\\.\\d+)?))\\s*' + COUNT_UNITS + '(?!目标|敌人|敌方|角色|队友|友方|名|伤害|攻击|技能|绝招|印记|效果|层|秒|点)', 'g');
const UNIT_EVENT_RE = /(?:每(?:1)?(?:道|枚|颗|发|滴|根|个|只|台|顶|面|瓶|把|片|波|次)[^，。；;]{0,8}?造成|分别造成|各造成)/;
const HIT_TRIGGER_RE = /(?:造成|受到|命中|暴击|消灭|击败|闪避|触发)[^，。；;]{0,8}?时/;
const PROB_RE = /(?:有|为)?\s*(?:&Param(\d+)&%?|(\d+(?:\.\d+)?)%)\s*(?:的)?概率/g;
const DURATION_RE = /持续(?:喷发)?(?:&Param(\d+)&|(\d+(?:\.\d+)?))秒/;

function findHitCount(row, segs, si, before, unitEvent, lv) {
  function tryText(text) {
    if (!text) return null;
    COUNT_RE.lastIndex = 0;
    let m, last = null;
    while ((m = COUNT_RE.exec(text))) last = m;
    if (!last) return null;
    let v;
    if (last[1]) v = numParam(row, +last[1], lv);
    else if (last[2]) v = CN_NUM[last[2]];
    else v = parseFloat(last[3]);
    return (isFinite(v) && v > 0) ? v : null;
  }
  let v = tryText(before);
  if (v != null) return v;
  if (unitEvent) {
    for (let j = si - 1; j >= 0; j--) { v = tryText(segs[j]); if (v != null) return v; }
  } else if (si - 1 >= 0) {
    v = tryText(segs[si - 1]);
    if (v != null) return v;
  }
  return 1;
}

function findPeriodic(row, segs, si, before, lv) {
  // 1) 紧邻上下文：上一分段 + 本分段“造成”之前，认“每秒”与“每(隔)X秒”
  // 2) 同分句更早的分段：只认带数字的“每(隔)X秒”，且后面不能接“获得能量/提升/…”这类明显不是本事件的动作
  const texts = [];
  if (si - 1 >= 0) texts.push(segs[si - 1]);
  texts.push(before || '');
  for (let j = si - 2; j >= 0; j--) texts.push(segs[j]);
  for (let ti = 0; ti < texts.length; ti++) {
    const text = texts[ti];
    if (!text) continue;
    const re = /每(?:隔)?(?:&Param(\d+)&|(\d+(?:\.\d+)?))秒/g;
    let m;
    while ((m = re.exec(text))) {
      if (ti >= 2) {
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 8);
        if (/^(?:额外)?(?:获得|回复|恢复|提升|提高|积攒|累积|减少|消耗|缩短|降低|移除|清除|延长|使|为|的)/.test(after)) continue;
      }
      const iv = m[1] ? numParam(row, +m[1], lv) : parseFloat(m[2]);
      if (isFinite(iv) && iv > 0) return { pidx: m[1] ? +m[1] : 0, v: m[2] ? parseFloat(m[2]) : 0 };
    }
    if (ti < 2 && text.indexOf('每秒') >= 0 && !/每秒[^，。；;]{0,10}?(?:最多|至多)?(?:触发|造成)[^，。；;]{0,6}?次/.test(text)) {
      return { pidx: 0, v: 1 };
    }
  }
  return null;
}

function findProbDesc(row, texts) {
  for (let ti = 0; ti < texts.length; ti++) {
    const text = texts[ti];
    if (!text) continue;
    PROB_RE.lastIndex = 0;
    const m = PROB_RE.exec(text);
    if (!m) continue;
    if (m[1]) return { pidx: +m[1] };
    return { v: Math.min(1, parseFloat(m[2]) / 100) };
  }
  return null;
}
function probAt(row, desc, lv) {
  if (!desc) return 1;
  if (desc.pidx) {
    const arr = row.params[desc.pidx - 1];
    if (isPctArray(arr)) { const v = pctAt(arr, lv); if (v > 0 && v <= 1) return v; }
    const n = numParam(row, desc.pidx, lv);
    return (isFinite(n) && n > 0) ? Math.min(1, n / 100) : 1;
  }
  return desc.v;
}

function findCaps(row, lv, capText) {
  let rateCap = null;
  let swingMult = 1;
  function setRate(v) { if (isFinite(v) && v > 0) rateCap = (rateCap == null) ? v : Math.min(rateCap, v); }
  function countVal(p, n) { if (p) { const v = numParam(row, +p, lv); return isFinite(v) && v > 0 ? v : 1; } return n ? parseFloat(n) : 1; }
  let m;
  const reA = /每(?:隔)?(?:&Param(\d+)&|(\d+(?:\.\d+)?))秒[^，。；;]{0,14}?(?:最多|至多|可|能)?(?:额外)?(?:触发|造成)(?:&Param(\d+)&|(\d+)|一)?次/g;
  while ((m = reA.exec(capText))) {
    const iv = m[1] ? numParam(row, +m[1], lv) : parseFloat(m[2]);
    setRate(countVal(m[3], m[4]) / iv);
  }
  const reB = /每秒[^，。；;]{0,14}?(?:最多|至多|可|能)?(?:额外)?(?:触发|造成)(?:&Param(\d+)&|(\d+)|一)?次/g;
  while ((m = reB.exec(capText))) setRate(countVal(m[1], m[2]));
  const reD = /每次[^，。；;]{0,10}?(?:最多|至多)(?:可|能)?(?:额外)?触发(?:&Param(\d+)&|(\d+)|一)?次/g;
  while ((m = reD.exec(capText))) { const n = countVal(m[1], m[2]); if (n > swingMult) swingMult = n; }
  return { rateCap: rateCap, swingMult: swingMult };
}

function findDuration(row, lv, clauses, ci, segs, si, before, window) {
  function readMatch(text) {
    if (!text) return null;
    const m = DURATION_RE.exec(text);
    if (!m) return null;
    const v = m[1] ? numParam(row, +m[1], lv) : parseFloat(m[2]);
    return (isFinite(v) && v > 0) ? v : null;
  }
  let d;
  // 紧接着的下一分段：必须是单纯的“持续 X 秒”，排除“同时使目标…持续 X 秒”这类增益/减益持续时间
  if (si + 1 < segs.length && segs[si + 1].indexOf('造成') < 0) {
    const nx = segs[si + 1];
    if (!/(?:使|令|提升|提高|降低|减少|获得|附加|叠加|回复|恢复)/.test(nx)) { d = readMatch(nx); if (d != null) return d; }
  }
  d = readMatch(window); if (d != null) return d;
  d = readMatch(before); if (d != null) return d;
  if (si > 0) { d = readMatch(segs[si - 1]); if (d != null) return d; }
  // 上一句描述的是该领域/护盾的持续时间（如“产生领域，持续&Param1&秒。领域持续期间，每0.5秒…”）
  if (ci > 0) {
    const cur = clauses[ci];
    if (/持续期间|领域|期间/.test(cur)) { d = readMatch(clauses[ci - 1]); if (d != null) return d; }
  }
  return null;
}

function detectSource(segs, si, before) {
  let searchText = segs.slice(Math.max(0, si - 3), si).concat([before || '']).join('，');
  searchText = searchText.replace(/(普攻|技能|绝招|印记|仆从)伤害/g, '伤害');
  let key = null;
  if (searchText.indexOf('普攻') >= 0) key = 'normal';
  else if (searchText.indexOf('援护技') >= 0) key = 'support';
  else if (searchText.indexOf('主控技') >= 0) key = 'main';
  else if (searchText.indexOf('绝招') >= 0) key = 'ult';
  if (!key) return null;
  const isHit = key !== 'normal' && HIT_TRIGGER_RE.test(searchText);
  return { key: key, isHit: isHit };
}

function inferType(context) {
  const ctx = context.replace(/伤害提升[^，。；;]*/g, '');
  if (ctx.indexOf('普攻') >= 0) return { type: 'normal', explicit: false };
  if (ctx.indexOf('绝招') >= 0) return { type: 'ult', explicit: false };
  if (ctx.indexOf('印记') >= 0) return { type: 'mark', explicit: false };
  if (ctx.indexOf('仆从') >= 0) return { type: 'minion', explicit: false };
  if (ctx.indexOf('技能') >= 0 || ctx.indexOf('主控技') >= 0 || ctx.indexOf('援护技') >= 0) return { type: 'skill', explicit: false };
  return null;
}

// 解析一个“造成…”事件，返回 { type, explicitType, evalAt(lv) } 或 null
function buildEvent(row, clauses, ci, segs, si, before, window, cd, requireExplicitType) {
  // 1) 倍率基值：攻击力/最大生命 + &ParamN&（必须是百分比数组），后缀 xN / *N 与 顿号/逗号/和 连接的多段倍率
  const sm = /(?:攻击力|最大生命|基础最大生命|基础攻击力|生命上限)&Param(\d+)&/.exec(window);
  if (!sm) return null;
  const firstIdx = +sm[1];
  if (!isPctArray(row.params && row.params[firstIdx - 1])) return null;
  const items = [{ pidx: firstIdx, mult: 1, multPidx: 0 }];
  let pos = sm.index + sm[0].length;
  for (;;) {
    const rest = window.slice(pos);
    const mm = /^\s*(?:x|×|\*)\s*(?:&Param(\d+)&|(\d+(?:\.\d+)?))/.exec(rest);
    if (mm) {
      const it = items[items.length - 1];
      if (mm[1]) it.multPidx = +mm[1]; else it.mult = parseFloat(mm[2]);
      pos += mm[0].length;
      continue;
    }
    const sep = /^\s*(?:、|，|,|和|及|与)\s*(?=&Param\d+&)/.exec(rest);
    if (sep) {
      const tail = window.slice(pos + sep[0].length);
      const pm = /^&Param(\d+)&/.exec(tail);
      if (!pm) break;
      if (!isPctArray(row.params && row.params[+pm[1] - 1])) return null;
      items.push({ pidx: +pm[1], mult: 1, multPidx: 0 });
      pos += sep[0].length + pm[0].length;
      continue;
    }
    break;
  }
  // 2) 伤害类型：优先明写的“XX伤害”，否则按同分句关键词保守推断
  const tm = /(普攻|技能|绝招|印记|仆从)伤害/.exec(window);
  const typeCtx = (si > 0 ? segs.slice(Math.max(0, si - 2), si).join('，') + '，' : '') + before + window;
  if (requireExplicitType && !tm) return null;
  const typeInfo = tm ? { type: TYPE_KEY[tm[1]], explicit: true } : inferType(typeCtx);
  if (!typeInfo) return null;
  const type = typeInfo.type;

  // 3) 触发来源与概率/周期/次数/上限/持续时间
  const src = detectSource(segs, si, before);
  const groupCdKey = cd._groupCdKey;
  const groupCd = cd[groupCdKey];
  const groupRate = 1 / groupCd; // 该潜能分组对应技能循环的每秒触发次数（主控/援护 1/CD，通用按绝招 1/CD）
  const prevSeg = si > 0 ? segs[si - 1] : '';
  const probDesc = findProbDesc(row, [prevSeg, before, window]);
  const periodicDesc = findPeriodic(row, segs, si, before, 1) ? findPeriodic(row, segs, si, before, 1) : null;
  const unitEvent = UNIT_EVENT_RE.test(before + window);
  const isTotal = /(?:总共|共|共计)$/.test(before);
  let capText = window;
  for (let j = si + 1; j < segs.length; j++) { if (segs[j].indexOf('造成') >= 0) break; capText += '，' + segs[j]; }
  const nc = clauses[ci + 1];
  if (nc && !/造成[^，。；;]{0,6}?(?:攻击力|最大生命|生命上限)/.test(nc) && /(?:触发|造成)(?:一|&Param\d+&|\d+)?次/.test(nc)) capText += '。' + nc;

  function evalAt(lv) {
    let base = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const pv = pctParam(row, it.pidx, lv);
      let mult = it.mult;
      if (it.multPidx) mult = numParam(row, it.multPidx, lv);
      if (!isFinite(pv) || !isFinite(mult)) return NaN;
      base += pv * mult;
    }
    if (!(base > 0)) return NaN;
    let hits = findHitCount(row, segs, si, before, unitEvent, lv);
    if (items.length > 1 && hits === items.length) hits = 1; // “3 次横扫分别对应 P2、P3、P4”不重复乘
    if (!isFinite(hits) || hits <= 0) return NaN;
    hits = Math.max(1, Math.round(hits));
    const prob = probAt(row, probDesc, lv);
    if (!(prob > 0)) return NaN;
    const caps = findCaps(row, lv, capText);
    // 「累计造成 N 次伤害时」：实际每次施放命中数要先除以 N，才是额外效果的触发次数。
    // 只把整技能总命中数直接代入会把 10 次命中当成 10 次追加触发（多娜 513025 会高估约 3.3 倍）。
    const accM = (prevSeg + '，' + before + '，' + window).match(/累计造成\s*(?:&Param\d+&|\d+)?\s*次|累计\s*(?:&Param\d+&|\d+)\s*次伤害/);
    let accumDiv = 1;
    if (accM) {
      const nm = accM[0].match(/(\d+)/);
      if (nm && Number(nm[1]) > 1) accumDiv = Number(nm[1]);
    }
    let rate;
    if (periodicDesc) {
      const iv = periodicDesc.pidx ? numParam(row, periodicDesc.pidx, lv) : periodicDesc.v;
      if (!isFinite(iv) || iv <= 0) return NaN;
      rate = 1 / iv;
      const dur = findDuration(row, lv, clauses, ci, segs, si, before, window);
      if (dur != null) {
        let refCd = groupCd;
        if (src) {
          if (src.key === 'main') refCd = cd.main;
          else if (src.key === 'support') refCd = cd.support;
          else if (src.key === 'ult') refCd = cd.ult;
        }
        rate *= Math.min(1, dur / refCd);
      } else if (iv < 1) {
        return NaN; // 亚秒级周期又没有持续时间：覆盖率无法确定，宁缺毋滥
      }
      rate *= prob;
      if (caps.rateCap != null) rate = Math.min(rate, caps.rateCap);
      rate *= caps.swingMult;
    } else if (isTotal) {
      // “共造成/总共造成 X%”：X 已经是整段总量，按触发一次计
      let castRate = groupRate;
      if (src) {
        if (src.key === 'normal') castRate = 1 / NORMAL_CYCLE;
        else if (src.key === 'main') castRate = 1 / cd.main;
        else if (src.key === 'support') castRate = 1 / cd.support;
        else if (src.key === 'ult') castRate = 1 / cd.ult;
      }
      rate = castRate * prob;
      if (caps.rateCap != null) rate = Math.min(rate, caps.rateCap);
      rate *= caps.swingMult;
    } else {
      let castRate = null;
      if (src) {
        if (src.key === 'normal') castRate = 1 / NORMAL_CYCLE;
        else if (src.key === 'main') castRate = 1 / cd.main;
        else if (src.key === 'support') castRate = 1 / cd.support;
        else if (src.key === 'ult') castRate = 1 / cd.ult;
      }
      if (caps.rateCap != null) {
        if (castRate != null && !src.isHit) rate = Math.min(castRate * prob, caps.rateCap);
        else if (src && src.isHit && castRate != null) {
          // 命中触发次数改用 hit-schedule 的实际 hitsPerCast（无则 1），不再固定保守 3 次；仍受文本周期上限约束。
          rate = Math.min(castRate * (realHitsPerCast(src, groupCdKey) / accumDiv) * prob, caps.rateCap * prob);
        } else {
          // 未识别施放来源时，用所在分组对应技能的实际每次命中数；仍与上限取小。
          rate = Math.min(groupRate * (realHitsPerCast(null, groupCdKey) / accumDiv) * prob, caps.rateCap * prob);
        }
      } else {
        rate = (castRate != null ? castRate : groupRate) * prob;
      }
      rate *= caps.swingMult;
    }
    const val = base * hits * rate;
    return isFinite(val) && val > 0 ? val : NaN;
  }
  return { type: type, explicitType: typeInfo.explicit, evalAt: evalAt };
}

// 找出一个潜能里的全部伤害事件：按句号/分号切分句，再按逗号切分段，在每个“造成”处取到下一个“造成”或段尾的窗口
function extractEvents(row, cd) {
  const clauses = splitClauses(row.desc);
  const events = [];
  for (let ci = 0; ci < clauses.length; ci++) {
    const clause = clauses[ci];
    const segs = clause.split(/[，,]/);
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const covered = [];
      let idx = -1;
      while ((idx = seg.indexOf('造成', idx + 1)) !== -1) {
        const next = seg.indexOf('造成', idx + 1);
        const window = next === -1 ? seg.slice(idx) : seg.slice(idx, next);
        const before = seg.slice(0, idx);
        covered.push([idx, idx + window.length]);
        const ev = buildEvent(row, clauses, ci, segs, si, before, window, cd, false);
        if (ev) events.push(ev);
      }
      // 少数描述不用“造成”，而是“产生/受到/附加/追加 …攻击力&Param&…技能伤害”，且必须带明确伤害类型
      const Q = /(?:攻击力|最大生命|基础最大生命|基础攻击力|生命上限)&Param\d+&/g;
      let qm;
      while ((qm = Q.exec(seg))) {
        const at = qm.index;
        let inside = false;
        for (let c = 0; c < covered.length; c++) { if (at >= covered[c][0] && at < covered[c][1]) { inside = true; break; } }
        if (inside) continue;
        const pre = seg.slice(0, at);
        const introRe = /(?:产生|受到|附加|追加)/g;
        let im, best = null;
        while ((im = introRe.exec(pre))) best = im;
        if (!best) continue;
        const start = best.index;
        const before = seg.slice(0, start);
        const nextC = seg.indexOf('造成', start + 1);
        const window = nextC === -1 ? seg.slice(start) : seg.slice(start, nextC);
        const ev = buildEvent(row, clauses, ci, segs, si, before, window, cd, true);
        if (ev) events.push(ev);
      }
    }
  }
  return events;
}

function getCd(dpsData, charId) {
  const dd = (dpsData.chars || {})[charId] || {};
  const cd = dd.cd || {};
  return {
    main: Number(cd.main) > 0 ? Number(cd.main) : DEFAULT_CD.main,
    support: Number(cd.support) > 0 ? Number(cd.support) : DEFAULT_CD.support,
    ult: Number(cd.ult) > 0 ? Number(cd.ult) : DEFAULT_CD.ult,
    normal: NORMAL_CYCLE
  };
}

function parsePotential(charId, pot, row, cd, hitCounter, rawInfo) {
  const potId = String(pot.potId);
  const rule = DECLARATIVE_RULES[potId] || null;
  const levels = [], maxRate = [];
  const conditionalEvents = [];
  let any = false;
  if (rule) {
    for (let lv = 1; lv <= MAX_LEVEL; lv++) {
      const out = {}, mx = {};
      (rule.events || []).forEach(function (ev) {
        const v = evalRuleEvent(ev, row, cd, lv, false);
        const m = evalRuleEvent(ev, row, cd, lv, true);
        if (isFinite(v) && v > 0) out[ev.type] = (out[ev.type] || 0) + v;
        if (isFinite(m) && m > 0) mx[ev.type] = (mx[ev.type] || 0) + m;
      });
      const ro = roundSparse(out), rm = roundSparse(mx);
      if (Object.keys(ro).length) any = true;
      Object.keys(rm).forEach(function (k) { if ((rm[k] || 0) < (ro[k] || 0)) rm[k] = ro[k] || 0; });
      levels.push(ro); maxRate.push(rm);
    }
    (rule.conditionalEvents || []).forEach(function (ce) {
      const cLevels = [], cMax = [];
      let cAny = false;
      for (let lv = 1; lv <= MAX_LEVEL; lv++) {
        const out = {}, mx = {};
        (ce.events || []).forEach(function (ev) {
          const v = evalRuleEvent(ev, row, cd, lv, false);
          const m = evalRuleEvent(ev, row, cd, lv, true);
          if (isFinite(v) && v > 0) out[ev.type] = (out[ev.type] || 0) + v;
          if (isFinite(m) && m > 0) mx[ev.type] = (mx[ev.type] || 0) + m;
        });
        const ro = roundSparse(out), rm = roundSparse(mx);
        if (Object.keys(ro).length) cAny = true;
        Object.keys(rm).forEach(function (k) { if ((rm[k] || 0) < (ro[k] || 0)) rm[k] = ro[k] || 0; });
        cLevels.push(ro); cMax.push(rm);
      }
      if (cAny) conditionalEvents.push({ condition: ce.condition || null, levels: cLevels, maxRate: cMax, confidence: ce.confidence || rule.confidence || 'medium', basis: ce.basis || rule.basis, assumption: ce.assumption || null });
    });
  } else {
    const group = row.group || '';
    const groupCdKey = CD_KEY_OF_GROUP[group] || 'ult';
    const ctxCd = { main: cd.main, support: cd.support, ult: cd.ult, normal: cd.normal, _groupCdKey: groupCdKey };
    const events = extractEvents(row, ctxCd);
    if (!events.length) return null;
    for (let lv = 1; lv <= MAX_LEVEL; lv++) {
      const out = {};
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const v = ev.evalAt(lv);
        if (!isFinite(v) || v <= 0) continue;
        out[ev.type] = (out[ev.type] || 0) + v;
      }
      const ro = roundSparse(out);
      if (Object.keys(ro).length) any = true;
      levels.push(ro); maxRate.push(Object.assign({}, ro));
    }
  }
  if (!any) return null;
  const entry = {
    name: pot.name, group: row.group || '', slot: SLOT_OF_GROUP[row.group] || 'any',
    levels: levels, maxRate: maxRate,
    teamCondition: rule ? (rule.teamCondition || null) : null,
    basis: rule ? rule.basis : '通用文本解析：从“造成…”事件提取倍率、伤害类型、施放频率、周期/持续/概率/次数；命中触发次数优先用 hit-schedule 实际 hitsPerCast。',
    confidence: rule ? (rule.confidence || 'medium') : 'text-model',
    assumption: rule ? (rule.assumption || null) : '按固定输出轴/文本周期折算，非逐帧实测；施放次数与目标数按单体首领。',
    capBasis: rule ? (rule.capBasis || '声明式规则的固定周期/持续上界。') : '通用解析文本周期上限 + hit-schedule 实际 hitsPerCast；maxRate=levels（同一上界）。',
    hitDamageIds: hitIdsOf(rawInfo)
  };
  let differs = false;
  for (let i = 0; i < MAX_LEVEL; i++) if (!sparseEqual(levels[i], maxRate[i])) differs = true;
  if (differs) entry.capLevels = maxRate;
  if (conditionalEvents.length) entry.conditionalEvents = conditionalEvents;
  return entry;
}

function candidateReason(row, parsed) {
  const desc = row.desc || '';
  if (!/造成/.test(desc)) return '无“造成”伤害描述（纯增益/机制说明）';
  if (!/(?:攻击力|最大生命|基础最大生命|基础攻击力|生命上限)&Param\d+&/.test(normalizeDesc(desc))) {
    if (/伤害倍率|造成攻击力\d|造成\w+攻击力/.test(desc)) return '倍率写死为文本数字/倍率表述，无等级参数';
    return '未找到“攻击力/最大生命+&Param&”的百分比倍率';
  }
  if (/数道|数枚|多个|多枚|若干|数个/.test(desc)) return '每份数量为“数道/多个”等不明确表述';
  const ev = parsed;
  if (!ev) {
    if (/每(?:隔)?(?:0\.\d+|&Param\d+&)秒|每0\.\d+秒/.test(desc)) return '周期<1秒且未给持续时间（或其它参数未能配对），覆盖率不确定';
    if (/每道|每枚|每颗|每发|每滴/.test(desc) && !/(?:发射|产生|生成|分裂|出现|散布|留下|追加|扔出|喷出)[^，。；;]{0,6}?(?:\d+|&Param\d+&)[道枚颗发滴]/.test(desc)) return '“每道/每枚”对应的份数不明确';
    return '含百分比倍率，但类型/频率/上限无法可靠判断（宁缺毋滥已跳过）';
  }
  return '';
}

function build() {
  const charsRaw = readJson(path.join(DATA_DIR, 'characters.json'));
  const chars = Array.isArray(charsRaw) ? charsRaw : (charsRaw.characters || Object.values(charsRaw));
  const potentialLevels = readJson(path.join(DATA_DIR, 'potential-levels.json'));
  const dpsData = readJson(path.join(DATA_DIR, 'dps-data.json'));
  const rawMap = readRawMap(chars);
  const hitCounter = makeHitCounter(dpsData, rawMap);
  ACTIVE_COUNTER = hitCounter;
  const out = { meta: { maxLevel: MAX_LEVEL, basis: 'per-second-extra-multiplier', slotOfGroup: SLOT_OF_GROUP, rules: 'declarative + generic text parser; no role-specific functions', hitSchedule: hitCounter.scheduleState() }, chars: {} };
  const stats = { totalChars: chars.length, totalPots: 0, parsedPots: 0, damagePotentials: 0, parsedDamage: 0, classifiedNonDamage: 0, unparsedDamage: 0, utilityOnly: 0, parsedByGroup: {}, parsedByType: { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 }, perChar: {}, candidates: 0, candidatesUnparsed: [], unresolved: [], byReason: {} };
  for (let ci = 0; ci < chars.length; ci++) {
    const ch = chars[ci];
    const cd = getCd(dpsData, ch.id);
    const pl = potentialLevels[ch.id] || {};
    const charOut = {};
    let parsedCount = 0;
    const pots = ch.potentials || [];
    for (let pi = 0; pi < pots.length; pi++) {
      const pot = pots[pi];
      const potId = String(pot.potId);
      ACTIVE_CHAR = ch.id; ACTIVE_POT = potId;
      const row = pl[potId];
      stats.totalPots++;
      if (!row || !row.desc) continue;
      const rawInfo = rawMap[potId] || null;
      const rule = DECLARATIVE_RULES[potId] || null;
      const cls = UNRESOLVED_CLASSIFICATION[potId] || null;
      const candidate = /造成/.test(row.desc) && /(?:攻击力|最大生命|基础最大生命|基础攻击力|生命上限)&Param\d+&/.test(normalizeDesc(row.desc));
      let isDamagePot = cls ? !!cls.damageType : (!!rule || candidate);
      const entry = parsePotential(ch.id, { name: pot.name, potId: potId }, row, cd, hitCounter, rawInfo);
      if (entry) {
        // 只要实际产出了额外伤害机制，就属于伤害型分母；即使旧分类表曾标成非伤害。
        if (!isDamagePot) { isDamagePot = true; }
        stats.damagePotentials++;
        charOut[potId] = entry;
        stats.parsedPots++;
        stats.parsedDamage++;
        parsedCount++;
        const g = row.group || '?';
        stats.parsedByGroup[g] = (stats.parsedByGroup[g] || 0) + 1;
        Object.keys(entry.levels).forEach(function (li) {
          Object.keys(entry.levels[li]).forEach(function (k) { if (stats.parsedByType[k] != null) stats.parsedByType[k]++; });
        });
      } else {
        let damageType, category, reason;
        if (cls) { damageType = !!cls.damageType; category = cls.category; reason = cls.reason; }
        else if (candidate) { damageType = true; category = 'extra-damage'; reason = candidateReason(row, null); }
        else { damageType = false; category = 'utility-or-static'; reason = '描述不含可量化的额外伤害实例（可能为纯机制、治疗、护盾、倍率/形态强化或非伤害增益）。'; }
        if (damageType) { stats.unparsedDamage++; stats.candidates++; stats.candidatesUnparsed.push({ charId: ch.id, charName: ch.name, potId: potId, name: pot.name, group: row.group || '', reason: reason, desc: normalizeDesc(row.desc) }); }
        else if (cls) stats.classifiedNonDamage++; else stats.utilityOnly++;
        stats.byReason[category] = (stats.byReason[category] || 0) + 1;
        stats.unresolved.push({ charId: ch.id, charName: ch.name, potId: potId, name: pot.name, group: row.group || '', damageType: damageType, category: category, reason: reason, desc: normalizeDesc(row.desc) });
      }
    }
    if (Object.keys(charOut).length) out.chars[ch.id] = charOut;
    stats.perChar[ch.id] = { name: ch.name, total: pots.length, parsed: parsedCount };
  }
  const cov = {
    totalPotentials: stats.totalPots,
    parsedDamagePotentials: stats.parsedDamage,
    estimatedDamagePotentials: stats.damagePotentials,
    damageCoverage: stats.damagePotentials ? round6(stats.parsedDamage / stats.damagePotentials) : 1,
    allPotentialCoverage: round6(stats.parsedPots / stats.totalPots),
    classifiedNonDamage: stats.classifiedNonDamage,
    unresolvedDamage: stats.unparsedDamage,
    otherUtilityOrEnhancement: stats.utilityOnly,
    unresolvedByCategory: stats.byReason
  };
  out.meta.coverage = cov;
  out.meta.unresolved = stats.unresolved;
  out.meta.hitUsage = hitCounter.usage();
  return { out: out, stats: stats, coverage: cov };
}

function summarize(res) {
  const s = res.stats;
  const json = JSON.stringify(res.out);
  const lines = [];
  lines.push('chars: ' + Object.keys(res.out.chars).length + ' / ' + s.totalChars);
  lines.push('potential entries parsed: ' + s.parsedPots + '（全部 ' + s.totalPots + ' 个；分母含大量非伤害机制）');
  lines.push('damage-potential denominator: ' + s.damagePotentials + '; parsed ' + s.parsedDamage + ' (' + (s.damagePotentials ? (s.parsedDamage / s.damagePotentials * 100).toFixed(2) : '100') + '%)');
  lines.push('unresolved damage: ' + s.unparsedDamage + '; explicitly classified non-damage: ' + s.classifiedNonDamage + '; other utility/enhancement: ' + s.utilityOnly);
  lines.push('unresolved by category: ' + JSON.stringify(s.byReason));
  lines.push('parsedByGroup: ' + JSON.stringify(s.parsedByGroup));
  lines.push('levels with type keys: ' + JSON.stringify(s.parsedByType));
  lines.push('perChar parsed/total: ' + Object.keys(s.perChar).map(function (k) { return k + ' ' + s.perChar[k].parsed + '/' + s.perChar[k].total; }).join('; '));
  lines.push('json bytes: ' + Buffer.byteLength(json, 'utf8'));
  return lines.join('\n');
}

function writeAudit(res) {
  const s = res.stats;
  const L = ['# potExtra 额外伤害机制解析审计', '', '> 由 `node tools/build-pot-extra.js` 生成。`assets/data/pot-extra.json` 的 levels 是每秒额外倍率；含“护盾/治疗/纯功能/形态强化”的潜能不当成缺失伤害。', ''];
  L.push('## 覆盖', '', '- 全部潜能：' + s.totalPots + '；解析出额外伤害：' + s.parsedPots + '。');
  L.push('- **额外伤害型分母**：' + s.damagePotentials + '；已解析 **' + s.parsedDamage + '**（' + (s.damagePotentials ? (s.parsedDamage / s.damagePotentials * 100).toFixed(2) : '100') + '%）。');
  L.push('- 仍未数值化的额外伤害：' + s.unparsedDamage + '；明确归为非伤害（护盾/倍率强化/形态转换等）：' + s.classifiedNonDamage + '；其余纯功能/增益：' + s.utilityOnly + '。');
  L.push('- 未解析分类：`' + JSON.stringify(s.byReason) + '`。');
  L.push('- 命中触发次数来源：`' + JSON.stringify(res.out.meta.hitSchedule) + '`，实际复用条目 ' + res.out.meta.hitUsage.length + ' 条。', '');
  L.push('## 重点补齐/复核的声明式与文本机制', '', '| 角色 | 潜能 | 依据 | 假设/置信度 | lv1 → /s | 满级 → /s |', '|---|---|---|---|---|---|');
  const want = [['tiliya', '510703'], ['chixia', '514124'], ['huochui', '511501'], ['jiaotang', '514712'], ['zijin', '512601'], ['kelnxc', '515902'], ['xingzi', '512301'], ['xingzi', '512313'], ['duona', '513023'], ['xiya', '515521'], ['xiya', '515522']];
  want.forEach(function (x) {
    const e = (res.out.chars[x[0]] || {})[x[1]];
    if (!e) { L.push('| ' + x[0] + ' | ' + x[1] + ' | **缺失** | | | |'); return; }
    L.push('| ' + (s.perChar[x[0]] ? s.perChar[x[0]].name : x[0]) + ' | ' + e.name + '（' + x[1] + '） | ' + e.basis + ' | ' + e.assumption + '（' + e.confidence + '） | ' + JSON.stringify(e.levels[0]) + ' | ' + JSON.stringify(e.levels[12]) + ' |');
  });
  L.push('', '## 声明式固定输出轴（原硬编码迁移）', '', '尘沙 516201/516202/516205/516241 与冬香 513402 已改成 `DECLARATIVE_RULES` 数据表，由同一个 `evalRuleEvent` 求值；不再存在按角色 id 的函数分支。它们仍沿用旧固定输出轴并明确标为 low/medium，未伪装成 raw 实测。', '');
  L.push('## 明确不算缺失伤害', '');
  Object.keys(UNRESOLVED_CLASSIFICATION).filter(k => !UNRESOLVED_CLASSIFICATION[k].damageType).forEach(function (k) { L.push('- ' + k + '：' + UNRESOLVED_CLASSIFICATION[k].category + ' — ' + UNRESOLVED_CLASSIFICATION[k].reason); });
  L.push('', '## 仍未数值化的额外伤害条目（逐条原因）', '');
  if (!s.unresolved.filter(x => x.damageType).length) L.push('- 无');
  s.unresolved.filter(x => x.damageType).forEach(function (u) { L.push('- **' + u.charName + ' / ' + u.name + '（' + u.potId + '，' + u.category + '）**：' + u.reason); });
  L.push('', '## 频率兜底', '', '- 通用解析不再固定“每次施放 × 3 命中 × 概率”：命中次数来自 `hit-schedule.json` 的每技能实际 `hitsPerCast`（该技能无命中数据时为 1），仍与文本周期上限取小。', '- 每条 entry 都有 `maxRate`；仅当声明式规则的概率/持续上界会让期望值与上限不同时输出 `capLevels`。运行时若 `raw > cap` 会截回并在审计标 `capped`。', '- 焦糖 514712 与赤霞 514124 因 raw 未写生命周期，使用明确标为 low 的周期上限假设；这是仍未消除的不确定性，不是实测值。');
  fs.writeFileSync(path.join(__dirname, '_pot_extra_audit.md'), L.join('\n'), 'utf8');
}

if (require.main === module) {
  const res = build();
  const isCheck = process.argv.indexOf('--check') >= 0;
  if (!isCheck) fs.writeFileSync(OUT_FILE, JSON.stringify(res.out), 'utf8');
  console.log(summarize(res));
  if (isCheck) {
    ['tiliya:510703', 'chixia:514124', 'huochui:511501', 'jiaotang:514712', 'zijin:512601', 'kelnxc:515902', 'xingzi:512301', 'xingzi:512313', 'duona:513023', 'xiya:515521', 'xiya:515522'].forEach(function (x) {
      const a = x.split(':'), e = res.out.chars[a[0]] && res.out.chars[a[0]][a[1]];
      if (!e || !e.levels.some(v => Object.keys(v).length)) throw new Error('missing resolved rule ' + x);
    });
    ['510742', '514210', '516012'].forEach(function (pid) { const u = res.stats.unresolved.find(x => x.potId === pid); if (!u || u.damageType || u.category !== 'shield') throw new Error('shield classification wrong ' + pid); });
    Object.keys(res.out.chars).forEach(function (cid) { Object.keys(res.out.chars[cid]).forEach(function (pid) { const e = res.out.chars[cid][pid]; if (!Array.isArray(e.levels) || e.levels.length !== MAX_LEVEL) throw new Error('levels length ' + cid + ':' + pid); if (e.maxRate.length !== MAX_LEVEL) throw new Error('maxRate length'); }); });
    console.log('pot-extra check passed; damage coverage ' + res.stats.parsedDamage + '/' + res.stats.damagePotentials);
  }
  if (process.argv.indexOf('--report') >= 0) {
    console.log('\n--- resolved six (lv1 / lv13) ---');
    [['tiliya', '510703'], ['chixia', '514124'], ['huochui', '511501'], ['jiaotang', '514712'], ['zijin', '512601'], ['kelnxc', '515902']].forEach(function (x) {
      const e = res.out.chars[x[0]] && res.out.chars[x[0]][x[1]];
      console.log(x.join(':'), e ? JSON.stringify(e.levels[0]) + ' / ' + JSON.stringify(e.levels[12]) + ' [' + e.confidence + ']' : 'MISSING');
    });
    console.log('\n--- still unresolved damage (' + res.stats.unparsedDamage + ') ---');
    res.stats.candidatesUnparsed.forEach(function (u) { console.log('[' + u.charId + ' ' + u.charName + '] ' + u.potId + ' ' + u.name + ' :: ' + u.reason); });
  }
}

module.exports = { build: build, parsePotential: parsePotential, extractEvents: extractEvents, normalizeDesc: normalizeDesc, splitClauses: splitClauses, getCd: getCd, DECLARATIVE_RULES: DECLARATIVE_RULES, evalRuleEvent: evalRuleEvent };
