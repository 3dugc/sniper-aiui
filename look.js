// AbsoluteOrientationSensor supplies [x, y, z, w]. Extract only the twist
// about the upright world axis, so nodding does not shift the platform.
const bounded = value => Math.max(0, Math.min(1, value));

export class StreetLook {
  constructor() {
    // Keep both the station dial and the locomotive inside the first view.
    this.pan = .245;
    this.anchor = this.pan;
    this.target = this.pan;
    this.lastSwipe = 0;
  }

  recenter() {
    this.anchor = this.pan;
    this.target = this.pan;
    this.neutral = this.pose;
  }

  read(values) {
    if (!values || values.length !== 4) return;
    const [x, y, z, w] = values;
    if (!Number.isFinite(x + y + z + w) || x*x + y*y + z*z + w*w < .5) return;
    this.pose = [x, y, z, w];
    if (!this.neutral) { this.recenter(); return; }
    const [a, b, c, d] = this.neutral;
    const twist = z*d - w*c + y*a - x*b;
    const scalar = w*d + x*a + y*b + z*c;
    const yaw = 2 * Math.atan2(scalar < 0 ? -twist : twist, Math.abs(scalar));
    this.target = bounded(this.anchor - yaw * .83);
  }

  swipe(direction, now) {
    if (direction === this.lastDirection && now - this.lastSwipe < 150) return;
    this.lastSwipe = now;
    this.lastDirection = direction;
    this.target = bounded(this.target + direction * .14);
    this.anchor = this.target;
    this.neutral = this.pose;
  }

  update(dt) {
    this.pan += (this.target - this.pan) * (1 - Math.exp(-15 * dt));
    return this.pan;
  }

  start(page) {
    this.neutral = null;
    this.pose = null;
    this.anchor = this.pan;
    this.target = this.pan;
    try {
      if (typeof page.enableWorldAwareness === 'function') {
        page.enableWorldAwareness();
        this.usingWorld = true;
        this.sensor = page.orientationSensor;
      }
      if (!this.sensor && typeof AbsoluteOrientationSensor === 'function') {
        if (this.usingWorld) page.disableWorldAwareness();
        this.usingWorld = false;
        this.sensor = new AbsoluteOrientationSensor({frequency:30});
      }
      if (!this.sensor) return;
      const sensor = this.sensor;
      this.onRead = () => {
        if (this.sensor === sensor) this.read(sensor.quaternion);
      };
      this.onError = () => { this.neutral = null; this.pose = null; this.target = this.pan; };
      sensor.addEventListener('reading', this.onRead);
      sensor.addEventListener('error', this.onError);
      if (!this.usingWorld) sensor.start();
    } catch (error) { this.stop(page); }
  }

  stop(page) {
    const sensor = this.sensor;
    this.sensor = null;
    if (sensor && this.onRead) sensor.removeEventListener('reading', this.onRead);
    if (sensor && this.onError) sensor.removeEventListener('error', this.onError);
    try {
      if (this.usingWorld) page.disableWorldAwareness();
      else if (sensor) sensor.stop();
    } catch (error) { /* The host may have already removed the sensor. */ }
    this.usingWorld = false;
    this.pose = null;
    this.neutral = null;
  }
}
