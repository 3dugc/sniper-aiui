<script setup>
import { loadStreet } from '../../renderer.js';
import { StreetLook } from '../../look.js';

const width = 480, height = 320;
const fallbackFrameMs = 1000 / 30;
const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? () => performance.now() : () => Date.now();
const p95 = sorted => sorted[Math.ceil(sorted.length * .95) - 1] || 0;
const ascending = (a,b) => a-b;

export default {
  data: { message:'正在打开雨后站台' },

  onLoad(query) {
    this.generation = 0;
    this.timer = null;
    this.look = new StreetLook();
    this.elapsed = 0;
    this.bench = query?.bench === 'pan' ? 'pan' : query?.bench === 'still' ? 'still' : '';
  },
  onReady() {
    this.ctx = wx.createCanvasContext('street');
    this.load();
  },
  async load() {
    if (this.loading) return;
    const generation = ++this.generation;
    this.loading = true;
    try {
      const street = await loadStreet();
      if (generation !== this.generation) { street.release(); return; }
      this.street = street;
      this.setData({message:''});
      this.start();
    } catch (error) {
      if (generation !== this.generation) return;
      console.log('[street-demo] load failed', String(error), String(error.stack || ''));
      this.setData({message:'街景未能打开，轻拍重试'});
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  },
  onShow() { this.showing = true; this.start(); },
  onHide() { this.showing = false; this.stop(); },
  onUnload() {
    this.showing = false;
    this.generation++;
    this.stop();
    if (this.street) this.street.release();
    this.street = null;
    this.ctx = null;
  },
  start() {
    if (!this.showing || !this.street || !this.ctx || this.timer !== null) return;
    if (!this.bench) this.look.start(this);
    this.previous = now();
    this.deadline = this.previous;
    this.windowStart = this.previous;
    this.lastFlush = null;
    this.samples = [];
    this.drawTimes = [];
    this.flushTimes = [];
    this.useRAF = typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function';
    this.renderNext = () => this.frame();
    this.frame();
  },
  stop() {
    if (this.timer !== null) {
      if (this.useRAF) cancelAnimationFrame(this.timer);
      else clearTimeout(this.timer);
    }
    this.timer = null;
    if (this.look) this.look.stop(this);
  },
  frame() {
    if (!this.showing || !this.street) return;
    const began = now();
    const dt = Math.max(0, (began - this.previous) / 1000);
    this.previous = began;
    this.elapsed += dt;
    let pan = this.look.update(Math.min(dt, .25));
    if (this.bench === 'pan') pan = .5 + .48 * Math.sin(this.elapsed * .48);
    else if (this.bench === 'still') pan = this.look.anchor;
    this.street.draw(this.ctx, width, height, pan, this.elapsed);
    const drawn = now();
    this.ctx.flush();
    const end = now();
    if (this.lastFlush !== null) this.samples.push(end - this.lastFlush);
    this.lastFlush = end;
    this.drawTimes.push(drawn - began);
    this.flushTimes.push(end - drawn);
    const windowMs = end - this.windowStart;
    if (windowMs >= 5000 && this.samples.length) {
      this.samples.sort(ascending);
      this.drawTimes.sort(ascending);
      this.flushTimes.sort(ascending);
      console.log('[street-demo] frames', this.bench || 'live', this.samples.length, 'ms', Math.round(windowMs),
        'p95', Math.round(p95(this.samples)), 'draw95', Math.round(p95(this.drawTimes)), 'flush95', Math.round(p95(this.flushTimes)),
        'pan', pan.toFixed(3), 'scene', this.elapsed.toFixed(1),
        'max', Math.round(this.samples[this.samples.length-1]), 'over100', this.samples.filter(gap => gap > 100).length);
      this.samples.length = 0;
      this.drawTimes.length = 0;
      this.flushTimes.length = 0;
      this.windowStart = end;
    }
    if (this.useRAF) {
      this.timer = requestAnimationFrame(this.renderNext);
    } else {
      this.deadline = Math.max(this.deadline + fallbackFrameMs, end);
      this.timer = setTimeout(this.renderNext, Math.max(1, this.deadline - now()));
    }
  },
  onKeyDown(event) {
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','GlobalHook'].includes(event.code)) event.preventDefault();
  },
  onKeyUp(event) {
    const code = event.code;
    if (!this.showing || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','GlobalHook'].includes(code)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (code === 'Enter' || code === 'GlobalHook') {
      if (!this.street && !this.loading) this.load();
      else if (code === 'Enter') this.look.recenter();
    } else this.look.swipe(code === 'ArrowLeft' || code === 'ArrowUp' ? -1 : 1, Date.now());
  }
};
</script>
<page>
  <view class="viewport">
    <canvas id="street" width="480" height="320" style="width:480px;height:320px;"></canvas>
    <text wx:if="{{message}}" class="message">{{message}}</text>
  </view>
</page>
<style>
.viewport { width:480px; height:352px; display:flex; align-items:center; justify-content:center; background-color:#000000; }
.message { position:absolute; color:#54f868; font-size:20px; }
</style>
