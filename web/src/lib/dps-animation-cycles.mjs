// JP char_<id>01_combos, base clips only. Each duration is animationLength / playSpeed in ms.
function chain(...clips) {
  return { ms: Math.round(clips.reduce((sum, ms) => sum + ms, 0)), casts: 1 }
}

function magazine(casts, reload, ...shots) {
  const average = shots.reduce((sum, ms) => sum + ms, 0) / shots.length
  return { ms: Math.round(casts * average + reload), casts }
}

export const animationCycles = {
  'hualing': magazine(2, 0, 833.333, 833.333), // 157 花铃 Atk1, Atk2
  'hupo': magazine(12, 666.667, 312.5), // 103 琥珀 Attack
  'yuanwei': chain(1266.667, 866.667, 1866.667), // 111 鸢尾 Attack_1, Attack_2, Attack_3
  'chensha': chain(1083.333, 1474.359, 2283.334, 2666.667), // 112 尘沙 Attack_New_1, Attack_New_2, Attack_New_3, Attack_New_4
  'tiliya': chain(974.359, 461.538, 1230.769, 923.077), // 107 缇莉娅 Attack_1, Attack_2, Attack_3, Attack_4
  'maoyan': magazine(30, 1000.0, 666.667), // 114 猫眼 Attack
  'kaximila': magazine(1, 444.444, 500.0), // 108 卡西米拉 Attack_1
  'chixia': chain(743.59, 1102.564, 1606.061, 1303.03, 1545.455), // 141 赤霞 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'shimiao': chain(1717.949, 2200.0, 2966.667), // 113 师渺 Attack_1, Attack_2, Attack_3
  'jinglin': chain(750.0, 666.667, 1316.667), // 117 璟麟 Attack_1, Attack_2, Attack_3
  'feilengcui': chain(1400.0, 1666.667, 1300.0, 1666.667), // 110 翡冷翠 Atk1, Atk2, Atk3, Atk4
  'lingchuan': magazine(24, 1333.333, 592.593), // 116 岭川 Attack_Shoot
  'yiye': chain(1033.333, 1033.333, 2066.667), // 145 乙叶 Atk_1, Atk_2, Atk_3
  'huayuan': chain(1366.667, 1600.0, 1933.333), // 119 花原 Atk1, Atk2, Atk3
  'duona': chain(740.741), // 130 多娜 Attack_2_Loop
  'canglan': chain(1333.333, 1076.923, 1155.556, 2638.889, 2083.333), // 125 苍兰 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'telisha': chain(888.889, 952.381, 1866.667, 1866.667), // 127 特丽莎 Attack_1, Attack_2, Attack_3, Attack_4
  'mimiebo': chain(1333.333, 976.191, 1541.667, 1566.667, 3185.185), // 132 密涅瓦 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'wuyu': chain(1000.0, 1282.051, 1733.333, 2633.333), // 135 雾语 Atk1, Atk2, Atk3, Atk4
  'kesaite': chain(846.154, 1333.333, 1666.667, 1566.667), // 142 珂赛特 Atk_1, Atk_2, Atk_3, Atk_4
  'fengying': chain(1733.333, 1500.0, 2200.0, 2000.0, 2066.667, 2516.667, 1533.333, 1300.0, 1466.667, 2033.334), // 143 风影 Atk_Jian_1, Atk_Jian_2, Atk_Jian_3, Atk_Jian_4, Atk_Jian_5, Atk_Jian_6, Atk_Qiang_1, Atk_Qiang_2, Atk_Qiang_3, Atk_Qiang_4
  'gerui': chain(987.654, 1308.642, 1259.259, 1604.938, 2345.679), // 149 格芮 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'huochui': chain(1500.0, 1500.0, 1933.334), // 115 火垂 Attack_1, Attack_2, Attack_3
  'kanasi': chain(518.519, 518.519, 518.519, 592.593, 1300.0), // 120 卡娜丝 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'lalu': chain(1757.576, 2222.223, 1666.667, 1777.778, 2833.333), // 150 菈露 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'lalusy': chain(1066.667, 1266.667, 1333.333, 1666.667, 1666.667), // 158 菈露(圣夜) Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'xiaohe': magazine(6, 1200.0, 666.667, 666.667), // 156 小禾 Atk_Shot1, Atk_Shot2
  'dongxiang': chain(1233.333, 1600.0, 1666.667, 2033.334, 2583.333), // 134 冬香 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'xiahua': chain(1033.333, 1333.333, 1400.0), // 133 夏花 Attack_1, Attack_2, Attack_3
  'sipakela': chain(700.0, 700.0, 700.0), // 140 斯帕克拉 Attack_1, Attack_2, Attack_3
  'wlsh': chain(1233.333, 1366.667, 1433.333, 1633.334, 1200.0, 1222.222, 1507.247, 1527.778), // 160 薇洛(盛夏) Pao_Attack_1, Pao_Attack_2, Pao_Attack_3, Pao_Attack_4, Yin_Attack_1, Yin_Attack_2, Yin_Attack_3, Yin_Attack_4
  'jiaotang': chain(923.077, 1633.333, 2633.333), // 147 焦糖 Atk_1, Atk_2, Atk_3
  'qiandushi': chain(1716.667, 1566.667, 2250.0, 1550.0, 2300.0, 2550.0), // 144 千都世 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5, Attack_6
  'xiya': chain(2533.333, 2266.667, 3833.334, 2866.667), // 155 希娅 Attack_1, Attack_2, Attack_3, Attack_4
  'zijin': chain(1333.333, 1533.333, 1500.0), // 126 紫槿 Attack_1, Attack_2, Attack_3
  'xingzi': chain(769.231, 1000.0, 1200.0, 1700.0), // 123 杏子 Attack_1, Attack_2, Attack_3, Attack_4
  'keluonisi': chain(1366.667, 1366.667, 1666.667, 2400.0), // 118 科洛妮丝 Atk_1, Atk_2, Atk_3, Atk_4
  'kelnxc': magazine(15, 933.333, 1033.333), // 159 科洛妮丝(新春) Attack_1
  'ailinuo': chain(1366.667, 1800.0, 2433.333, 2166.667, 1466.667), // 137 埃莉诺 Atk1, Atk2, Atk3, Atk4, Atk5
  'allie': chain(2466.667, 1316.667, 2550.0, 2650.0, 2450.0), // 139 艾蕾 Attack_1, Attack_2, Attack_3, Attack_4, Attack_5
  'firstlight-noya': chain(2194.444, 3133.333, 2025.641, 2250.0), // 162 尘沙（源初） Atk_1, Atk_2, Atk_3, Atk_4
  'leafia': chain(909.091, 1250.0, 1433.333), // 161 优叶 Attack_1, Attack_2, Attack_3
  'kaede': chain(2416.667, 2133.333, 2666.667), // 121 枫 Normal_Attack_1, Normal_Attack_2, Normal_Attack_3
  'snowish-nazuna': chain(1100.0, 1333.333, 1733.334, 1466.667), // 166 小禾（圣夜） Atk_1, Atk_2, Atk_3, Atk_4
}
