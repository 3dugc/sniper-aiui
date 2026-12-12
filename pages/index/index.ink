<script setup>
const entries = ['/pages/mission/index', '/pages/street/index'];
const navigationKeys = ['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export default {
  data: { error: '', focus: 0 },

  onShow() {
    this.opening = false;
    this.lastSwipe = 0;
    this.setData({ error: '' });
  },

  openEntry(index) {
    if (this.opening) return;
    this.opening = true;
    this.setData({ error: '', focus: index });
    wx.navigateTo({
      url: entries[index],
      fail: () => this.setData({ error: '页面未能打开，轻拍重试' }),
      complete: () => { this.opening = false; }
    });
  },

  openMissions() { this.openEntry(0); },
  openStreet() { this.openEntry(1); },

  onKeyDown(event) {
    if (navigationKeys.includes(event.code)) event.preventDefault();
  },

  onKeyUp(event) {
    if (!navigationKeys.includes(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'Enter') {
      this.openEntry(this.data.focus);
      return;
    }
    const now = Date.now();
    if (now - this.lastSwipe < 150) return;
    this.lastSwipe = now;
    this.setData({ focus: 1 - this.data.focus });
  }
};
</script>

<page>
  <view class="home">
    <text class="title">狙击手</text>
    <view class="{{focus === 0 ? 'entry selected' : 'entry'}}" bindtap="openMissions">
      <text class="entry-label">{{focus === 0 ? '›　两盏灯 · 任务来电' : '两盏灯 · 任务来电'}}</text>
    </view>
    <view class="{{focus === 1 ? 'entry selected' : 'entry'}}" bindtap="openStreet">
      <text class="entry-label">{{focus === 1 ? '›　雨后站台' : '雨后站台'}}</text>
    </view>
    <text class="hint">滑动选择　轻拍进入</text>
    <text ink:if="{{error}}" class="error">{{error}}</text>
  </view>
</page>

<style>
.home {
  width: 480px;
  height: 352px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: #000000;
}
.title { font-size: 26px; color: #00ff00; }
.entry {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 42px;
  padding: 0 18px;
  margin-top: 9px;
  width: 224px;
  box-sizing: border-box;
  border: 1px solid #00aa00;
  border-radius: 10px;
}
.entry.selected { border-color: #78ff89; background-color: #08210e; }
.entry-label { font-size: 16px; color: #00f700; }
.hint { margin-top: 10px; font-size: 14px; color: #25bd37; }
.error { margin-top: 10px; font-size: 14px; color: #00cc00; }
</style>
