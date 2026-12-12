import { createNightLineClient } from './shared-client.js';

const rehearseBriefing = '夜线呼叫。代号乌鸦篡改了诊室和居民楼的轮供记录。认准羽形记号。完成任务后读取调度底稿。听清后请说，收到。';
const client = createNightLineClient({ backendURL: location.origin }, { campaign: 'sniper' });
const actionNames = ['answer', 'claim', 'retry', 'replay', 'hangup', 'reset', 'rehearse', 'trigger', 'advance'];
const laneNames = { left: '左侧', center: '中央', right: '右侧' };
const lanes = Object.keys(laneNames);

const view = Object.fromEntries([
  ['call', 'call'], ['network', 'network'], ['title', 'call-title'], ['detail', 'call-detail'],
  ['briefingPanel', 'briefing-panel'], ['briefing', 'briefing'], ['notice', 'notice'],
  ['log', 'log'], ['talk', 'talk'], ['micStatus', 'mic-status'], ['mic', 'mic'],
  ['scopePreview', 'scope-preview'], ['scopeSymbol', 'scope-symbol'], ['scopeLocation', 'scope-location'],
  ['scopeFeedback', 'scope-feedback'], ['intelCode', 'intel-code'], ['intelTitle', 'intel-title'], ['intelText', 'intel-text'],
  ...['chapter', 'dial', 'scope', 'intel', ...actionNames].map((id) => [id, id]),
].map(([key, id]) => [key, document.getElementById(id)]));
const zoneButtons = Object.fromEntries(lanes.map((id) => [id, document.getElementById('zone-' + id)]));

const screens = {
  idle: ['组织来电', '接听联络员的任务简报。', '声网 · 实时语音', ['answer', 'rehearse']],
  connecting: ['正在接通', '正在建立声网语音会话。', '声网 · 连接中', ['hangup']],
  connected: ['电话已接通', '可以开麦追问，正在等待联络员的语音。', '声网 · 等待语音', ['hangup']],
  live: ['通话中', '简报已送达，可以追问或开始游戏。', '声网 · 实时通话', ['claim', 'replay', 'hangup']],
  error: ['通话没有接通', '', '声网 · 连接失败', ['retry', 'rehearse']],
  local: ['本地演练', '使用浏览器朗读同一段任务简报。', '本地 · 浏览器朗读', ['claim', 'replay', 'hangup']],
  playing: ['开始游戏', '滑动或用方向键取景。轻拍锁定，再轻拍开火。', '任务进行中', ['trigger']],
  report: ['情报到手', '', '任务完成', ['advance']],
  finished: ['任务完成', '两份情报均已归档。', '通话已结束', ['reset']],
  rehearsed: ['演练完成', '已试听这通任务电话。', '本地 · 演练结束', ['reset']],
  ended: ['通话已结束', '', '会话 · 已结束', ['reset']],
};

let screen = 'idle';
let attempt = 0;
let voice;
let game;
let briefing = '';
let speechJob;
let micEnabled = false;
let micChanging = false;
let replaying = false;
let pending = false;
let selection = 'center';
let locked = false;
let swipeStart = null;
let voiceStopping;

function updateMicrophone() {
  view.talk.hidden = screen !== 'live' && screen !== 'connected';
  view.mic.disabled = micChanging || pending;
  view.mic.setAttribute('aria-pressed', String(micEnabled));
  view.mic.textContent = micEnabled ? '关麦' : '开麦';
  view.micStatus.textContent = micChanging ? '正在切换…' : micEnabled ? '麦克风已打开，可以说话' : '麦克风已关闭';
}

function show(next) {
  const activeElement = document.activeElement;
  screen = next;
  view.call.dataset.mode = next;
  const [title, detail, network, visible] = screens[next];
  view.title.textContent = next === 'playing' ? game.briefing.title : title;
  const message = next === 'report' ? game.feedback : detail;
  view.detail.textContent = message;
  view.detail.hidden = !message;
  view.network.textContent = network;
  view.notice.hidden = true;
  view.dial.hidden = ['playing', 'report', 'finished'].includes(next);
  view.scope.hidden = next !== 'playing';
  view.intel.hidden = !['report', 'finished'].includes(next) || !game?.intel;
  for (const key of actionNames) {
    view[key].hidden = !visible.includes(key);
  }
  view.claim.textContent = next === 'local' ? '结束演练' : '开始游戏';
  view.reset.textContent = next === 'finished' ? '再玩一次' : '返回来电';
  updateControls();
  if (view.call.contains(activeElement) && (activeElement.hidden ||
      (activeElement === view.mic && view.talk.hidden) || (view.scope.hidden && view.scope.contains(activeElement)))) {
    view[visible[0]]?.focus();
  }
}

function updateControls() {
  for (const key of actionNames) view[key].disabled = pending || (key === 'replay' && replaying);
  for (const lane of lanes) zoneButtons[lane].disabled = pending;
  updateMicrophone();
}

function record(message, kind = 'event') {
  const entry = document.createElement('li');
  const time = document.createElement('time');
  const now = new Date();
  time.dateTime = now.toISOString();
  time.textContent = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(now);
  const content = document.createElement('span');
  content.textContent = message;
  entry.dataset.kind = kind;
  entry.append(time, content);
  view.log.append(entry);
  view.log.scrollTop = view.log.scrollHeight;
  if (kind === 'error') {
    view.notice.textContent = message;
    view.notice.hidden = false;
  }
}

function setBriefing(text = '') {
  view.briefingPanel.hidden = !text;
  if (view.briefing.textContent !== text || screen === 'local') view.briefingPanel.open = screen === 'local';
  view.briefing.textContent = text;
}

function updateChapter() {
  view.chapter.textContent = `第 ${game?.missionNumber || 1} / ${game?.missionCount || 2} 关`;
}

function renderScope() {
  const marker = game.challenge.options.find(({ id }) => id === selection);
  if (!marker) return;
  view.scopeSymbol.textContent = marker.symbol;
  view.scopeLocation.textContent = `${game.challenge.prompt} · ${laneNames[selection]} · 记号 ${marker.symbol}`;
  view.scopePreview.dataset.locked = String(locked);
  view.scopeFeedback.textContent = locked ? '已锁定所选记号。' : game.feedback || game.briefing.summary;
  view.trigger.textContent = locked ? '开火' : '锁定';
  for (const lane of lanes) zoneButtons[lane].setAttribute('aria-pressed', String(lane === selection));
}

function selectLane(next) {
  if (screen !== 'playing' || pending || !lanes.includes(next) || selection === next) return;
  selection = next;
  locked = false;
  renderScope();
}

function moveLane(direction) {
  const index = Math.max(0, Math.min(lanes.length - 1, lanes.indexOf(selection) + direction));
  selectLane(lanes[index]);
}

function applyGame(state) {
  const previous = game;
  game = state;
  updateChapter();
  if (state.phase === 'playing') {
    if (previous?.missionId !== state.missionId || screen !== 'playing') selection = 'center';
    locked = false;
    show('playing');
    renderScope();
  } else if (state.phase === 'report' || state.phase === 'finished') {
    view.intelCode.textContent = state.intel?.code ? `情报代号 ${state.intel.code}` : '';
    view.intelTitle.textContent = state.intel?.title || '';
    view.intelText.textContent = state.intel?.text || '';
    view.advance.textContent = state.missionNumber < state.missionCount ? '等下一通电话' : '确认情报';
    show(state.phase);
  } else {
    briefing = '';
    setBriefing();
    show('idle');
    if (state.phase === 'ringing' && previous?.missionId !== state.missionId) {
      record(`第 ${state.missionNumber} 关来电，等待接听。`);
      void client.ring().catch(() => {});
    }
  }
}

function stopSpeech() {
  if (!speechJob) return;
  speechJob = undefined;
  speechSynthesis.cancel();
}

function stopVoice() {
  client.stopBriefing();
  const activeVoice = voice;
  voice = undefined;
  micEnabled = false;
  micChanging = false;
  replaying = false;
  updateMicrophone();
  if (activeVoice) voiceStopping = activeVoice.stop().catch(() => {});
}

function fail(current, message) {
  if (current !== attempt) return;
  attempt++;
  stopVoice();
  show('error');
  setBriefing();
  record(message, 'error');
}

async function answer() {
  if (pending || !['idle', 'error'].includes(screen)) return;
  const current = ++attempt;
  const alreadyRinging = game?.phase === 'ringing';
  stopVoice();
  stopSpeech();
  briefing = '';
  setBriefing();
  show('connecting');
  record('玩家选择接听。');
  if (!alreadyRinging) void client.ring().catch(() => {});
  try {
    let incoming = game ? await client.read(game.id) : await client.create();
    if (current !== attempt) return;
    game = incoming;
    updateChapter();
    if (incoming.phase === 'missed') {
      incoming = await client.act(incoming.id, { type: 'redial', callId: incoming.call.id });
      if (current !== attempt) return;
      game = incoming;
    }
    if (['playing', 'report', 'finished'].includes(incoming.phase)) {
      setBriefing(incoming.briefing?.text || '');
      applyGame(incoming);
      return;
    }
    const connected = await client.act(incoming.id, { type: 'answer', callId: incoming.call.id });
    if (current !== attempt) return;
    if (connected.phase !== 'connected' || !connected.briefing?.text || !connected.call?.id) {
      throw new Error('Missing briefing');
    }
    game = connected;
    briefing = connected.briefing.text;
    record('已接听，正在等待声网播报。');
    await voiceStopping;
    if (current !== attempt) return;
    voice = client.openVoice({
      gameId: connected.id,
      callId: connected.call.id,
      onVoiceState(status, error) {
        if (current !== attempt) return;
        if (status === 'live') {
          if (screen === 'live') return;
          show('live');
          setBriefing(briefing);
          record('声网简报音频已到达浏览器。');
        } else if (status === 'connected') {
          if (screen === 'live' || screen === 'connected') return;
          show('connected');
          record('声网调度员已加入频道。');
        } else if (status === 'unavailable') {
          const connection = error?.message === 'RTC_JOIN_TIMEOUT' || error?.code === 'NETWORK_ERROR';
          fail(current, connection ? '声网 RTC 未能加入频道，可尝试重拨。' : '声网音频未返回，可尝试重拨。');
        }
      },
    });
    await voice.start();
  } catch (error) {
    if (current === attempt && error?.status === 404) game = undefined;
    fail(current, error?.status === 401 ? '通话服务拒绝了本机请求。' : '通话服务请求失败，可尝试重拨。');
  }
}

async function toggleMicrophone() {
  if (!['live', 'connected'].includes(screen) || !voice || view.mic.disabled) return;
  const current = attempt;
  const enable = !micEnabled;
  view.notice.hidden = true;
  micChanging = true;
  updateMicrophone();
  try {
    await voice.setMicEnabled(enable);
    if (current !== attempt) return;
    micEnabled = enable;
    record(enable ? '麦克风已打开。' : '麦克风已关闭。');
  } catch (error) {
    if (current !== attempt) return;
    const denied = error?.code === 'PERMISSION_DENIED' || error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError';
    record(denied ? '麦克风权限未开启，请检查浏览器权限后重试。' : '麦克风切换失败，请重试。', 'error');
  } finally {
    if (current === attempt) {
      micChanging = false;
      updateMicrophone();
    }
  }
}

function speakLocal() {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    record('此浏览器无法朗读，请阅读任务简报。', 'error');
    return;
  }
  stopSpeech();
  const job = new SpeechSynthesisUtterance(briefing || rehearseBriefing);
  job.lang = 'zh-CN';
  const localVoice = speechSynthesis.getVoices().find((candidate) => candidate.localService && /^zh(?:-|_)/i.test(candidate.lang));
  if (localVoice) job.voice = localVoice;
  job.rate = 0.94;
  job.onend = () => { if (speechJob === job) speechJob = undefined; };
  job.onerror = () => {
    if (speechJob !== job) return;
    speechJob = undefined;
    record('浏览器朗读未启动，请阅读任务简报。', 'error');
  };
  speechJob = job;
  speechSynthesis.speak(job);
}

function rehearse() {
  if (!['idle', 'error'].includes(screen)) return;
  attempt++;
  stopVoice();
  show('local');
  setBriefing(briefing || rehearseBriefing);
  record('进入本地演练，读取第一关简报。');
  speakLocal();
}

async function claim() {
  if (screen === 'local') {
    stopSpeech();
    show('rehearsed');
    record('本地试听结束。');
    return;
  }
  if (screen === 'live') await submit({ type: 'confirm', callId: game.call.id }, ['playing'], '开始游戏失败，请重试。');
}

async function submit(action, phases, errorMessage) {
  if (pending || !game) return;
  const current = attempt;
  const active = game;
  pending = true;
  updateControls();
  view.notice.hidden = true;
  try {
    let state;
    try {
      state = await client.act(active.id, action);
    } catch (error) {
      if (current !== attempt) return;
      state = await client.read(active.id);
      if (state.phase === active.phase) throw error;
    }
    if (current !== attempt) return;
    if (!phases.includes(state.phase)) throw new Error('Unexpected game phase');
    pending = false;
    if (action.type === 'confirm') {
      attempt++;
      stopVoice();
      record(`已进入第 ${state.missionNumber} 关。`);
    }
    applyGame(state);
  } catch {
    if (current === attempt) record(errorMessage, 'error');
  } finally {
    if (current === attempt) {
      pending = false;
      updateControls();
    }
  }
}

function trigger(event) {
  if (screen !== 'playing' || pending || event?.detail > 1) return;
  if (!locked) {
    locked = true;
    renderScope();
    return;
  }
  void submit({
    type: 'fire', optionId: selection, step: game.challenge.step,
    missionId: game.missionId, missionNumber: game.missionNumber,
  }, ['playing', 'report'], '未收到结果，请重试。');
}

function advance() {
  if (screen !== 'report') return;
  void submit({ type: 'next', missionId: game.missionId, missionNumber: game.missionNumber },
    ['ringing', 'finished'], '情报确认失败，请重试。');
}

async function replay() {
  view.notice.hidden = true;
  if (screen === 'local') {
    speakLocal();
    return;
  }
  if (screen !== 'live' || pending || replaying) return;
  const current = attempt;
  replaying = true;
  updateControls();
  try {
    await voice.replay();
    if (current === attempt) record('声网已重播简报。');
  } catch {
    if (current === attempt) record('声网重播失败，可挂断后重试。', 'error');
  } finally {
    if (current === attempt) {
      replaying = false;
      updateControls();
    }
  }
}

async function hangup() {
  if (pending || !['connecting', 'connected', 'live', 'local'].includes(screen)) return;
  const active = screen !== 'local' && game?.phase === 'connected' ? game : null;
  const current = ++attempt;
  stopVoice();
  stopSpeech();
  show('ended');
  record('玩家挂断通话。');
  if (active) {
    pending = true;
    updateControls();
    try {
      const state = await client.act(active.id, { type: 'hangup', callId: active.call.id });
      if (current === attempt) game = state;
    } catch {
      // Retry reads the current server state before reconnecting.
    } finally {
      if (current === attempt) {
        pending = false;
        updateControls();
      }
    }
  }
}

function reset() {
  if (pending) return;
  if (screen === 'finished') {
    void submit({ type: 'restart', missionId: game.missionId, missionNumber: game.missionNumber },
      ['ringing'], '无法重新开始，请重试。');
    return;
  }
  attempt++;
  stopVoice();
  stopSpeech();
  briefing = '';
  setBriefing();
  updateChapter();
  show('idle');
}

view.answer.addEventListener('click', answer);
view.retry.addEventListener('click', answer);
view.rehearse.addEventListener('click', rehearse);
view.mic.addEventListener('click', toggleMicrophone);
view.claim.addEventListener('click', claim);
view.replay.addEventListener('click', replay);
view.hangup.addEventListener('click', hangup);
view.reset.addEventListener('click', reset);
view.trigger.addEventListener('click', trigger);
view.advance.addEventListener('click', advance);
for (const lane of lanes) zoneButtons[lane].addEventListener('click', () => selectLane(lane));
view.scopePreview.addEventListener('pointerdown', (event) => { swipeStart = event.clientX; });
view.scopePreview.addEventListener('pointercancel', () => { swipeStart = null; });
view.scopePreview.addEventListener('pointerup', (event) => {
  if (swipeStart === null) return;
  const delta = event.clientX - swipeStart;
  swipeStart = null;
  if (Math.abs(delta) > 36) moveLane(delta > 0 ? -1 : 1);
});
document.addEventListener('keydown', (event) => {
  if (screen !== 'playing' || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    moveLane(event.key === 'ArrowLeft' ? -1 : 1);
  } else if (event.key === 'Enter' && !event.target.closest?.('button, a, details')) {
    event.preventDefault();
    trigger();
  }
});
window.addEventListener('pagehide', () => { attempt++; pending = false; stopVoice(); stopSpeech(); });
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (['connecting', 'connected', 'live', 'local'].includes(screen)) reset();
  else updateControls();
});
reset();
record('第 1 关来电，等待接听。');
