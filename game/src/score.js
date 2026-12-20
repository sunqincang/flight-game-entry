import { STORAGE_KEY } from './config.js';
import { DROP_RADIUS, BULLSEYE } from './navigation.js';
import { MISSION_CATALOG, TRAINING } from './routes.js';
import { clamp } from './random.js';

export function cargoPoints(d) {
  return d <= DROP_RADIUS ? Math.round(1100-d*11) + (d<=BULLSEYE ? 330 : 0) : 0;
}

export function loadBestScores() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return Object.fromEntries(Object.entries(obj).filter(([id,v]) =>
      Object.hasOwn(MISSION_CATALOG,id) && Number.isSafeInteger(v?.score) && v.score>=0 && ['S','A','B','C'].includes(v.rank)));
  } catch {
    return {};
  }
}

export function saveBestScore(missionId, score, rank) {
  try {
    const all = loadBestScores();
    const prev = all[missionId];
    const isNewBest = !prev || score > prev.score;
    if (isNewBest) {
      all[missionId] = { score, rank };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    }
    return { isNewBest, best: all[missionId] };
  } catch {
    return { isNewBest: false, best: { score, rank } };
  }
}

function coaching(s, mission, success) {
  const l = s.landing;
  if (l) {
    if (l.bank > 5) return '接地坡度 '+l.bank.toFixed(1)+'°，拉平前先压平机翼，目标 ≤5°。';
    if (l.sinkRate > 1.35) return '提前轻拉杆减小下沉，目标 ≤1.35 m/s。';
    if (l.speed>38) return '提前收油，进近末段空速控制在 65–73 节。';
    if (l.offset>4.2 || l.alignment>8) return '先对准中线，再调整下滑角。';
    if (!s.touchdownZone?.valid) return '瞄准入口后 43–149 米的白色接地区。';
    if (mission.training==='landing' && success) return '精准进近成功 · 尝试将接地点控制在中线 1 米内。';
  }
  if (s.engineOut) return '巡航时收油，保留返场燃油。';
  if (s.isStalling) return '推杆减小迎角，改平机翼，再加油门。';
  if (mission.firstMiss) return '首个错过的环为 '+mission.firstMiss+' 号，提前朝青色引导点修正风偏。';
  if (!success && mission.missionId==='canyon') return '保持峡谷中线，先过环再挑战低空。';
  if (mission.missionId==='airdrop') return '按 V 看落点，绿色时投放，18 米内有靶心奖。';
  return success ? '航程已记录，拖动时间轴回看关键动作。' : '留意油门与风偏，提前规划下一次转弯。';
}

export function sortieReport(m, s, success, reason='', preview=false) {
  const spec = MISSION_CATALOG[m.missionId];
  const practice = TRAINING[m.training];
  const title = practice?.name || spec.name;
  const time = Math.round(m.elapsed);
  const land = s.landing;
  const grade = s.landingGrade;
  const hits = m.crateDistances.filter(d=>d<=DROP_RADIUS).length;
  const progress = m.missionId === 'airdrop' ? hits + '/3 箱命中' : m.training==='landing' ? '精准进近' : m.ringIndex + '/' + m.rings.length + ' 环';
  const rows = [];
  let total = 0;
  const add = (label,detail,value=null) => {
    if (value!==null) total+=value;
    rows.push({label,detail,pts:value===null?'—':(value>=0?'+':'')+value});
  };
  const result = {
    missionId:m.missionId,missionName:title,success,rows,practice:!!practice,
    title: title+' · '+(success ? '完成' : '未完成'),
    eyebrow:practice?'TRAINING  /  训练记录':success?'SORTIE COMPLETE':'SORTIE TERMINATED',
    reason:reason || (success ? (land ? '跑道 '+land.runway+' 已停稳 · 着陆 '+grade : progress) : s.crashReason || '航程中断'),
    tip:coaching(s,m,success), route:m.recorder.getRoute(), events:m.recorder.events,
    gates:m.rings.map(({x,z})=>({x,z})),isNewBest:false,
    bestScore:practice ? 0 : loadBestScores()[m.missionId]?.score || 0,
    totalScore:0,rank:'F',
  };
  if (!success) {
    add('用时', time+' s');
    add('任务进度',progress);
    add('机体',Math.round(100-s.damage)+'%');
    add('剩余燃油',Math.round(s.fuel)+'%');
    return result;
  }
  if (!practice) {
    add('航程', time+' s / PAR '+spec.parTime+' s',1250);
    add('时间奖励','提前 '+Math.max(0,spec.parTime-time)+' s', clamp((spec.parTime-time)*22,0,1400));
  } else add('训练用时', time+' s');
  if (m.missionId==='airdrop') {
    add('投放结果',progress);
    for (const c of m.crates) {
      const d = c.distance;
      add('补给箱 '+c.id, d==null?'尚未落地':d.toFixed(1)+' m'+(d<=BULLSEYE?' · 靶心':d<=DROP_RADIUS?' · 命中':' · 偏离'), cargoPoints(d));
    }
  } else if (m.training!=='landing') {
    const avg = a => a.reduce((sum,x)=>sum+x,0)/Math.max(1,a.length);
    add(m.missionId==='canyon'?'峡谷 ×'+avg(m.canyonMultipliers).toFixed(2):'航环',progress+' · 居中 '+Math.round(avg(m.ringAccuracies)*100)+'%',m.gateScore);
  }
  if (land && grade) {
    add('着陆 '+grade,land.sinkRate.toFixed(1)+' m/s · 坡度 '+land.bank.toFixed(1)+'°',{S:2200,A:1700,B:1200,C:750}[grade]);
    add('接地区','偏中线 '+land.offset.toFixed(1)+' m',s.touchdownZone?.points||0);
  }
  if (!practice) add('燃油',Math.round(s.fuel)+'%',Math.round(s.fuel)*16);
  if (s.damage>0) add('维修','损伤 '+Math.round(s.damage)+'%',-Math.round(s.damage*14));
  result.totalScore = total;
  result.rank = practice ? (grade || (m.training==='delivery' ? (m.crateDistances.some(d=>d<=BULLSEYE)?'S':'A') :
    m.ringAccuracies[0]>=0.85?'S':m.ringAccuracies[0]>=0.65?'A':'B')) :
    total>=7600 && grade!=='C' && s.damage<25?'S':total>=6000?'A':total>=4400?'B':'C';
  if (!practice && !preview) {
    const saved = saveBestScore(m.missionId,total,result.rank);
    result.isNewBest=saved.isNewBest;
    result.bestScore=saved.best.score;
  }
  return result;
}
