import {drawFlightMap} from './route-map.js';
import {UNITS} from './config.js';

export class TraceReplay {
  constructor(canvas,seed) {
    this.canvas = canvas;
    this.seed = seed;
    this.slider = document.getElementById('trace');
    this.play = document.getElementById('trace-play');
    this.slider.oninput = () => { this.stop(); this.draw(); };
    this.play.onclick = () => {
      if (this.timer) return this.stop();
      if (+this.slider.value >= +this.slider.max) this.slider.value = 0;
      this.play.textContent = '暂停';
      this.timer = setInterval(() => {
        this.slider.value = +this.slider.value+1;
        this.draw();
        if (+this.slider.value >= +this.slider.max) this.stop();
      },90);
    };
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.play.textContent = '回放';
  }
  load(report) {
    this.stop();
    this.report = report;
    this.slider.max = Math.max(0,report.route.length-1);
    this.slider.value = this.slider.max;
    this.play.disabled = !Number(this.slider.max);
    this.draw();
  }
  draw() {
    const {route,gates,events} = this.report;
    const index = Number(this.slider.value);
    drawFlightMap(this.canvas,route,{gates,events,index,seed:this.seed});
    const p = route[index];
    if (!p) return;
    document.getElementById('trace-time').textContent = p.time.toFixed(1)+' s  ·  '+Math.round(p.speed*UNITS.MPS_TO_KNOTS)+' KT  ·  '+Math.round(p.y)+' m';
    document.getElementById('trace-event').textContent = events.filter(e=>e.time<=p.time).at(-1)?.label || '航程开始';
  }
}
