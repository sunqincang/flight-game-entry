// 飞行模型：60Hz 定步长的确定性动力学。
// 一步分三段：油门与燃油 -> 地面滑跑或空中飞行 -> 触地/碰撞判定。
// 关键手感规则：坡度越大失速速度越高（载荷因子），低速大坡度会掉高度；
// 超速先警告、再伤机体；接地按下降率、坡度、对准误差与速度综合判级。

import { FLIGHT, WORLD } from './config.js';
import { windAt, touchdownZone, softStick } from './navigation.js';
import { clamp } from './random.js';
import { sampleTerrainHeight, isOnRunway, isInCanyonCorridor, getCanyonCenterX, cliffClearance } from './terrain-height.js';

const GEAR_CLEARANCE = 1.55; // 起落架高度：机体原点距地面的距离
const FUEL_BURN_SCALE = { rings: 0.72, airdrop: 0.52, canyon: 0.63 }; // 各任务油耗倍率

export function wrapAngle(a) {
  let out = a % (Math.PI * 2);
  if (out < 0) out += Math.PI * 2;
  return out;
}

export function angleDiff(target, current) {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class FlightModel {
  constructor(seed) {
    this.seed = seed;
    this.missionId = 'rings';
    this.state = this._freshState();
  }

  _freshState() {
    return {
      position: new THREE.Vector3(WORLD.RUNWAY.X, WORLD.RUNWAY.Y + GEAR_CLEARANCE, WORLD.RUNWAY.Z + 125),
      velocity: new THREE.Vector3(0, 0, 0),
      heading: 0, // 弧度，0 = 北（-Z），PI/2 = 东（+X）
      pitch: 0, // 正 = 抬头
      bank: 0, // 正 = 右翼下沉
      speed: 0, // 空速 m/s
      verticalSpeed: 0, // 爬升率 m/s
      throttle: 0.2, // 0..1
      fuel: FLIGHT.FUEL_CAPACITY,
      damage: 0, // 0..100
      altitudeAGL: 0,
      onGround: true,
      onRunway: true,
      isStalling: false,
      stallSpeed: FLIGHT.STALL_SPEED_LEVEL,
      landing: null,
      stallBuffet: 0,
      time: 0,
      wind: { x: 0, z: 0 },
      touchdownZone: null,
      isOverspeed: false,
      engineOut: false,
      crashed: false,
      crashReason: '',
      landedCleanly: false,
      landingGrade: null,
      landingSinkRate: 0,
      landingOffset: 0,
      touchdownCount: 0,
      scrapeCooldown: 0,
      events: [],
    };
  }

  resetToRunway(heading = 0) {
    this.state = this._freshState();
    this.state.heading = heading;
    this.state.position.set(WORLD.RUNWAY.X, WORLD.RUNWAY.Y + GEAR_CLEARANCE, WORLD.RUNWAY.Z + 132);
    this.state.throttle = 0.25;
  }

  resetAirborne({ x, y, z, heading, pitch = 0, bank = 0, speed = 46, throttle = 0.72, fuel = 100, damage = 0 }) {
    this.state = this._freshState();
    const s = this.state;
    s.position.set(x, y, z);
    s.heading = wrapAngle(heading);
    s.pitch = pitch;
    s.bank = bank;
    s.speed = speed;
    s.throttle = throttle;
    s.fuel = fuel;
    s.damage = damage;
    s.onGround = false;
    s.onRunway = false;
    s.altitudeAGL = Math.max(0, y - this._surfaceHeightAt(x,z));
    this._syncVelocityVector();
  }

  // 由姿态与空速重建地速矢量（含风）。
  _syncVelocityVector() {
    const s = this.state;
    const cp = Math.cos(s.pitch);
    s.wind = windAt(this.missionId, this.seed, s.time, s.position.z);
    s.velocity.set(
      Math.sin(s.heading) * cp * s.speed + s.wind.x,
      Math.sin(s.pitch) * s.speed,
      -Math.cos(s.heading) * cp * s.speed + s.wind.z
    );
    s.verticalSpeed = s.velocity.y;
  }

  setQuickThrottle(value) {
    if (this.state.crashed) return;
    this.state.throttle = clamp(value, 0, 1);
  }

  step(input, dt) {
    const s = this.state;
    s.events.length = 0;
    s.time += dt;
    s.wind = windAt(this.missionId, this.seed, s.time, s.position.z);
    const cmd = { ...input, pitch: softStick(input.pitch), roll: softStick(input.roll) };

    if (s.crashed) {
      s.speed = Math.max(0, s.speed - dt * 18);
      s.verticalSpeed = 0;
      return s;
    }

    if (s.scrapeCooldown > 0) s.scrapeCooldown = Math.max(0, s.scrapeCooldown - dt);

    const effectiveThrottle = this._stepThrottleAndFuel(cmd, dt);
    if (s.onGround) this._stepGroundRoll(cmd, effectiveThrottle, dt);
    else this._stepAirborne(cmd, effectiveThrottle, dt);
    return s;
  }

  // 油门增减、燃油消耗与熄火；返回受损伤折减后的有效油门。
  _stepThrottleAndFuel(cmd, dt) {
    const s = this.state;
    if (cmd.throttleDelta !== 0) {
      s.throttle = clamp(s.throttle + cmd.throttleDelta * dt * 0.58, 0, 1);
    }
    if (s.fuel > 0) {
      const burnScale = FUEL_BURN_SCALE[this.missionId] || 0.72;
      const burn = FLIGHT.FUEL_IDLE_BURN + Math.pow(s.throttle, 1.55) * FLIGHT.FUEL_MAX_BURN * burnScale;
      s.fuel = Math.max(0, s.fuel - burn * dt);
      if (s.fuel <= 0 && !s.engineOut) {
        s.engineOut = true;
        s.events.push({ type: 'flameout' });
      }
    } else {
      s.engineOut = true;
    }
    // 损伤会折减操纵效能与可用推力。
    const healthFactor = clamp(1 - s.damage * 0.0052, 0.45, 1.0);
    return s.engineOut ? 0 : s.throttle * (0.7 + 0.3 * healthFactor);
  }

  _surfaceHeightAt(x, z) {
    if (isOnRunway(x, z, 2)) return WORLD.RUNWAY.Y;
    return Math.max(WORLD.SEA_LEVEL, sampleTerrainHeight(x, z, this.seed));
  }

  // 地面滑跑：转向、推力对滚动摩擦与刹车、达速抬轮离地、冲出跑道处理。
  _stepGroundRoll(cmd, effectiveThrottle, dt) {
    const s = this.state;
    s.isStalling = false;
    s.stallBuffet = 0;
    s.isOverspeed = false;

    const steerAuth = clamp(s.speed / 12, 0.15, 1.0);
    s.heading = wrapAngle(s.heading + cmd.roll * 0.92 * steerAuth * dt);
    s.bank *= Math.max(0, 1 - dt * 8);

    const thrustAccel = (effectiveThrottle * FLIGHT.MAX_THRUST) / FLIGHT.MASS;
    const dragAccel = s.speed * s.speed * 0.00055 + FLIGHT.GROUND_FRICTION;
    const brakeAccel = cmd.brake ? FLIGHT.BRAKE_DECEL : 0;
    s.speed = clamp(s.speed + (thrustAccel - dragAccel - brakeAccel) * dt, 0, FLIGHT.MAX_SPEED);

    // 速度够且拉杆，才抬轮；俯仰越过门槛即离地。
    if (s.speed >= FLIGHT.TAKEOFF_SPEED && cmd.pitch > 0.1) {
      s.pitch = clamp(s.pitch + cmd.pitch * 0.85 * dt, 0, 0.32);
      if (s.pitch >= 0.0849) {
        s.landedCleanly = false;
        s.onGround = false;
        s.onRunway = false;
        s.events.push({ type: 'liftoff' });
      }
    } else {
      s.pitch *= Math.max(0, 1 - dt * 6);
    }

    const fx = Math.sin(s.heading);
    const fz = -Math.cos(s.heading);
    s.position.x += fx * s.speed * dt;
    s.position.z += fz * s.speed * dt;

    const runwayHere = isOnRunway(s.position.x, s.position.z, 2);
    const groundY = Math.max(WORLD.SEA_LEVEL, sampleTerrainHeight(s.position.x, s.position.z, this.seed));
    s.onRunway = s.onGround && runwayHere;

    if (runwayHere) {
      s.position.y = WORLD.RUNWAY.Y + GEAR_CLEARANCE;
    } else if (s.position.y > groundY + GEAR_CLEARANCE + 2.5) {
      s.onGround = false; // 滑出跑道边缘的悬崖，变为空中状态
    } else if (groundY <= WORLD.SEA_LEVEL + 0.35) {
      this._triggerCrash('冲出跑道坠入海域');
      return;
    } else {
      // 草地滑行：贴地并被粗糙地面拖慢。
      s.position.y = groundY + GEAR_CLEARANCE;
      s.speed = Math.max(0, s.speed - dt * 4.5);
    }

    s.verticalSpeed = 0;
    s.velocity.set(fx * s.speed, 0, fz * s.speed);
    s.altitudeAGL = 0;

    // 飞过又落回跑道并停稳：发出停稳事件供结算。
    if (s.speed > FLIGHT.LANDING_STOP_SPEED + 1) s.landedCleanly = false;
    if (!s.landedCleanly && s.onGround && runwayHere && s.touchdownCount > 0 && s.speed <= FLIGHT.LANDING_STOP_SPEED) {
      s.landedCleanly = true;
      s.events.push({ type: 'runway_stop' });
    }
  }

  // 空中飞行：姿态控制、失速/超速、纵向速度、升力缺口下沉，随后做触地判定。
  _stepAirborne(cmd, effectiveThrottle, dt) {
    const s = this.state;
    const healthFactor = clamp(1 - s.damage * 0.0052, 0.45, 1.0);
    const airAuthority = clamp(s.speed / 28, 0.28, 1.12) * healthFactor;

    // 载荷因子：坡度越陡，维持高度需要的速度越高。
    const loadFactor = 1 / Math.max(0.38, Math.cos(s.bank));
    const highPitchPenalty = s.pitch > 0.36 ? (s.pitch - 0.36) * 14 : 0;
    const effectiveStallSpeed = FLIGHT.STALL_SPEED_LEVEL * Math.sqrt(loadFactor) + highPitchPenalty;

    s.stallSpeed = effectiveStallSpeed;
    s.isStalling = s.speed < effectiveStallSpeed;
    s.stallBuffet = clamp(1 - (s.speed - effectiveStallSpeed) / 6, 0, 1);
    s.isOverspeed = s.speed > FLIGHT.OVERSPEED_WARN;

    if (Math.abs(cmd.roll) > 0.02) {
      s.bank = clamp(s.bank + cmd.roll * FLIGHT.ROLL_RATE * airAuthority * dt, -FLIGHT.MAX_BANK, FLIGHT.MAX_BANK);
    } else {
      s.bank *= Math.max(0, 1 - FLIGHT.AUTO_LEVEL_ROLL * dt); // 上反角自稳
    }

    if (s.isStalling) {
      // 失速：机头自沉、机翼摇摆，推杆加油门才能改出。
      const severity = clamp((effectiveStallSpeed - s.speed) / 10, 0.15, 1.0);
      s.pitch = clamp(s.pitch - (0.72 * severity - cmd.pitch * 0.35) * dt, FLIGHT.MIN_PITCH, FLIGHT.MAX_PITCH);
      s.bank = clamp(s.bank + Math.sin(s.heading * 3.1) * 0.22 * severity * dt, -FLIGHT.MAX_BANK, FLIGHT.MAX_BANK);
    } else {
      s.pitch = clamp(s.pitch + cmd.pitch * FLIGHT.PITCH_RATE * airAuthority * dt, FLIGHT.MIN_PITCH, FLIGHT.MAX_PITCH);
    }

    // 协调转弯：转弯率由坡度、重力与速度决定。
    const turnRate =
      (Math.tan(clamp(s.bank, -1.05, 1.05)) * FLIGHT.GRAVITY * FLIGHT.YAW_COUPLE) / Math.max(22, s.speed);
    s.heading = wrapAngle(s.heading + turnRate * dt);

    // 纵向：推力 + 重力沿航迹分量 - 寄生/诱导/坡度/失速阻力。
    const thrustAccel = (effectiveThrottle * FLIGHT.MAX_THRUST) / FLIGHT.MASS;
    const gravityComponent = -FLIGHT.GRAVITY * Math.sin(s.pitch);
    const dragAccel =
      (FLIGHT.DRAG_BASE * (s.speed * s.speed)) / 48 +
      FLIGHT.DRAG_INDUCED * loadFactor * loadFactor +
      Math.abs(Math.sin(s.bank)) * 1.45 +
      (s.isStalling ? 2.4 : 0);
    s.speed = clamp(s.speed + (thrustAccel + gravityComponent - dragAccel) * dt, 10, FLIGHT.MAX_SPEED);

    if (s.speed > FLIGHT.OVERSPEED_DAMAGE) {
      s.damage = clamp(s.damage + (s.speed - FLIGHT.OVERSPEED_DAMAGE) * 0.55 * dt, 0, 100);
      if (s.damage >= FLIGHT.DAMAGE_CRASH) {
        this._triggerCrash('超速解体：空速超过机体结构极限');
        return;
      }
    }

    // 升力缺口：慢速/失速与大坡度都会额外掉高度。
    const speedRatio = clamp(s.speed / FLIGHT.CRUISE_SPEED, 0.2, 1.35);
    const stallSink = s.isStalling ? (effectiveStallSpeed - s.speed) * 0.52 : 0;
    const bankSink = Math.max(0, ((1 - Math.cos(s.bank)) * 3.6) / Math.max(0.55, speedRatio));

    const cp = Math.cos(s.pitch);
    const vx = Math.sin(s.heading) * cp * s.speed + s.wind.x;
    const vy = Math.sin(s.pitch) * s.speed - stallSink - bankSink;
    const vz = -Math.cos(s.heading) * cp * s.speed + s.wind.z;
    s.velocity.set(vx, vy, vz);
    s.verticalSpeed = vy;
    s.position.x += vx * dt;
    s.position.y += vy * dt;
    s.position.z += vz * dt;

    if (s.position.y > WORLD.CEILING_M) {
      s.position.y = WORLD.CEILING_M;
      s.pitch = Math.min(s.pitch, 0);
    }
    if (Math.hypot(s.position.x, s.position.z) > WORLD.BOUNDS_RADIUS + 115) {
      this._triggerCrash('超出航区：邮航任务终止');
      return;
    }

    this._evaluateContact();
  }

  // 触地判定：峡谷擦壁给警告与损伤（不一碰就死），跑道接地判级，其余撞击坠毁。
  _evaluateContact() {
    const s = this.state;
    const runwayHere = isOnRunway(s.position.x, s.position.z, 2);
    if (this._checkCanyonGraze()) return;
    const rawTerrainY = sampleTerrainHeight(s.position.x, s.position.z, this.seed);
    const surfaceY = runwayHere ? WORLD.RUNWAY.Y : Math.max(WORLD.SEA_LEVEL, rawTerrainY);
    s.altitudeAGL = Math.max(0, s.position.y - surfaceY);

    if (s.position.y > surfaceY + GEAR_CLEARANCE) return;

    const sinkRate = Math.max(0, -s.verticalSpeed);
    if (!runwayHere) {
      if (rawTerrainY <= WORLD.SEA_LEVEL + 0.3) this._triggerCrash('坠入海域');
      else if (isInCanyonCorridor(s.position.x, s.position.z)) this._triggerCrash('撞击峡谷岩壁');
      else this._triggerCrash('撞击岛屿地形');
      return;
    }
    this._touchDownOnRunway(sinkRate);
  }

  // 峡谷翼尖擦壁：轻擦推回中线并扣损伤，深入岩壁才坠毁。返回 true 表示已处理坠毁。
  _checkCanyonGraze() {
    const s = this.state;
    const {x,y,z} = s.position;
    if (!isInCanyonCorridor(x,z) || y >= 220) return false;
    const side = Math.sign(x - getCanyonCenterX(z));
    if (Math.abs(x-getCanyonCenterX(z)) < 18) return false;
    const span = side * 5.65 * Math.cos(s.bank);
    const wx = x + span * Math.cos(s.heading);
    const wz = z + span * Math.sin(s.heading);
    const wy = y + 1 - side * 5.65 * Math.sin(s.bank);
    if (cliffClearance(x,y,z,this.seed) < -1) {
      this._triggerCrash('撞击琥珀峡谷岩壁');
      return true;
    }
    const wingGap = Math.min(wy - sampleTerrainHeight(wx,wz,this.seed), cliffClearance(wx,wy,wz,this.seed));
    if (wingGap <= 1 && s.scrapeCooldown <= 0) {
      s.scrapeCooldown = 0.65;
      s.damage = clamp(s.damage + 18, 0, 100);
      s.position.x -= side * 9;
      s.bank = -side * 0.35;
      s.events.push({ type: 'scrape', amount: 18 });
      if (s.damage >= FLIGHT.DAMAGE_CRASH) {
        this._triggerCrash('多次擦碰岩壁导致机体损毁');
        return true;
      }
    }
    return false;
  }

  _touchDownOnRunway(sinkRate) {
    const s = this.state;
    const alignErr = Math.min(
      Math.abs(angleDiff(WORLD.RUNWAY.HEADING_NORTH, s.heading)),
      Math.abs(angleDiff(WORLD.RUNWAY.HEADING_SOUTH, s.heading))
    );
    const absBank = Math.abs(s.bank);

    s.landing = {
      runway: Math.cos(s.heading) >= 0 ? '36' : '18',
      x:s.position.x, z:s.position.z, speed:s.speed, bank:absBank * 180/Math.PI,
      alignment:alignErr * 180/Math.PI, sinkRate, offset:Math.abs(s.position.x-WORLD.RUNWAY.X)
    };
    const fatal =
      sinkRate > FLIGHT.LANDING_MAX_SINK ||
      absBank > FLIGHT.LANDING_MAX_BANK + 0.18 ||
      s.speed > FLIGHT.LANDING_MAX_SPEED + 12 ||
      alignErr > 0.65;
    if (fatal) {
      this._triggerCrash(
        sinkRate > FLIGHT.LANDING_MAX_SINK
          ? '重着陆坠毁：下滑率过大'
          : absBank > FLIGHT.LANDING_MAX_BANK + 0.18
            ? '着陆倾角过大，机翼触地'
            : s.speed > FLIGHT.LANDING_MAX_SPEED + 12 ? '接地速度过高，需提前收油' : '进近航向偏差过大导致坠毁'
      );
      return;
    }

    s.position.y = WORLD.RUNWAY.Y + GEAR_CLEARANCE;
    s.onGround = true;
    s.onRunway = true;
    s.pitch = 0;
    s.bank = 0;
    s.verticalSpeed = 0;
    s.touchdownCount += 1;
    s.landedCleanly = false;
    s.altitudeAGL = 0;
    s.isStalling = s.isOverspeed = false;
    s.landingSinkRate = sinkRate;
    s.landingOffset = Math.abs(s.position.x - WORLD.RUNWAY.X);
    s.touchdownZone = touchdownZone(s.position, s.heading);

    let hard = false;
    if (sinkRate > FLIGHT.LANDING_SAFE_SINK || s.speed > FLIGHT.LANDING_MAX_SPEED) {
      hard = true;
      const dmg = Math.round(
        clamp((sinkRate - FLIGHT.LANDING_SAFE_SINK) * 9 + Math.max(0, s.speed - FLIGHT.LANDING_MAX_SPEED) * 1.4, 8, 36)
      );
      s.damage = clamp(s.damage + dmg, 0, 100);
      if (s.damage >= FLIGHT.DAMAGE_CRASH) {
        this._triggerCrash('起落架受重创损毁');
        return;
      }
    }

    const {bank,offset} = s.landing;
    if (!hard && bank <= 5 && sinkRate <= 1.35 && offset <= 4.2 && alignErr <= 0.14 && s.speed <= 38) s.landingGrade = 'S';
    else if (!hard && bank <= 10 && sinkRate <= 2.2 && offset <= 7.5 && alignErr <= 0.25) s.landingGrade = 'A';
    else if (bank <= 18 && sinkRate <= 3.6 && alignErr <= 0.42) s.landingGrade = 'B';
    else s.landingGrade = 'C';

    s.events.push({ type: 'touchdown', hard, grade: s.landingGrade, sinkRate });
  }

  _triggerCrash(reason) {
    const s = this.state;
    s.crashed = true;
    s.crashReason = reason;
    s.damage = 100;
    s.throttle = 0;
    s.events.push({ type: 'crash', reason });
  }
}
