// 金色航线 Golden Runway — 全局调参表。
// 内部一律用 SI 单位（米 / 秒 / 米每秒 / 弧度），HUD 显示时再换算成英尺、节、英尺每分钟。
// 这里只放常量，不放逻辑；各系统模块从这里取数，方便统一调手感。

export const FIXED_DT = 1 / 60; // 物理步长：60Hz 定步长，保证确定性
export const MAX_FRAME_DT = 0.05; // 单帧时间上限，防卡顿后物理跳变
export const DEFAULT_SEED = 202604; // 世界种子：地形、云、树木全由它派生

export const UNITS = {
  METERS_TO_FEET: 3.28084,
  MPS_TO_KNOTS: 1.94384,
  MPS_TO_FPM: 196.8504,
};

// 世界地理：主岛跑道、灯塔空投区、琥珀峡谷的固定坐标。
export const WORLD = {
  SIZE: 4800, // 高度场边长（米）
  GRID_SEGMENTS: 168, // 高度场网格密度
  SEA_LEVEL: 0,
  HOME_ELEVATION: 14.0, // 主岛跑道台地海拔
  RUNWAY: {
    X: 0,
    Z: -10,
    Y: 14.22,
    LENGTH: 340,
    WIDTH: 28,
    HEADING_NORTH: 0, // 36 号跑道（向北起降）
    HEADING_SOUTH: Math.PI, // 18 号跑道（向南）
  },
  BEACON_DROP: {
    X: 520,
    Z: -1250,
    Y: 26.0,
    RADIUS: 58, // 空投靶区半径（评分半径另见 navigation.js）
  },
  CANYON: {
    CENTER_X: -940,
    START_Z: 340,
    END_Z: -1060,
    HALF_WIDTH: 76, // 峡谷水道半宽
  },
  BOUNDS_RADIUS: 2250, // 航区边界：飞出即任务终止
  CEILING_M: 920, // 软升限
};

// 飞行包线：推力、失速、超速、燃油与着陆判据。
export const FLIGHT = {
  GRAVITY: 9.81,
  MASS: 1050, // 千克
  MAX_THRUST: 5400, // 全油门推力（牛）
  CRUISE_SPEED: 46, // 巡航约 90 节
  STALL_SPEED_LEVEL: 25.5, // 平飞失速约 50 节（坡度越大失速越快）
  TAKEOFF_SPEED: 29.0, // 离地速度约 56 节
  OVERSPEED_WARN: 68.0, // 超速警告约 132 节
  OVERSPEED_DAMAGE: 76.0, // 超速开始伤机体约 148 节
  MAX_SPEED: 84.0, // 速度硬上限约 163 节
  DRAG_BASE: 0.020, // 寄生阻力系数
  DRAG_INDUCED: 0.055, // 诱导阻力系数
  GROUND_FRICTION: 0.32,
  BRAKE_DECEL: 11.5,
  PITCH_RATE: 1.25, // 满杆俯仰角速度 rad/s
  ROLL_RATE: 1.85, // 满杆滚转角速度 rad/s
  YAW_COUPLE: 0.68, // 协调转弯耦合系数
  MAX_PITCH: 0.72, // 约 41°
  MIN_PITCH: -0.68,
  MAX_BANK: 1.22, // 约 70°
  AUTO_LEVEL_ROLL: 0.18, // 松杆后自动回平速率
  FUEL_CAPACITY: 100, // 燃油以百分比计
  FUEL_IDLE_BURN: 0.14, // 怠速油耗 %/s
  FUEL_MAX_BURN: 0.72, // 全油门附加油耗 %/s
  LANDING_MAX_SINK: 5.8, // 接地下降率超过此值即坠毁 m/s
  LANDING_SAFE_SINK: 2.6, // 不伤机体的接地下降率 m/s
  LANDING_MAX_BANK: 0.34, // 接地坡度上限约 19.5°
  LANDING_MAX_SPEED: 44.0, // 接地速度上限约 85 节
  LANDING_STOP_SPEED: 2.8, // 跑道上低于此速视为停稳
  DAMAGE_CRASH: 100,
};

// 黄昏配色：天空、海面、飞机涂装与航环状态色。
export const PALETTE = {
  SKY_ZENITH: '#182b49',
  SKY_MID: '#6c4b6e',
  SKY_LOW: '#e58645',
  SKY_HORIZON: '#ffd17d',
  FOG: 0xe69c62,
  SUN_LIGHT: 0xffb769,
  HEMI_SKY: 0xffd5a3,
  HEMI_GROUND: 0x264857,
  SEA_DEEP: 0x1b4d63,
  AIRCRAFT_CREAM: 0xf7efe0,
  AIRCRAFT_ORANGE: 0xdf4f23,
  AIRCRAFT_DARK: 0x2a2f38,
  AIRCRAFT_GLASS: 0x23384a,
  AIRCRAFT_BRASS: 0xdfa745,
  RING_ACTIVE: 0xffc752,
  RING_NEXT: 0x72c5d6,
  RING_DONE: 0x61c98d,
};

// HUD 仪表配色。
export const HUD_COLORS = {
  PANEL_BG: 'rgba(13, 18, 26, 0.76)',
  PANEL_BORDER: 'rgba(248, 194, 108, 0.48)',
  AMBER: '#ffc966',
  IVORY: '#f7edd8',
  CYAN: '#7ce2ef',
  GREEN: '#6ee09e',
  WARN: '#ff9642',
  DANGER: '#ff5247',
  HORIZON_SKY: '#3b6f9c',
  HORIZON_GROUND: '#6b472b',
};

export const STORAGE_KEY = 'golden_runway_best_v1'; // localStorage 里存各任务最佳成绩
