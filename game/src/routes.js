import { getCanyonCenterX } from './terrain-height.js';
export const TRAINING = {
  takeoff: { mission:'rings', name:'起飞与首环', summary:'完成一次起飞并穿过首环。注意侧风，把机头对准青色引导点。' },
  landing: { mission:'rings', name:'精准着陆', summary:'从 36 号跑道最后进近开始。保持两白两红，接地前轻拉平，收油并刹停，挑战 S 级。' },
  delivery: { mission:'airdrop', name:'灯塔投放', summary:'从投放区上游开始。按 V 观察，落点变绿时按空格。命中一箱即可，等已投补给全部落地。' },
};
export const MISSION_CATALOG = {
  rings: {
    id: 'rings',
    code: 'MISSION 01 · ARCHIPELAGO MAIL RUN',
    name: '群岛邮环',
    summary: '依次穿过 8 个金色空中信标环，掠过翡翠群岛与日落海面，最后对准 36 号跑道平稳着陆。',
    checklist: [
      '起飞后按顺序穿过 8 个发光金色航环（越靠近环心精准度得分越高）',
      '合理管理油门与坡度转弯，避免低速大坡度失速或耗尽燃油',
      '穿完最后一环后对准主岛跑道平稳接地，按空格刹车停稳即完成任务',
    ],
    parTime: 162,
    startMode: 'runway',
  },
  airdrop: {
    id: 'airdrop',
    code: 'MISSION 02 · LIGHTHOUSE AIR-DROP',
    name: '灯塔空投',
    summary: '驾机北上飞抵灯塔岛上空，在合适高度按空格投下带降落伞的补给箱，随后返航降落主岛跑道。',
    checklist: [
      '沿航向指引飞往北方灯塔岛的橙白十字空投区',
      '离地 25–155 m 内，预测圈变绿时按空格。三箱独立计分，18 m 内另有靶心奖。',
      '至少命中一箱后可以返航。按 V 观察投放，再按 V 返回。',
    ],
    parTime: 190,
    startMode: 'runway',
  },
  canyon: {
    id: 'canyon',
    code: 'MISSION 03 · AMBER CANYON SKIM',
    name: '琥珀峡谷',
    summary: '低空切入西方琥珀峡谷，连续穿过 7 个贴水低空环；飞得越低倍率越高，切忌擦碰岩壁，出谷后返航降落。',
    checklist: [
      '沿西侧峡谷入口切入，依次穿过 7 个低空金色信标环',
      '穿环时保持低高度可获得最高 ×2.8 低空倍率加分，擦碰岩壁将累积机体损伤',
      '驶出峡谷后右转返航主岛跑道，安全着陆停稳完成结算',
    ],
    parTime: 158,
    startMode: 'canyon_entry',
  },
};

export function buildRingRoute(missionId) {
  if (missionId === 'rings') {
    // 顺时针绕岛，末段转弯留出半径，第 8 环落在 3° 下滑线上。
    return [
      { x: 0, y: 78, z: -430, radius: 24, heading: 0.25 },
      { x: 320, y: 125, z: -825, radius: 29, heading: 1.03 },
      { x: 890, y: 165, z: -735, radius: 31, heading: 2.26 },
      { x: 1070, y: 195, z: -155, radius: 32, heading: 3.17 },
      { x: 860, y: 166, z: 425, radius: 31, heading: 3.59 },
      { x: 520, y: 116, z: 985, radius: 32, heading: 4.30 },
      { x: 65, y: 65, z: 870, radius: 31, heading: 5.55 },
      { x: 0, y: 30.7, z: 390, radius: 27, heading: 0.0 },
    ];
  }
  if (missionId === 'canyon') {
    // 7 个低空环沿峡谷中线北上，朝向由中线走向决定。
    const zStops = [250, 75, -100, -280, -470, -660, -860];
    const heights = [42, 34, 32, 30, 34, 36, 46];
    return zStops.map((z, idx) => {
      const cx = getCanyonCenterX(z);
      const dx = getCanyonCenterX(z - 80) - cx;
      return { x: cx, y: heights[idx], z, radius: 21, heading: Math.atan2(dx, 80) };
    });
  }
  return [];
}
