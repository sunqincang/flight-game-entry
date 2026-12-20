// 结算屏的航迹小地图：把高度场采样成岛屿剪影，叠上跑道、航环检查点
// 与本次真实飞过的航迹，画成一张航图风格的俯视图。

import { WORLD, DEFAULT_SEED } from './config.js';
import { sampleTerrainHeight } from './terrain-height.js';

export function drawFlightMap(canvas, route = [], options = {}) {
  if (!canvas) return;
  const c = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const margin = 18;
  const seed = options.seed || DEFAULT_SEED;
  const gates = options.gates || [];
  const index = options.index ?? route.length-1;
  const events = options.events || [];

  c.clearRect(0, 0, w, h);
  c.fillStyle = '#112128'; // 海面底色
  c.fillRect(0, 0, w, h);

  // 视野范围：包住航迹、航环与跑道，再外扩一圈留白。
  let x0 = -260;
  let x1 = 260;
  let z0 = -280;
  let z1 = 280;
  for (const v of route) {
    x0 = Math.min(x0, v.x);
    x1 = Math.max(x1, v.x);
    z0 = Math.min(z0, v.z);
    z1 = Math.max(z1, v.z);
  }
  for (const g of [...gates,...events]) {
    x0 = Math.min(x0, g.x);
    x1 = Math.max(x1, g.x);
    z0 = Math.min(z0, g.z);
    z1 = Math.max(z1, g.z);
  }
  x0 -= 160;
  x1 += 160;
  z0 -= 160;
  z1 += 160;

  const scale = Math.min((w - 2 * margin) / (x1 - x0), (h - 2 * margin) / (z1 - z0));
  const cxWorld = (x0 + x1) * 0.5;
  const czWorld = (z0 + z1) * 0.5;
  const mx = (x) => w * 0.5 + (x - cxWorld) * scale;
  const mz = (z) => h * 0.5 + (z - czWorld) * scale;

  // 岛屿剪影：逐格采样高度场，海拔分三档上色。
  const cell = 4;
  for (let py = 0; py < h; py += cell) {
    const wz = czWorld + (py + cell * 0.5 - h * 0.5) / scale;
    for (let px = 0; px < w; px += cell) {
      const wx = cxWorld + (px + cell * 0.5 - w * 0.5) / scale;
      const elev = sampleTerrainHeight(wx, wz, seed);
      if (elev > 0.2) {
        c.fillStyle = elev > 55 ? '#2f5848' : elev > 8 ? '#23463d' : '#4a624f';
        c.fillRect(px, py, cell, cell);
      }
    }
  }

  // 航图经纬网格。
  c.strokeStyle = 'rgba(134, 186, 186, 0.14)';
  c.lineWidth = 1;
  for (let i = 22; i < w; i += 32) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i, h);
    c.stroke();
  }
  for (let i = 20; i < h; i += 28) {
    c.beginPath();
    c.moveTo(0, i);
    c.lineTo(w, i);
    c.stroke();
  }

  // 主岛跑道条。
  const rw = WORLD.RUNWAY;
  const rwLenPx = Math.max(8, rw.LENGTH * scale);
  c.fillStyle = '#f3ebd8';
  c.fillRect(mx(rw.X) - 2, mz(rw.Z - rw.LENGTH * 0.5), 4, rwLenPx);

  // 航环检查点。
  c.strokeStyle = 'rgba(255, 214, 128, 0.92)';
  c.lineWidth = 1.2;
  for (const g of gates) {
    c.beginPath();
    c.arc(mx(g.x), mz(g.z), 3.3, 0, Math.PI * 2);
    c.stroke();
  }

  if (!route.length) {
    c.fillStyle = '#d7b887';
    c.font = '11px monospace';
    c.fillText('NO FLIGHT TRACE', margin, h * 0.5);
  } else {
    // 航迹：先画一层宽而淡的辉光，再画亮芯。
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    for (let i = 0; i <= index; i++) {
      const v = route[i];
      if (i === 0) c.moveTo(mx(v.x), mz(v.z));
      else c.lineTo(mx(v.x), mz(v.z));
    }
    c.strokeStyle = 'rgba(255, 186, 78, 0.30)';
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = '#ffca6b';
    c.lineWidth = 2.2;
    c.stroke();

    // 起点（青）与停稳点（绿）。
    const pins = [
      [route[0], '#76e0ea'],
      [route[index], '#6ee09e'],
    ];
    for (const [pt, col] of pins) {
      c.fillStyle = col;
      c.beginPath();
      c.arc(mx(pt.x), mz(pt.z), 3.6, 0, Math.PI * 2);
      c.fill();
    }
  }

  for (const e of events) {
    if (e.time > (route[index]?.time ?? Infinity)) continue;
    c.fillStyle = ({miss:'#ff7162',release:'#50dbff',hit:'#81faaa',land:'#fff',gate:'#ffc05d'})[e.kind] || '#ff7162';
    c.fillRect(mx(e.x)-2,mz(e.z)-2,4,4);
  }
  if (route[index]) {
    const p = route[index];
    c.save(); c.translate(mx(p.x),mz(p.z)); c.rotate(p.heading || 0);
    c.fillStyle='#ffffff'; c.beginPath(); c.moveTo(0,-7); c.lineTo(5,5); c.lineTo(0,3); c.lineTo(-5,5); c.fill();
    c.restore();
  }
  // 右上角指北标记。
  c.fillStyle = 'rgba(13, 22, 28, 0.86)';
  c.fillRect(w - 42, 6, 36, 18);
  c.fillStyle = '#ffe4ad';
  c.font = '700 11px monospace';
  c.textAlign = 'center';
  c.fillText('N ↑', w - 24, 19);
}
