// 航迹记录器：飞行中按固定间隔撒面包屑，结算屏据此画航迹图。
// 另带一份确定性的示范航迹，供截图摆拍的结算画面使用。

// 示范航迹坐标（x, z）：一条完整的群岛邮环航线，起飞、绕岛、返场。
const SHOWCASE_TRACK_COORDS = [
  [0, 122], [0, 114], [0, 90], [0, 51], [2, -1], [5, -54], [5, -112], [4, -178],
  [3, -247], [2, -317], [0, -392], [1, -465], [28, -528], [76, -582], [135, -630],
  [200, -674], [270, -711], [344, -735], [420, -734], [498, -721], [576, -699],
  [652, -671], [727, -638], [793, -593], [833, -531], [855, -459], [868, -383],
  [874, -305], [875, -226], [870, -148], [848, -78], [799, -31], [736, -15],
  [675, -32], [618, -68], [566, -113], [517, -165], [472, -222], [439, -284],
  [395, -334], [334, -354], [271, -339], [223, -293], [197, -229], [181, -156],
  [173, -80], [169, -2], [169, 76], [173, 155], [184, 233], [185, 307], [168, 378],
  [140, 447], [105, 514], [64, 578], [17, 635], [-44, 664], [-108, 659], [-160, 622],
  [-185, 562], [-176, 496], [-135, 440], [-76, 399], [-7, 375], [66, 384], [126, 426],
  [160, 490], [160, 560], [127, 618], [70, 651], [7, 650], [-44, 617], [-72, 563],
  [-72, 499], [-52, 437], [-14, 382], [28, 329], [41, 266], [27, 205], [13, 146],
  [5, 86], [1, 26], [-3, -11], [-3, -16],
];

export class FlightRecorder {
  constructor(sampleInterval = 0.75) {
    this.sampleInterval = sampleInterval;
    this.accumulator = 0;
    this.samples = [];
  }

  reset() {
    this.accumulator = 0;
    this.samples = [];
  }

  // 到间隔就记一个点（坐标取整，航迹图够用）。
  record(position, dt, force = false) {
    this.accumulator += dt;
    if (force || !this.samples.length || this.accumulator >= this.sampleInterval) {
      this.accumulator = 0;
      this.samples.push({ x: Math.round(position.x), z: Math.round(position.z) });
    }
  }

  getRoute() {
    return this.samples;
  }
}

// 摆拍用的一次完美出击：S 级着陆、8428 分，结算屏照此渲染。
export function getShowcaseSortie() {
  const route = SHOWCASE_TRACK_COORDS.map(([x, z]) => ({ x, z }));
  return {
    stats: {
      elapsed: 138.4,
      fuel: 61,
      damage: 0,
      landingGrade: 'S',
      landingSinkRate: 1.08,
      touchdownZone: { depth: 118.4, offset: 1.85, valid: true, points: 482 },
    },
    report: {
      success: true,
      missionId: 'rings',
      missionName: '群岛邮环',
      title: '群岛邮环 · 圆满送达',
      eyebrow: 'SORTIE COMPLETE · ARCHIPELAGO MAIL RUN',
      reason: '跑道 36 平稳着陆（降落评级 S · 下滑 1.1 m/s），全部 8 环与邮包已签收。',
      rank: 'S',
      totalScore: 8428,
      isNewBest: true,
      bestScore: 8428,
      route,
      rows: [
        { label: '任务基础分 BASE', detail: '138 s / PAR 162 s', pts: '+1250' },
        { label: '提前完赛 TIME BONUS', detail: '提前 24 s', pts: '+528' },
        { label: '航环精准度 RING ACC', detail: '88% (8/8)', pts: '+2992' },
        { label: '跑道降落 LANDING', detail: '评级 S · 下滑 1.1 m/s', pts: '+2200' },
        { label: '接地点 TDZ ZONE', detail: '接地区内 · 偏中线 1.9 m', pts: '+482' },
        { label: '燃油余量 FUEL', detail: '剩余 61%', pts: '+976' },
      ],
    },
  };
}
