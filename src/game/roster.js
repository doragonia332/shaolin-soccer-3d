export const ALL_HEROES = [
  {
    id: 'sing', num: '10', name: '五師弟・阿星', short: '阿星',
    superName: '大力金剛腿', superDesc: '烈焰火球貫穿全場轟飛敵人',
    superQuote: '「做人如果沒夢想，跟鹹魚有什麼分別！」',
    superColor: '#f59e0b', superInk: '#ef4444',
    jersey: '#f59e0b', trim: '#dc2626', shorts: '#dc2626', skin: '#f1c29b', hair: '#18181b', hairStyle: 'spiky',
    maxHp: 120, speed: 14.3, power: 1.18, statSpd: 85, statPow: 92, statHp: 78,
  },
  {
    id: 'ironhead', num: '1', name: '大師兄・鐵頭功', short: '鐵頭功',
    superName: '隕石鐵頭墜', superDesc: '金光隕石砸地大範圍震飛',
    superQuote: '「我鐵頭功一出手，地球都要震三震！」',
    superColor: '#facc15', superInk: '#f97316',
    jersey: '#d97706', trim: '#fef08a', shorts: '#991b1b', skin: '#e5b288', hair: '#fde047', hairStyle: 'ironhead',
    maxHp: 158, speed: 12.4, power: 1.32, statSpd: 68, statPow: 98, statHp: 100,
  },
  {
    id: 'wheel', num: '7', name: '破壞王・阿銀', short: '風火輪',
    superName: '無敵風火輪', superDesc: '高速紫金氣旋無差別撞飛',
    superQuote: '「中國古拳法・無敵風火輪！！」',
    superColor: '#a855f7', superInk: '#facc15',
    jersey: '#eab308', trim: '#7c3aed', shorts: '#6d28d9', skin: '#e8b48a', hair: '#27272a', hairStyle: 'headband',
    maxHp: 144, speed: 13.1, power: 1.25, statSpd: 76, statPow: 90, statHp: 92,
  },
  {
    id: 'thunder', num: '8', name: '賭聖・電角神拳', short: '電角拳',
    superName: '電角神拳', superDesc: '瞬移連打＋十萬伏特麻痺搶球',
    superQuote: '「十萬伏特！電角神拳！！」',
    superColor: '#06b6d4', superInk: '#e0f2fe',
    jersey: '#0284c7', trim: '#38bdf8', shorts: '#1e293b', skin: '#f3c6a0', hair: '#38bdf8', hairStyle: 'electric',
    maxHp: 112, speed: 15.8, power: 1.12, statSpd: 98, statPow: 82, statHp: 72,
  },
  {
    id: 'ghost', num: '4', name: '四師兄・鬼影手', short: '鬼影手',
    superName: '鬼影擒拿手', superDesc: '瞬移鎖定奪球＋過肩重摔',
    superQuote: '「球在我手上，你碰都碰不到！」',
    superColor: '#10b981', superInk: '#a7f3d0',
    jersey: '#047857', trim: '#34d399', shorts: '#0f172a', skin: '#eab994', hair: '#18181b', hairStyle: 'shades',
    maxHp: 118, speed: 15.0, power: 1.15, statSpd: 92, statPow: 84, statHp: 76,
  },
  {
    id: 'mui', num: '9', name: '太極・阿梅', short: '太極梅',
    superName: '太極旋風球', superDesc: '八卦龍捲捲飛敵人直貫球門',
    superQuote: '「以柔克剛，太極生兩儀！」',
    superColor: '#e2e8f0', superInk: '#38bdf8',
    jersey: '#f8fafc', trim: '#0f172a', shorts: '#1e293b', skin: '#f6d0b1', hair: '#18181b', hairStyle: 'buns',
    maxHp: 124, speed: 14.0, power: 1.2, statSpd: 84, statPow: 88, statHp: 82,
  },
];

export const HOME_SLOTS = [
  { x: -7, z: 0 },
  { x: -16, z: -7.5 },
  { x: -16, z: 7.5 },
];

export const STAGES = {
  1: {
    id: 1, badge: '關卡 1：汽車維修隊', enemyTeam: '維修隊', aiAggro: 0.58, aiSpeedMul: 0.85,
    roster: [
      { id: 'e1', num: '11', name: '汽車維修員', short: '扳手哥', jersey: '#3f6212', trim: '#a3e635', shorts: '#1e293b', skin: '#e6b892', hair: '#1c1917', hairStyle: 'cap', maxHp: 90, speed: 11.8, power: 0.92, homePos: { x: 8, z: 0 } },
      { id: 'e2', num: '6', name: '暴躁技師', short: '板手弟', jersey: '#4d7c0f', trim: '#bef264', shorts: '#1e293b', skin: '#dfad86', hair: '#292524', hairStyle: 'spiky', maxHp: 96, speed: 11.2, power: 0.96, homePos: { x: 18, z: -6.5 } },
      { id: 'e3', num: '1', name: '黑手門將', short: '黑手門', jersey: '#14532d', trim: '#4ade80', shorts: '#0f172a', skin: '#d8a57d', hair: '#18181b', hairStyle: 'ironhead', maxHp: 108, speed: 11.0, power: 0.96, homePos: { x: 27, z: 0 }, isGK: true },
    ],
  },
  2: {
    id: 2, badge: '關卡 2：豆腐金剛隊', enemyTeam: '金剛隊', aiAggro: 0.72, aiSpeedMul: 0.9,
    roster: [
      { id: 'k1', num: '8', name: '金剛前鋒', short: '金剛兄', jersey: '#b45309', trim: '#fde047', shorts: '#292524', skin: '#d9a47e', hair: '#18181b', hairStyle: 'ironhead', maxHp: 118, speed: 12.2, power: 1.08, homePos: { x: 8, z: -2 } },
      { id: 'k2', num: '5', name: '猛男後衛', short: '猛男衛', jersey: '#92400e', trim: '#fbbf24', shorts: '#292524', skin: '#cf9872', hair: '#27272a', hairStyle: 'headband', maxHp: 124, speed: 11.8, power: 1.12, homePos: { x: 17, z: 6 } },
      { id: 'k3', num: '1', name: '豆腐門神', short: '豆腐門', jersey: '#78350f', trim: '#fef08a', shorts: '#1c1917', skin: '#d49d78', hair: '#18181b', hairStyle: 'ironhead', maxHp: 132, speed: 11.5, power: 1.08, homePos: { x: 27, z: 0 }, isGK: true },
    ],
  },
  3: {
    id: 3, badge: '關卡 3：山西豆腐隊', enemyTeam: '山西隊', aiAggro: 0.78, aiSpeedMul: 0.93,
    roster: [
      { id: 's1', num: '7', name: '山西快馬', short: '山西馬', jersey: '#1d4ed8', trim: '#93c5fd', shorts: '#0f172a', skin: '#e8ba96', hair: '#18181b', hairStyle: 'spiky', maxHp: 108, speed: 13.6, power: 1.06, homePos: { x: 9, z: 3 } },
      { id: 's2', num: '4', name: '鐵桶後衛', short: '鐵桶衛', jersey: '#1e40af', trim: '#60a5fa', shorts: '#0f172a', skin: '#dfa983', hair: '#18181b', hairStyle: 'shades', maxHp: 136, speed: 12.0, power: 1.14, homePos: { x: 19, z: -5 } },
      { id: 's3', num: '1', name: '銅牆門將', short: '銅牆門', jersey: '#172554', trim: '#38bdf8', shorts: '#09090b', skin: '#d8a47c', hair: '#18181b', hairStyle: 'cap', maxHp: 140, speed: 12.0, power: 1.1, homePos: { x: 27.5, z: 0 }, isGK: true },
    ],
  },
  4: {
    id: 4, badge: '關卡 4：玉面雙飛龍', enemyTeam: '飛龍隊', aiAggro: 0.85, aiSpeedMul: 0.98,
    roster: [
      { id: 'f1', num: '9', name: '玉面飛龍・姐', short: '飛龍姐', jersey: '#be185d', trim: '#f9a8d4', shorts: '#1e1b4b', skin: '#f5ccb0', hair: '#18181b', hairStyle: 'buns', maxHp: 115, speed: 14.6, power: 1.14, homePos: { x: 8, z: -3.5 } },
      { id: 'f2', num: '10', name: '玉面飛龍・妹', short: '飛龍妹', jersey: '#9d174d', trim: '#fbcfe8', shorts: '#1e1b4b', skin: '#f5ccb0', hair: '#18181b', hairStyle: 'buns', maxHp: 115, speed: 14.4, power: 1.14, homePos: { x: 17, z: 6 } },
      { id: 'f3', num: '1', name: '飛龍鐵衛', short: '飛龍門', jersey: '#500724', trim: '#f472b6', shorts: '#09090b', skin: '#dfb190', hair: '#f43f5e', hairStyle: 'headband', maxHp: 130, speed: 12.4, power: 1.15, homePos: { x: 27, z: 0 }, isGK: true },
    ],
  },
  5: {
    id: 5, badge: '關卡 5：全國聯軍全明星', enemyTeam: '全明星', aiAggro: 0.92, aiSpeedMul: 1.0,
    roster: [
      { id: 'a1', num: '10', name: '閃電王牌', short: '王牌10', jersey: '#6d28d9', trim: '#fde047', shorts: '#09090b', skin: '#e8b692', hair: '#facc15', hairStyle: 'electric', maxHp: 124, speed: 14.8, power: 1.2, homePos: { x: 8, z: 0 } },
      { id: 'a2', num: '6', name: '鐵腿煞星', short: '鐵腿6', jersey: '#5b21b6', trim: '#c4b5fd', shorts: '#09090b', skin: '#d49d7e', hair: '#18181b', hairStyle: 'shades', maxHp: 136, speed: 13.2, power: 1.22, homePos: { x: 18, z: -6 } },
      { id: 'a3', num: '1', name: '聯軍門神', short: '聯軍門', jersey: '#3b0764', trim: '#e879f9', shorts: '#09090b', skin: '#cf9878', hair: '#a855f7', hairStyle: 'headband', maxHp: 142, speed: 12.8, power: 1.2, homePos: { x: 27.5, z: 0 }, isGK: true },
    ],
  },
  6: {
    id: 6, badge: '最終決賽：魔鬼隊', enemyTeam: '魔鬼隊', aiAggro: 1.0, aiSpeedMul: 1.04,
    roster: [
      { id: 'd1', num: '21', name: '魔鬼前鋒 21', short: '魔鬼21', jersey: '#991b1b', trim: '#fca5a5', shorts: '#09090b', skin: '#d6a288', hair: '#dc2626', hairStyle: 'spiky', maxHp: 132, speed: 14.3, power: 1.26, homePos: { x: 8, z: 0 } },
      { id: 'd2', num: '9', name: '魔鬼鐵衛 9號', short: '魔鬼9號', jersey: '#7f1d1d', trim: '#ef4444', shorts: '#09090b', skin: '#c9937a', hair: '#18181b', hairStyle: 'shades', maxHp: 146, speed: 13.0, power: 1.32, homePos: { x: 18, z: 6 } },
      { id: 'd3', num: '1', name: '魔鬼門神 1號', short: '魔鬼門', jersey: '#450a0a', trim: '#fb7185', shorts: '#09090b', skin: '#d49d84', hair: '#f43f5e', hairStyle: 'electric', maxHp: 152, speed: 13.2, power: 1.28, homePos: { x: 27.5, z: 0 }, isGK: true },
    ],
  },
};
