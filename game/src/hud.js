// 仪表 HUD：画在 2D Canvas 覆盖层上，Retina 清晰。
// 组成：航向罗盘带、空速带、高度/升降率带、人工地平仪、油门/燃油/机体条、
// 任务遥测与风、PAPI 下滑道指示、目标标记（含风偏修正的 LEAD 瞄准点）与告警条。
// 数字读数窗用不透明遮罩盖住刻度带，避免半截数字探出（视觉干净的关键）。

import { drawCockpit } from './cockpit.js';
import { glideLights, WEATHER } from './navigation.js';
import { UNITS, HUD_COLORS, FLIGHT } from './config.js';
import { clamp } from './random.js';

const CARDINALS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
const MONO = '"SFMono-Regular", Consolas, monospace';

// 圆角矩形路径（兼容没有 roundRect 的浏览器）。
function traceRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export class FlightHUD {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear() {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  render(state, objective, camera, meta = {}) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    const knots = state.speed * UNITS.MPS_TO_KNOTS;
    const altFt = Math.max(0, state.position.y * UNITS.METERS_TO_FEET);
    const vsFpm = state.verticalSpeed * UNITS.MPS_TO_FPM;
    const headingDeg = ((state.heading * 180) / Math.PI + 360) % 360;

    if (meta.cameraMode==='cockpit') drawCockpit(ctx,w,h,state);
    this._drawVignette(ctx, state, meta, w, h);
    if (objective && objective.position && camera) this._drawTargetMarker(ctx, objective, camera, w, h, state);
    this._drawCompassTape(ctx, headingDeg, state, objective, w);
    this._drawAirspeedTape(ctx, knots, state, w, h);
    this._drawAltitudeTape(ctx, altFt, vsFpm, state, w, h);
    this._drawSystemsPanel(ctx, state, w, h);
    this._drawAttitudeIndicator(ctx, state, w, h);
    this._drawMissionPanel(ctx, objective, {...meta,wind:state.wind}, w, h);
    this._drawGatePopup(ctx, objective, w, h);
    this._drawAlerts(ctx, state, objective, w, meta);
    if (objective?.kind === 'runway' && !state.onGround && !objective.gatePopup) this._drawPapi(ctx, state, w, h);
  }

  // 失速红晕、损伤暗角或座舱玻璃反光。
  _drawVignette(ctx, state, meta, w, h) {
    if (!(state.damage > 24 || state.isStalling || meta.cameraMode === 'cockpit')) return;
    const vignette = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.2, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.52);
    const flash = 0.6 + Math.sin((state.time || 0) * 13) * 0.4;
    vignette.addColorStop(0, 'transparent');
    vignette.addColorStop(
      1,
      state.isStalling
        ? `rgba(211, 30, 19, ${flash * 0.54})`
        : meta.cameraMode === 'cockpit'
          ? 'rgba(225, 167, 98, 0.16)'
          : `rgba(40, 12, 9, ${Math.min(0.68, state.damage * 0.0068)})`
    );
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  // 仪表外壳：深色面板 + 内嵌斜面 + 顶部玻璃光 + 四角黄铜铆钉。
  _drawPanelBox(ctx, x, y, w, h, borderColor = HUD_COLORS.PANEL_BORDER) {
    ctx.save();
    ctx.fillStyle = HUD_COLORS.PANEL_BG;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    traceRoundRect(ctx, x, y, w, h, 7);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 238, 200, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    traceRoundRect(ctx, x + 2, y + 2, w - 4, h - 4, 5);
    ctx.stroke();

    const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.45);
    sheen.addColorStop(0, 'rgba(255, 240, 212, 0.065)');
    sheen.addColorStop(1, 'rgba(255, 240, 212, 0.0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    traceRoundRect(ctx, x + 2, y + 2, w - 4, h * 0.44, 5);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 222, 166, 0.28)';
    const inset = 5;
    for (const [rx, ry] of [[x + inset, y + inset], [x + w - inset, y + inset], [x + inset, y + h - inset], [x + w - inset, y + h - inset]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawPapi(ctx, state, w, h) {
    const p = glideLights(state.position, state.heading);
    if (!p) return;
    const pw = 184;
    const ph = 46;
    const x = Math.round(w * 0.5 - pw * 0.5);
    const y = Math.max(125,Math.min(Math.round(h * 0.24), 174));
    this._drawPanelBox(ctx, x, y, pw, ph, p.white === 2 ? HUD_COLORS.GREEN : HUD_COLORS.PANEL_BORDER);

    ctx.font = `700 10.5px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = p.white === 2 ? HUD_COLORS.GREEN : HUD_COLORS.AMBER;
    ctx.fillText(`PAPI · ${p.label}`, x + 12, y + 16);
    ctx.textAlign = 'right';
    ctx.fillStyle = HUD_COLORS.IVORY;
    ctx.fillText(`${p.angle.toFixed(1)}° GS`, x + pw - 12, y + 16);

    for (let i = 0; i < 4; i++) {
      const litWhite = i < p.white;
      const lx = x + 32 + i * 40;
      const ly = y + 32;
      ctx.fillStyle = litWhite ? 'rgba(255, 245, 215, 0.22)' : 'rgba(255, 84, 76, 0.24)';
      ctx.beginPath();
      ctx.arc(lx, ly, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = litWhite ? '#fff7e0' : '#ff5247';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawCompassTape(ctx, headingDeg, state, objective, w) {
    const tapeW = Math.min(404, w * 0.42);
    const tapeH = 44;
    const x0 = Math.round((w - tapeW) * 0.5);
    const y0 = 14;
    const cx = w * 0.5;
    this._drawPanelBox(ctx, x0, y0, tapeW, tapeH);

    let wpDeg = null;
    if (objective && objective.position) {
      const dx = objective.position.x - state.position.x;
      const dz = objective.position.z - state.position.z;
      wpDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 6, y0 + 2, tapeW - 12, tapeH - 4);
    ctx.clip();

    const pxPerDeg = 3.4;
    ctx.font = `600 11px ${MONO}`;
    ctx.textAlign = 'center';
    for (let deg = Math.floor((headingDeg - 65) / 5) * 5; deg <= Math.ceil((headingDeg + 65) / 5) * 5; deg += 5) {
      const x = cx + (deg - headingDeg) * pxPerDeg;
      const norm = ((deg % 360) + 360) % 360;
      const isMajor = norm % 15 === 0;
      ctx.strokeStyle = isMajor ? HUD_COLORS.AMBER : 'rgba(247, 237, 216, 0.35)';
      ctx.lineWidth = isMajor ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y0 + tapeH - 4);
      ctx.lineTo(x, y0 + tapeH - (isMajor ? 14 : 9));
      ctx.stroke();
      if (isMajor) {
        ctx.fillStyle = CARDINALS[norm] ? HUD_COLORS.AMBER : HUD_COLORS.IVORY;
        ctx.fillText(CARDINALS[norm] || String(norm).padStart(3, '0'), x, y0 + 22);
      }
    }

    if (wpDeg !== null) {
      const diff = ((wpDeg - headingDeg + 540) % 360) - 180;
      const bx = clamp(cx + diff * pxPerDeg, x0 + 12, x0 + tapeW - 12);
      ctx.fillStyle = HUD_COLORS.CYAN;
      ctx.beginPath();
      ctx.moveTo(bx, y0 + tapeH - 2);
      ctx.lineTo(bx - 6, y0 + tapeH - 11);
      ctx.lineTo(bx + 6, y0 + tapeH - 11);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 中央数字航向窗。
    ctx.fillStyle = 'rgba(13, 18, 28, 0.96)';
    ctx.strokeStyle = HUD_COLORS.AMBER;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    traceRoundRect(ctx, cx - 30, y0 + tapeH - 2, 60, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = HUD_COLORS.IVORY;
    ctx.font = `700 13px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(headingDeg) % 360).padStart(3, '0') + '°', cx, y0 + tapeH + 14);
  }

  _drawAirspeedTape(ctx, knots, state, w, h) {
    const tapeW = 86;
    const tapeH = 218;
    const x0 = 20;
    const y0 = Math.round(h * 0.5 - tapeH * 0.5 - 10);
    const cy = y0 + tapeH * 0.5;

    this._drawPanelBox(ctx, x0, y0, tapeW, tapeH, state.isStalling || state.isOverspeed ? HUD_COLORS.DANGER : HUD_COLORS.PANEL_BORDER);
    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.font = `700 10px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('IAS KT', x0 + 10, y0 + 16);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 4, y0 + 22, tapeW - 8, tapeH - 28);
    ctx.clip();

    const pxPerKt = 2.6;
    const stallKt = (state.stallSpeed || FLIGHT.STALL_SPEED_LEVEL) * UNITS.MPS_TO_KNOTS;
    const overKt = FLIGHT.OVERSPEED_WARN * UNITS.MPS_TO_KNOTS;
    ctx.fillStyle = 'rgba(255, 82, 71, 0.54)';
    ctx.fillRect(x0 + tapeW - 10, cy + (knots - stallKt) * pxPerKt, 5, 240);
    ctx.fillStyle = 'rgba(255, 150, 66, 0.58)';
    ctx.fillRect(x0 + tapeW - 10, cy + (knots - overKt) * pxPerKt - 240, 5, 240);

    ctx.font = `600 11px ${MONO}`;
    ctx.textAlign = 'right';
    for (let k = Math.max(0, Math.floor((knots - 45) / 10) * 10); k <= Math.ceil((knots + 45) / 10) * 10; k += 10) {
      const y = cy + (knots - k) * pxPerKt;
      const major = k % 20 === 0;
      ctx.strokeStyle = major ? HUD_COLORS.IVORY : 'rgba(247, 237, 216, 0.35)';
      ctx.lineWidth = major ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(x0 + tapeW - 12, y);
      ctx.lineTo(x0 + tapeW - (major ? 22 : 17), y);
      ctx.stroke();
      // 数字窗附近的刻度数字不画，免得半截字探出遮罩。
      if (major && y>y0+28 && y<y0+tapeH-29 && Math.abs(y - cy) > 22) {
        ctx.fillStyle = 'rgba(247, 237, 216, 0.88)';
        ctx.fillText(String(k), x0 + tapeW - 26, y + 4);
      }
    }
    ctx.restore();

    ctx.fillStyle = '#0e141e';
    ctx.strokeStyle = state.isStalling ? HUD_COLORS.DANGER : HUD_COLORS.AMBER;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    traceRoundRect(ctx, x0 + 7, cy - 16, tapeW - 14, 32, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = state.isStalling ? HUD_COLORS.DANGER : HUD_COLORS.IVORY;
    ctx.font = `700 21px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(knots)).padStart(3, '0'), x0 + tapeW * 0.5, cy + 6);
  }

  _drawAltitudeTape(ctx, altFt, vsFpm, state, w, h) {
    const tapeW = 94;
    const tapeH = 218;
    const x0 = w - tapeW - 20;
    const y0 = Math.round(h * 0.5 - tapeH * 0.5 - 10);
    const cy = y0 + tapeH * 0.5;

    const lowWarn = !state.onGround && state.altitudeAGL < 16 && !state.onRunway;
    this._drawPanelBox(ctx, x0, y0, tapeW, tapeH, lowWarn ? HUD_COLORS.WARN : HUD_COLORS.PANEL_BORDER);
    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.font = `700 10px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText('ALT FT', x0 + tapeW - 10, y0 + 16);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 4, y0 + 22, tapeW - 8, tapeH - 44);
    ctx.clip();

    const pxPerFt = 0.24;
    ctx.font = `600 11px ${MONO}`;
    ctx.textAlign = 'left';
    for (let a = Math.max(0, Math.floor((altFt - 420) / 100) * 100); a <= Math.ceil((altFt + 420) / 100) * 100; a += 100) {
      const y = cy + (altFt - a) * pxPerFt;
      const major = a % 200 === 0;
      ctx.strokeStyle = major ? HUD_COLORS.IVORY : 'rgba(247, 237, 216, 0.35)';
      ctx.lineWidth = major ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(x0 + 10, y);
      ctx.lineTo(x0 + (major ? 20 : 15), y);
      ctx.stroke();
      if (major && y>y0+28 && y<y0+tapeH-29 && Math.abs(y - cy) > 22) {
        ctx.fillStyle = 'rgba(247, 237, 216, 0.88)';
        ctx.fillText(String(a), x0 + 24, y + 4);
      }
    }
    ctx.restore();

    ctx.fillStyle = '#0e141e';
    ctx.strokeStyle = HUD_COLORS.AMBER;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    traceRoundRect(ctx, x0 + 7, cy - 16, tapeW - 14, 32, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = HUD_COLORS.IVORY;
    ctx.font = `700 20px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(altFt)).padStart(4, '0'), x0 + tapeW * 0.5, cy + 6);

    const vsSign = vsFpm >= 20 ? '+' : vsFpm <= -20 ? '' : ' ';
    ctx.fillStyle = vsFpm < -650 ? HUD_COLORS.WARN : HUD_COLORS.CYAN;
    ctx.font = `600 11px ${MONO}`;
    ctx.fillText(`VS ${vsSign}${Math.round(vsFpm / 10) * 10} fpm`, x0 + tapeW * 0.5, y0 + tapeH - 8);
  }

  _drawSystemsPanel(ctx, state, w, h) {
    const pw = 224;
    const ph = 116;
    const x0 = 20;
    const y0 = h - ph - 18;
    this._drawPanelBox(ctx, x0, y0, pw, ph);

    const thrPct = Math.round(state.throttle * 100);
    const fuelPct = Math.round(state.fuel);
    const hpPct = Math.max(0, Math.round(100 - state.damage));

    const drawBar = (rowY, label, pct, color, valueText, detents = false) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x0 + 13, rowY - 4, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `700 11px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = HUD_COLORS.IVORY;
      ctx.fillText(label, x0 + 21, rowY);
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.fillText(valueText, x0 + pw - 14, rowY);

      const bx = x0 + 14;
      const by = rowY + 6;
      const bw = pw - 28;
      const bh = 9;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.beginPath();
      traceRoundRect(ctx, bx, by, bw, bh, 3);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      traceRoundRect(ctx, bx, by, bw * clamp(pct / 100, 0, 1), bh, 3);
      ctx.fill();

      if (detents) {
        ctx.strokeStyle = 'rgba(13, 18, 26, 0.65)';
        ctx.lineWidth = 1.2;
        for (const q of [0.25, 0.5, 0.75]) {
          ctx.beginPath();
          ctx.moveTo(bx + bw * q, by);
          ctx.lineTo(bx + bw * q, by + bh);
          ctx.stroke();
        }
      }
    };

    const fuelColor =
      fuelPct < 18
        ? Math.sin((state.time || 0) * 9) > 0
          ? '#ffe17d'
          : '#c94c38'
        : fuelPct < 35
          ? HUD_COLORS.WARN
          : HUD_COLORS.GREEN;
    const hpColor = hpPct < 40 ? HUD_COLORS.DANGER : hpPct < 72 ? HUD_COLORS.WARN : HUD_COLORS.CYAN;

    drawBar(y0 + 25, 'THR 油门', state.engineOut ? 0 : thrPct, state.engineOut ? HUD_COLORS.DANGER : HUD_COLORS.AMBER, state.engineOut ? 'OUT' : `${thrPct}%`, true);
    drawBar(y0 + 59, 'FUEL 燃油', fuelPct, fuelColor, `${fuelPct}%`);
    drawBar(y0 + 93, 'HULL 机体', hpPct, hpColor, `${hpPct}%`);
  }

  _drawAttitudeIndicator(ctx, state, w, h) {
    const r = 53;
    const cx = w * 0.5;
    const cy = h - r - 20;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 18, 26, 0.90)';
    ctx.strokeStyle = HUD_COLORS.PANEL_BORDER;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 姿态球：随坡度旋转、随俯仰平移。
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-state.bank);
    const pitchPx = clamp(state.pitch * 88, -r * 1.1, r * 1.1);

    const skyGrad = ctx.createLinearGradient(0, -r * 1.4 + pitchPx, 0, pitchPx);
    skyGrad.addColorStop(0, '#234a73');
    skyGrad.addColorStop(1, '#4b82ad');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-r * 2, -r * 2 + pitchPx, r * 4, r * 2);

    const gndGrad = ctx.createLinearGradient(0, pitchPx, 0, r * 1.4 + pitchPx);
    gndGrad.addColorStop(0, '#7c5331');
    gndGrad.addColorStop(1, '#432b19');
    ctx.fillStyle = gndGrad;
    ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2);

    ctx.strokeStyle = '#fff2d0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 1.4, pitchPx);
    ctx.lineTo(r * 1.4, pitchPx);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 240, 204, 0.78)';
    ctx.fillStyle = 'rgba(255, 242, 210, 0.72)';
    ctx.font = `600 8px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.lineWidth = 1.2;
    for (const deg of [-20, -10, 10, 20]) {
      const py = pitchPx - ((deg * Math.PI) / 180) * 88;
      const half = Math.abs(deg) === 20 ? 18 : 11;
      ctx.beginPath();
      ctx.moveTo(-half, py);
      ctx.lineTo(half, py);
      ctx.stroke();
      ctx.fillText(String(Math.abs(deg)), half + 3, py + 3);
    }

    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.beginPath();
    ctx.moveTo(0, -r + 2);
    ctx.lineTo(-4.5, -r + 9);
    ctx.lineTo(4.5, -r + 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 固定的坡度刻度与橙色飞机符号。
    ctx.strokeStyle = 'rgba(255, 224, 168, 0.76)';
    ctx.lineWidth = 1.2;
    for (const deg of [-45, -30, -15, 0, 15, 30, 45]) {
      const a = -Math.PI / 2 + (deg * Math.PI) / 180;
      const inner = deg === 0 ? r - 9 : r - 5.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ff8c38';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy);
    ctx.lineTo(cx - 8, cy);
    ctx.lineTo(cx - 8, cy + 5);
    ctx.moveTo(cx + 24, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.lineTo(cx + 8, cy + 5);
    ctx.stroke();
    ctx.fillStyle = '#ffbe55';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 248, 232, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, -Math.PI * 0.85, -Math.PI * 0.25);
    ctx.stroke();
    ctx.restore();
  }

  _drawMissionPanel(ctx, objective, meta, w, h) {
    const pw = 236;
    const ph = 116;
    const x0 = w - pw - 20;
    const y0 = h - ph - 18;
    this._drawPanelBox(ctx, x0, y0, pw, ph);

    const mins = Math.floor((meta.elapsed || 0) / 60);
    const secs = Math.floor((meta.elapsed || 0) % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    ctx.font = `700 11px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.fillText(meta.missionName || '金色航线', x0 + 14, y0 + 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = HUD_COLORS.IVORY;
    ctx.fillText(timeStr, x0 + pw - 14, y0 + 22);

    ctx.textAlign = 'left';
    ctx.fillStyle = HUD_COLORS.CYAN;
    ctx.font = `700 14px ${MONO}`;
    ctx.fillText(objective ? objective.label : 'FREE FLIGHT', x0 + 14, y0 + 46);

    ctx.fillStyle = objective?.dropReady ? HUD_COLORS.GREEN : '#d8cebb';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillText(objective ? objective.subLabel : '', x0 + 14, y0 + 65);

    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.font = `600 10.5px ${MONO}`;
    ctx.fillText(objective ? objective.progressText : '', x0 + 14, y0 + 83);

    // COMBO 计时条：14 秒内不穿环倍率清零，条越短越紧迫。
    if (objective && objective.comboFrac > 0) {
      const bw = pw - 28;
      ctx.fillStyle = 'rgba(247, 237, 216, 0.18)';
      ctx.fillRect(x0 + 14, y0 + 88, bw, 3);
      ctx.fillStyle = objective.comboFrac < 0.3 ? HUD_COLORS.WARN : HUD_COLORS.AMBER;
      ctx.fillRect(x0 + 14, y0 + 88, bw * objective.comboFrac, 3);
    }

    const wx = WEATHER[meta.missionId] || WEATHER.rings;
    const speed = meta.wind ? Math.hypot(meta.wind.x,meta.wind.z) : wx.speed;
    const from = meta.wind ? Math.round(Math.atan2(-meta.wind.x,meta.wind.z)*180/Math.PI+360)%360 : wx.from;
    const windKt = Math.round(speed * UNITS.MPS_TO_KNOTS);
    const camLabel = meta.cameraMode==='observe'?'DROP[V]':meta.cameraMode==='cockpit'?'COCKPIT[C]':'CHASE[C]';
    const soundLabel = meta.muted ? 'MUTE[M]' : 'SFX[M]';
    ctx.fillStyle = 'rgba(247, 237, 216, 0.58)';
    ctx.font = `600 10px ${MONO}`;
    ctx.fillText(`WND ${from}°/${windKt}KT · ${camLabel} ${soundLabel}`, x0 + 14, y0 + 102);
  }

  // 穿环得分飘字：环心正上方浮现 +分 与居中度，完美穿环加 PERFECT 牌。
  _drawGatePopup(ctx, objective, w, h) {
    const pop = objective ? objective.gatePopup : null;
    if (!pop) return;
    const t = pop.t;
    const rise = Math.min(1, t / 0.25);
    const fade = t > 1.1 ? Math.max(0, 1 - (t - 1.1) / 0.5) : 1;
    const alpha = Math.min(rise, fade);
    if (alpha <= 0) return;
    const cx = w * 0.5;
    const cy = Math.max(155,h * 0.31) - rise * 8;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    if (pop.perfect) {
      ctx.font = `700 15px ${MONO}`;
      ctx.fillStyle = HUD_COLORS.GREEN;
      ctx.fillText('PERFECT · 完美穿环', cx, cy - 26);
    }
    ctx.font = `700 30px ${MONO}`;
    ctx.fillStyle = HUD_COLORS.AMBER;
    ctx.fillText(`+${pop.score}`, cx, cy);
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = 'rgba(247, 237, 216, 0.85)';
    ctx.fillText(`居中 ${Math.round(pop.precision * 100)}% · COMBO ×${pop.combo.toFixed(1)}`, cx, cy + 20);
    ctx.restore();
  }

  // 目标标记：屏内画菱形框 + 距离牌，屏外画边缘箭头；另有风偏修正的 LEAD 点。
  _drawTargetMarker(ctx, objective, camera, w, h, state) {
    const projected = objective.position.clone().project(camera);
    const isBehind = projected.z > 1;
    let sx = (projected.x * 0.5 + 0.5) * w;
    let sy = (-projected.y * 0.5 + 0.5) * h;
    if (isBehind) {
      sx = w - sx;
      sy = h - sy;
    }

    const padX = 128;
    const padY = 82;
    const onScreen = !isBehind && sx >= padX && sx <= w - padX && sy >= padY && sy <= h - padY;
    const accent = objective.kind === 'runway' ? HUD_COLORS.GREEN : objective.dropReady ? HUD_COLORS.GREEN : HUD_COLORS.AMBER;

    ctx.save();
    if (onScreen) {
      const s = 15;
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.72)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx, sy - s);
      ctx.lineTo(sx + s, sy);
      ctx.lineTo(sx, sy + s);
      ctx.lineTo(sx - s, sy);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `700 11px ${MONO}`;
      ctx.textAlign = 'center';
      const distStr = `${objective.label} · ${Math.round(objective.distance)}m`;
      const tw = ctx.measureText(distStr).width + 14;
      ctx.fillStyle = 'rgba(13, 18, 26, 0.84)';
      ctx.strokeStyle = 'rgba(255, 206, 120, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      traceRoundRect(ctx, sx - tw * 0.5, sy - s - 25, tw, 19, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillText(distStr, sx, sy - s - 12);
    } else {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const angle = Math.atan2(sy - cy, sx - cx);
      const ex = clamp(cx + Math.cos(angle) * (w * 0.36), padX, w - padX);
      const ey = clamp(cy + Math.sin(angle) * (h * 0.36), padY, h - padY);
      ctx.translate(ex, ey);
      ctx.rotate(angle);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-angle);
      ctx.font = `700 11px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = HUD_COLORS.IVORY;
      ctx.fillText(`${Math.round(objective.distance)}m`, 0, 22);
    }
    ctx.restore();

    // LEAD 瞄准点：按预计飞行时间把目标点逆风修正，朝它飞正好抵消侧风。
    if (onScreen && objective.kind === 'ring' && !state.onGround) {
      const eta = Math.min(5, Math.max(18, objective.distance) / Math.max(15, state.speed));
      const aim = objective.position.clone();
      aim.x -= (state.wind?.x || 0) * eta;
      aim.z -= (state.wind?.z || 0) * eta;
      aim.project(camera);
      const lx = (aim.x * 0.5 + 0.5) * w;
      const ly = (-aim.y * 0.5 + 0.5) * h;

      ctx.save();
      ctx.font = `700 9.5px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = HUD_COLORS.CYAN;
      ctx.beginPath();
      ctx.arc(lx,ly,5,0,Math.PI*2);
      ctx.stroke();
      const leadText = '⊕ LEAD';
      const lw = ctx.measureText(leadText).width + 12;
      ctx.fillStyle = 'rgba(11, 18, 28, 0.84)';
      ctx.strokeStyle = 'rgba(124, 226, 239, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      traceRoundRect(ctx, lx - lw * 0.5, ly + 17, lw, 16, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = HUD_COLORS.CYAN;
      ctx.fillText(leadText, lx, ly + 28.5);
      ctx.restore();
    }
  }

  _drawAlerts(ctx, state, objective, w, meta) {
    const alerts = [];
    if (state.isStalling && !state.onGround) {
      alerts.push({ text: '失速 · 按 '+(meta.invertPitch?'S':'W')+' 低头并加油门', color: HUD_COLORS.DANGER });
    } else if (state.stallBuffet > 0.17 && !state.onGround) {
      alerts.push({ text: 'BUFFET · 接近失速，稳住坡度', color: HUD_COLORS.WARN });
    } else if (state.isOverspeed) {
      alerts.push({ text: 'OVERSPEED · 收减油门防止超速', color: HUD_COLORS.WARN });
    }
    if (state.engineOut && !state.onGround) {
      alerts.push({ text: 'FUEL EMPTY · 发动机熄火，保持滑翔姿态', color: HUD_COLORS.DANGER });
    }

    if (state.onRunway && objective?.kind === "runway" && state.touchdownCount > 0 && state.speed > 3) {
      alerts.push({ text: 'ON RUNWAY · 按住 [SPACE] 刹车停稳完成任务', color: HUD_COLORS.GREEN });
    }

    let y = 88;
    for (const a of alerts) {
      ctx.save();
      ctx.font = `700 13px ${MONO}`;
      const tw = ctx.measureText(a.text).width + 26;
      const x = (w - tw) * 0.5;
      ctx.fillStyle = 'rgba(18, 14, 16, 0.88)';
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      traceRoundRect(ctx, x, y, tw, 28, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = a.color;
      ctx.textAlign = 'center';
      ctx.fillText(a.text, w * 0.5, y + 18);
      ctx.restore();
      y += 34;
    }
  }
}
