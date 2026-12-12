<script setup>
export default {
  data: { error: '' },

  onShow() {
    this.opening = false;
    this.setData({ error: '' });
  },

  openStreet() {
    if (this.opening) return;
    this.opening = true;
    this.setData({ error: '' });
    wx.navigateTo({
      url: '/pages/street/index',
      fail: () => this.setData({ error: '街景未能打开，轻拍重试' }),
      complete: () => { this.opening = false; }
    });
  },

  onKeyDown(event) {
    if (event.code === 'Enter') event.preventDefault();
  },

  onKeyUp(event) {
    if (event.code !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) this.openStreet();
  }
};
</script>

<page>
  <view class="home">
    <text class="title">狙击手</text>
    <text class="subtitle">深圳黑客松</text>
    <view class="entry" bindtap="openStreet">
      <text class="entry-label">雨后站台 · 轻拍进入</text>
    </view>
    <text wx:if="{{error}}" class="error">{{error}}</text>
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
.title { font-size: 26px; color: #48ff62; }
.subtitle { margin-top: 8px; font-size: 14px; color: #279839; }
.entry {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 42px;
  padding: 0 18px;
  margin-top: 24px;
  border: 1px solid #2caa3f;
  border-radius: 10px;
}
.entry-label { font-size: 16px; color: #4df764; }
.error { margin-top: 10px; font-size: 14px; color: #42cc55; }
</style>
