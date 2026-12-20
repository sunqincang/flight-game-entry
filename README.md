# 金色航线 · Golden Runway

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/sunqincang/flight-game-entry/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/sunqincang/flight-game-entry/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

黄昏群岛间的螺旋桨邮机飞行游戏，为 make.fun [Best Flight Game](https://make.fun/bounty/best-flight-game-20261219-1200) 赏金而作。

驾驶邮机 GR-036，在金色黄昏里完成三项邮航任务：

- **群岛邮环** — 依次穿过 8 个金色航环，越靠近环心分越高，连环命中攒 COMBO（14 秒不穿环倍率清零，HUD 有计时条；居中 85% 以上触发 PERFECT 飘分），最后对准 36 号跑道着陆。
- **灯塔空投** — 飞抵灯塔岛，按预测落点标记投放 3 箱降落伞补给，18 米内命中靶心另有奖励。
- **琥珀峡谷** — 低空穿行分层岩壁峡谷，贴水越低倍率越高（最高 ×2.8），擦壁会累积损伤。

飞行模型讲究油门与转弯纪律：坡度越大失速越快，超速先警告再伤机体，燃油耗尽只能滑翔迫降；着陆按下降率、坡度、对准误差与接地点综合评级（S/A/B/C），PAPI 灯实时指示下滑道。HUD 含罗盘带、空速/高度带、人工地平仪、油门/燃油/机体条、风偏修正的 LEAD 瞄准点与风况遥测。全部音效由 WebAudio 程序化合成，世界由种子确定性生成（同一种子同一片群岛）。

另有三项专项训练（起飞与首环 / 灯塔投放 / 精准着陆，不计正式纪录）、座舱视角（C 键切换，带仪表罩与双表盘）、空投观察镜头（V 键）、结算航迹回放（拖动时间轴复盘关键动作并给出针对性教练提示）、三档画质（流畅/均衡/精细）与失焦自动暂停。错过航环会报出偏高/偏低/偏左/偏右与修正方向，峡谷翼尖擦壁先警告扣损伤、深入岩壁才坠毁。

## 操作

- `W/↑` 推杆低头 · `S/↓` 拉杆抬头（真实杆感，可在标题屏反转）· `A/D` 或 `←/→` 滚转
- `Shift/R` 加油门 · `Ctrl/F` 减油门 · `0-9` 快设油门
- `Space` 空投 / 地面刹车 · `C` 追尾/座舱视角 · `M` 静音 · `P`/`Esc` 暂停 · `Enter` 确认
- 可选鼠标辅助转向（标题屏勾选）

## 运行

纯静态、无网络请求：任意静态服务器托管 `game/` 即可在桌面 Chrome 游玩。

```bash
node serve.ts        # 本地服务 game/ 并打开 http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # 生成参赛 dossier
```

## 结构

- `game/index.html` + `game/style.css` — 页面与界面样式
- `game/src/` — 一文件一职责：`config` 调参、`flight-model` 飞行动力学、`terrain`/`terrain-height` 世界地形与高度真值、`atmosphere` 天空与海面、`airfield` 机场、`aircraft` 飞机、`hud`/`cockpit` 仪表与座舱、`missions`/`routes`/`score` 任务航线与评分、`mission-meshes` 任务渲染物件、`camera-rig` 相机、`input` 输入、`audio` 合成音效、`replay`/`route-map`/`flight-recorder` 航迹回放、`shots` 截图摆拍
- `game/vendor/three.min.js` — vendored Three.js（UMD 构建）
- `screenshots/` — 游戏真实渲染截图（01 为封面）
- `main.ts` + `vendor/makefun-game.ts` — make.fun 参赛交付程序

## 许可

MIT，见 [LICENSE](LICENSE)。
