<script setup>
  import configuration from '../../lib/night-line/configuration.js';
  import { createNightLineClient } from '../../lib/night-line/client.js';

  const positions = { left: '左侧', center: '中间', right: '右侧' };
  const callActions = new Set(['answer', 'later', 'redial', 'confirm', 'hangup']);
  const button = (key, label) => ({ key, label });
  const scopeWidth = 444;
  const scopeHeight = 119;
  const connectionHints = {
    MICROPHONE: '请允许麦克风权限后重连。',
    UNSUPPORTED: '请检查眼镜的 Ink 语音支持。',
    AUDIO: '音频未启动，轻拍重连。',
    MEDIA: '声网连接中断，请检查眼镜网络。',
    TIMEOUT: '接通超时，轻拍重连。',
    BACKEND: '任务服务未连接，检查网络后重连。',
    AGENT: '联络员未上线，轻拍重连。',
  };

  function wrap(text, limit = 4) {
    const chars = Array.from(text || '');
    const lines = [];
    while (chars.length && lines.length < limit) {
      let length = 23;
      if (/[，。！？；、]/.test(chars[length] || '')) length++;
      lines.push(chars.splice(0, length).join(''));
    }
    if (chars.length) lines[lines.length - 1] += '…';
    return lines;
  }

  function line(ctx, x, y, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function paintScope(ctx, slot, locked) {
    const center = scopeWidth / 2;
    const mid = 54;
    ctx.clearRect(0, 0, scopeWidth, scopeHeight);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, scopeWidth, scopeHeight);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#317a38';
    ctx.strokeRect(1, 1, scopeWidth - 2, scopeHeight - 2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, mid, 48, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#102314';
    ctx.fillRect(center - 48, mid - 48, 96, 96);
    ctx.fillStyle = '#244829';
    for (const offset of [-36, 24]) ctx.fillRect(center + offset, mid - 29, 12, 58);
    ctx.strokeStyle = '#56ae62';
    line(ctx, center - 48, mid + 30, center + 48, mid + 30);
    ctx.fillStyle = '#b5ffbe';
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(slot.symbol || '◇', center, mid + 9);
    ctx.restore();
    ctx.lineWidth = locked ? 3 : 1;
    ctx.strokeStyle = locked ? '#b5ffbe' : '#72da81';
    ctx.beginPath();
    ctx.arc(center, mid, 48, 0, Math.PI * 2);
    ctx.stroke();
    line(ctx, center - 26, mid, center - 15, mid);
    line(ctx, center + 15, mid, center + 26, mid);
    line(ctx, center, mid - 27, center, mid - 16);
    line(ctx, center, mid + 16, center, mid + 27);
    // Cropped locator marks are gameplay pane labels, not weapon markings.
    ctx.fillStyle = '#76ca81';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(positions[slot.id] || '', center - 112, mid + 4);
    ctx.fillText(locked ? '已锁定' : '取景中', center + 112, mid + 4);
    ctx.flush();
  }

  export default {
    data: {
      title: '两盏灯', step: '', phase: 'home', status: '夜线调度', lines: ['正在请求任务来电。'],
      actions: [button('begin', '重试')], focus: 'begin', notice: '', busy: false,
      caption: '', scopeLabel: '', scopeAction: '锁定', scopeHint: '',
    },

    onLoad() {
      this.client = createNightLineClient(configuration, { campaign: 'sniper' });
      this.hidden = false;
      this.unloaded = false;
      this.lastInput = 0;
      this.lastMappedInput = 0;
    },

    onReady() {
      if (!this.state && !this.pending) void this.run(() => this.client.create());
    },

    onShow() {
      this.hidden = false;
      if (this.state?.phase === 'connected' && !this.voice) this.startVoice();
      if (this.state?.phase === 'ringing') this.scheduleExpiry();
      if (this.state?.phase === 'playing') this.updateScope();
    },

    onHide() {
      this.suspend();
    },

    onUnload() {
      this.unloaded = true;
      this.suspend();
    },

    suspend() {
      this.hidden = true;
      clearTimeout(this.contact);
      clearTimeout(this.scopeTimer);
      clearTimeout(this.ringTimer);
      this.releaseVoice();
      this.lockedTarget = null;
    },

    patch(fields) {
      if (!this.unloaded) this.setData(fields);
    },

    releaseVoice() {
      this.client?.stopBriefing();
      const voice = this.voice;
      this.voice = null;
      this.micEnabled = false;
      this.heardCall = null;
      if (!voice) return;
      this.voiceStop = voice.stop().catch(() => {});
    },

    scheduleExpiry() {
      clearTimeout(this.ringTimer);
      const ring = this.state?.call?.id;
      const delay = Math.max(300, (this.state?.call?.expiresAt || Date.now()) - Date.now() + 120);
      this.ringTimer = setTimeout(() => {
        if (!this.hidden && this.state?.phase === 'ringing' && this.state.call?.id === ring) {
          if (this.pending) this.scheduleExpiry();
          else void this.refresh();
        }
      }, delay);
    },

    applyState(state) {
      if (this.unloaded) return;
      const previous = this.state;
      this.state = state;
      clearTimeout(this.ringTimer);
      if (previous?.phase === 'ringing' && state.phase !== 'ringing') this.client.stopBriefing();
      const sameCall = previous?.phase === 'connected' && previous.call?.id === state.call?.id;
      if (previous?.phase === 'connected' && (state.phase !== 'connected' || !sameCall)) this.releaseVoice();
      if (state.phase !== 'connected') this.patch({ caption: '' });
      if (state.phase === 'ringing') {
        if (previous?.phase !== 'ringing' || previous.call?.id !== state.call?.id) {
          if (!this.hidden) void this.client.ring().catch(() => {});
        }
        if (!this.hidden) this.scheduleExpiry();
      }
      if (state.phase === 'connected' && !sameCall) {
        this.heardCall = null;
        this.voiceState = 'connecting';
        this.patch({ caption: '' });
      }
      if (state.phase === 'playing' && (previous?.phase !== 'playing' || previous.missionNumber !== state.missionNumber)) {
        this.slotIndex = Math.floor(state.challenge.options.length / 2);
        this.lockedTarget = null;
      }
      this.render(previous?.phase !== state.phase);
      if (state.phase === 'connected' && !sameCall && !this.hidden) void this.startVoice();
    },

    render(resetFocus = false) {
      const state = this.state;
      if (!state) return;
      let title = '';
      let status = '';
      let lines = [];
      let actions = [];
      let notice = '';
      const { phase } = state;
      if (phase === 'ringing') {
        title = '组织来电';
        status = state.call?.caller || '组织联络台';
        lines = ['轻拍接听，听完简报可开麦追问。'];
        actions = [button('answer', '接听'), button('later', '稍后')];
      } else if (phase === 'missed') {
        title = '未接来电';
        lines = ['原任务仍可回拨。'];
        actions = [button('redial', '回拨')];
      } else if (phase === 'connected') {
        const heard = this.heardCall === state.call?.id;
        title = '组织联络台';
        if (heard) {
          status = this.micEnabled ? '声网通话中 · 已开麦' : '声网通话中 · 已静音';
          lines = wrap(state.briefing?.text);
          actions = [button('mic', this.micEnabled ? '关麦' : '开麦'), button('confirm', '开始游戏'), button('replay', '重听')];
          if (this.micEnabled) notice = '可问「完成后找什么？」或说「收到」开始';
        } else if (this.voiceState === 'unavailable') {
          status = '通话中断';
          lines = [connectionHints[this.voiceError] || '没有收到简报语音，轻拍重连。'];
          actions = [button('reconnect', '重连')];
        } else {
          status = '正在接通声网';
          lines = ['首次接听请允许麦克风权限。', '接通后默认静音，轻拍开麦。'];
        }
        actions.push(button('hangup', '挂断'));
      } else if (phase === 'playing') {
        title = state.briefing?.title || '虚构狙击关';
        status = state.briefing?.summary || state.challenge.prompt;
        lines = [];
        notice = state.feedback || '';
      } else if (phase === 'report') {
        title = state.intel?.title || '情报到手';
        status = state.intel?.code ? '情报代号 · ' + state.intel.code : '关卡完成';
        lines = wrap(state.intel?.text);
        actions = [button('next', state.missionNumber < state.missionCount ? '等下一通电话' : '确认情报')];
      } else {
        title = '任务完成';
        status = state.feedback || '线路已关闭';
        lines = wrap(state.intel?.text);
        actions = [button('restart', '重新开始')];
      }
      const focus = !resetFocus && actions.some(({ key }) => key === this.data.focus) ? this.data.focus : actions[0]?.key || '';
      this.patch({ phase, title, status, step: `任务 ${state.missionNumber}/${state.missionCount}`, lines, actions, focus, notice });
      if (phase === 'playing') this.updateScope();
    },

    async startVoice() {
      const active = this.state;
      const callId = active?.call?.id;
      if (!callId || this.voice || this.hidden || this.unloaded) return;
      this.heardCall = null;
      this.micEnabled = false;
      this.patch({ caption: '' });
      this.voiceState = 'connecting';
      this.render(true);
      await this.voiceStop;
      if (this.state?.phase !== 'connected' || this.state.call?.id !== callId || this.voice || this.hidden || this.unloaded) return;
      this.spoken = new Set();
      let voice = this.voice;
      try {
        voice = this.client.openVoice({
          gameId: active.id, callId,
          onVoiceState: (status, error) => {
            if (this.voice !== voice || this.hidden || this.unloaded) return;
            if (this.voiceState === status) return;
            this.voiceState = status;
            if (status === 'live') this.heardCall = callId;
            if (status === 'unavailable') {
              this.voiceError = error?.code;
              this.releaseVoice();
              this.patch({ caption: '' });
            }
            this.render(true);
          },
          onCaption: (items, source) => {
            if (this.voice !== voice || this.hidden) return;
            const latest = items[items.length - 1];
            if (latest?.text && latest.text !== active.briefing?.text && this.heardCall === callId) {
              const speaker = latest.role === 'user' ? '你' : '联络员';
              this.patch({ caption: speaker + '　' + Array.from(latest.text).slice(0, 28).join('') });
            }
            if (this.heardCall !== callId) return;
            for (const item of items) {
              if (item.role !== 'user' || !item.id || this.spoken.has(item.id)) continue;
              if (source !== 'history' && item.status !== 'final') continue;
              this.spoken.add(item.id);
              if (this.pending || !this.micEnabled || item.interrupted) continue;
              const phrase = item.text?.replace(/[\s，。！、？；,.!?]/g, '');
              if (phrase === '收到') { void this.send('confirm'); break; }
              if (phrase === '再说一遍') { void this.replay(); break; }
            }
          },
        });
        this.voice = voice;
        await voice.start();
      } catch (error) {
        if (this.voice === voice && this.state?.phase === 'connected' && this.state.call?.id === callId && !this.hidden && !this.unloaded) {
          this.voiceError = error?.code;
          this.releaseVoice();
          this.voiceState = 'unavailable';
          this.render(true);
        }
      }
    },

    async replay() {
      const voice = this.voice;
      if (!voice) return;
      this.patch({ caption: '', notice: '正在重听简报…' });
      try {
        await voice.replay();
        if (this.voice === voice) this.render();
      } catch {
        if (this.voice === voice) this.patch({ notice: '重听失败，可再试一次。' });
      }
    },

    toggleMic() {
      if (!this.voice || this.heardCall !== this.state?.call?.id) return;
      this.micEnabled = !this.micEnabled;
      this.voice.setMicEnabled(this.micEnabled);
      this.render();
    },

    async run(work) {
      if (this.pending || this.unloaded) return;
      this.pending = true;
      this.patch({ busy: true, notice: '' });
      try { this.applyState(await work()); }
      catch (error) {
        if (error?.status === 404) {
          this.releaseVoice();
          this.state = null;
          this.patch({ phase: 'home', title: '任务线路', status: '', step: '', caption: '',
            lines: ['任务记录已过期。'], actions: [button('begin', '重新进入')], focus: 'begin' });
        } else {
          const notice = error?.status === 401 ? '任务凭证失效，请更新安装包。' : '线路未响应，请检查连接后重试。';
          this.patch(this.state ? { notice } : { notice, lines: ['任务服务连接失败。'] });
          if (!this.hidden && this.state?.phase === 'ringing') this.scheduleExpiry();
        }
      } finally {
        this.pending = false;
        this.patch({ busy: false });
      }
    },

    refresh() { if (this.state) return this.run(() => this.client.read(this.state.id)); },

    send(type) {
      const state = this.state;
      if (!state) return;
      if (type === 'confirm' && this.heardCall !== state.call?.id) return;
      const input = { type };
      if (callActions.has(type)) input.callId = state.call?.id;
      if (type === 'fire') Object.assign(input, {
        optionId: this.lockedTarget, step: state.challenge.step,
      });
      if (type === 'fire' || type === 'next' || type === 'restart') Object.assign(input, {
        missionId: state.missionId, missionNumber: state.missionNumber,
      });
      if (type === 'fire') {
        this.lockedTarget = null;
        this.updateScope();
      }
      return this.run(async () => {
        try {
          return await this.client.act(state.id, input);
        } catch (error) {
          // An action can reach the service before the glasses lose its response.
          if (error?.status && error.status !== 409) throw error;
          const current = await this.client.read(state.id);
          if (current.phase === state.phase && current.missionId === state.missionId) throw error;
          return current;
        }
      });
    },

    deferScope() {
      clearTimeout(this.scopeTimer);
      this.scopeTimer = setTimeout(() => {
        if (this.hidden || this.unloaded || this.state?.phase !== 'playing') return;
        const slot = this.state.challenge.options[this.slotIndex];
        if (!slot) return;
        try {
          this.scope ||= wx.createCanvasContext('mission-scope');
          paintScope(this.scope, slot, this.lockedTarget === slot.id);
        } catch { this.scope = null; }
      }, 40);
    },

    updateScope() {
      const slot = this.state.challenge.options[this.slotIndex];
      if (!slot) return;
      const locked = this.lockedTarget === slot.id;
      this.patch({
        scopeLabel: `${this.state.challenge.prompt} · ${positions[slot.id]} · 记号 ${slot.symbol}`,
        scopeAction: locked ? '开火' : '锁定',
        scopeHint: locked ? '轻拍开火　滑动解除锁定' : '滑动换窗口　轻拍锁定',
      });
      this.deferScope();
    },

    move(delta) {
      if (this.pending) return;
      if (this.state?.phase === 'playing') {
        const index = this.slotIndex + delta;
        if (index < 0 || index >= this.state.challenge.options.length) return;
        this.slotIndex = index;
        this.lockedTarget = null;
        this.updateScope();
        return;
      }
      const actions = this.data.actions;
      if (!actions.length) return;
      const index = actions.findIndex(({ key }) => key === this.data.focus);
      this.patch({ focus: actions[(index + delta + actions.length) % actions.length].key });
    },

    activate(key) {
      if (this.pending || this.hidden || this.unloaded) return;
      const now = Date.now();
      if (now - this.lastInput < 280) return;
      this.lastInput = now;
      if (this.state?.phase === 'playing') {
        const slot = this.state.challenge.options[this.slotIndex];
        if (!slot) return;
        if (this.lockedTarget === slot.id) void this.send('fire');
        else { this.lockedTarget = slot.id; this.updateScope(); }
        return;
      }
      if (!this.data.actions.some((action) => action.key === key)) return;
      if (key === 'begin') void this.run(() => this.client.create());
      else if (key === 'replay') void this.replay();
      else if (key === 'mic') this.toggleMic();
      else if (key === 'reconnect') { this.releaseVoice(); void this.startVoice(); }
      else void this.send(key);
    },

    onKeyDown(event) {
      if (['Enter', 'GlobalHook', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code) || (
        event.code === 'Backspace' && this.state?.phase === 'connected'
      )) event.preventDefault();
      if (event.code !== 'GlobalHook') clearTimeout(this.contact);
    },

    onKeyUp(event) {
      if (this.hidden || this.unloaded || event.repeat) return;
      const code = event.code;
      const delta = ['ArrowLeft', 'ArrowUp'].includes(code) ? -1 : ['ArrowRight', 'ArrowDown'].includes(code) ? 1 : 0;
      if (code === 'Backspace' && this.state?.phase === 'connected') {
        event.preventDefault();
        void this.send('hangup');
      } else if (delta || code === 'Enter' || code === 'GlobalHook') {
        event.preventDefault();
        clearTimeout(this.contact);
        const now = Date.now();
        if (code === 'GlobalHook') {
          if (!this.semanticTap && now - this.lastMappedInput > 350) this.contact = setTimeout(() => this.activate(this.data.focus), 330);
        } else {
          if (code === 'Enter') this.semanticTap = true;
          // Some glasses emit Right, Right, Down for a single forward swipe.
          if (delta && delta === this.lastDirection && now - this.lastMappedInput < 150) return;
          this.lastMappedInput = now;
          this.lastDirection = delta;
          if (delta) this.move(delta);
          else this.activate(this.data.focus);
        }
      }
    },

    tap(event) { this.activate(event.currentTarget?.dataset?.key || this.data.focus); },
    tapScope() { this.activate('scope'); },
    tapLeft() { if (this.state?.phase === 'playing') this.move(-1); },
    tapRight() { if (this.state?.phase === 'playing') this.move(1); },
  };
</script>

<page>
  <view class="screen">
    <view class="header"><text class="brand">狙击手</text><text class="step">{{step}}</text></view>
    <view class="body">
      <text class="status">{{status}}</text>
      <text class="title">{{title}}</text>
      <text ink:for="{{lines}}" class="line">{{item}}</text>
      <view class="{{phase === 'playing' ? 'scope' : 'scope inactive'}}">
        <canvas id="mission-scope" width="444" height="119" style="width:444px;height:119px;"></canvas>
        <text class="scope-label">{{scopeLabel}}</text>
        <view class="controls">
          <view class="button" catchtap="tapLeft"><text>〈 左移</text></view>
          <view class="button selected" catchtap="tapScope"><text>{{scopeAction}}</text></view>
          <view class="button" catchtap="tapRight"><text>右移 〉</text></view>
        </view>
      </view>
      <text ink:if="{{caption}}" class="caption">{{caption}}</text>
      <text ink:if="{{notice}}" class="notice">{{notice}}</text>
    </view>
    <view class="footer">
      <view class="controls">
        <view ink:for="{{actions}}" class="{{focus === item.key ? 'button selected' : 'button'}}" data-key="{{item.key}}" catchtap="tap">
          <text>{{focus === item.key ? '› ' : ''}}{{item.label}}</text>
        </view>
      </view>
      <text class="hint">{{busy ? '正在处理…' : phase === 'playing' ? scopeHint : '滑动选择　轻拍确认'}}</text>
    </view>
  </view>
</page>

<style>
  .screen { width:100%; height:100vh; flex-direction:column; padding:7px 16px; box-sizing:border-box; background-color:#000000; color:#b5ffbe; }
  .header { flex-direction:row; align-items:center; height:27px; border-bottom-width:1px; border-color:#317a38; flex-shrink:0; }
  .brand { font-size:16px; flex:1; }
  .step, .status, .caption, .notice, .hint { font-size:13px; line-height:18px; color:#8cdb96; }
  .body { flex:1; min-height:0; justify-content:center; }
  .title { font-size:24px; line-height:29px; margin:2px 0 4px; }
  .line { width:100%; font-size:16px; line-height:22px; }
  .scope { flex-direction:column; align-items:center; }
  .scope.inactive { display:none; }
  .scope-label { font-size:15px; line-height:22px; }
  .controls { flex-direction:row; flex-wrap:wrap; justify-content:center; gap:8px; }
  .button { border-width:1px; border-color:#326939; padding:2px 8px; font-size:15px; }
  .selected { border-color:#9df9a8; background-color:#103613; }
  .caption, .notice { margin-top:3px; }
  .footer { width:100%; flex-shrink:0; }
  .hint { text-align:right; }
</style>
