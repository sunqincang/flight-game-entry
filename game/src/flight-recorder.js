// Record compact samples and events for the debrief, never synthetic results.
export class FlightRecorder {
  constructor(interval = 0.25) {
    this.interval = interval;
    this.next = 0;
    this.samples = [];
    this.events = [];
  }
  record(state, time, force = false) {
    if (!force && time < this.next) return;
    this.next = time + this.interval;
    const {x,y,z} = state.position;
    this.samples.push({x,y,z,time,speed:state.speed,heading:state.heading,bank:state.bank});
  }
  mark(label,position,time,kind='gate') {
    this.events.push({label,x:position.x,z:position.z,time,kind});
  }
  getRoute() { return this.samples; }
}
