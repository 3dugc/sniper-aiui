import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createNightLineGameStore } from '../examples/server/night-line-game.js';

async function loadPage(t, name = 'mission') {
  const file = new URL(`../../pages/${name}/index.ink`, import.meta.url);
  const script = readFileSync(file, 'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1]
    .replace(/^\s*import .*;$/gm, '')
    .replace('export default {', 'const page = {');
  let now = 100_000;
  const store = createNightLineGameStore({ now: () => now });
  const voices = [];
  const timers = new Set();

  // Use the game service's real transitions. Audio delivery is a separate event
  // from queueing the briefing, so the UI must wait for the live callback.
  const page = runInNewContext(script + '\npage;', {
    Date: { now: () => now },
    setTimeout(callback) {
      timers.add(callback);
      return callback;
    },
    clearTimeout: (callback) => timers.delete(callback),
    configuration: {},
    createNightLineClient(_configuration, options) {
      return {
        create: () => store.create('player', options),
        read: (id) => store.read(id, 'player'),
        act: (id, action) => store.act(id, 'player', action),
        async ring() {},
        stopBriefing() {},
        openVoice({ gameId, callId, onVoiceState, onCaption }) {
          const voice = {
            gameId, callId, onVoiceState, onCaption,
            mic: false,
            stops: 0,
            async start() {
              onVoiceState('connecting');
              store.markBriefQueued(gameId, 'player', callId);
            },
            setMicEnabled(enabled) {
              this.mic = enabled;
            },
            async stop() {
              this.mic = false;
              this.stops++;
            },
          };
          voices.push(voice);
          return voice;
        },
      };
    },
  }, { filename: file.pathname });
  page.setData = (fields) => Object.assign(page.data, fields);
  page.onLoad?.();
  page.onShow();
  page.onReady?.();
  await settle();
  t.after(() => {
    page.onUnload?.();
    assert.equal(timers.size, 0);
    for (const voice of voices) {
      assert.equal(voice.stops, 1);
      assert.equal(voice.mic, false);
    }
  });

  async function press(code = 'Enter', elapsed = 400) {
    now += elapsed;
    const event = { code, preventDefault() {} };
    page.onKeyDown(event);
    page.onKeyUp(event);
    await settle();
  }

  async function answer() {
    assert.equal(page.data.phase, 'ringing');
    assert.equal(page.data.focus, 'answer');
    await press();
    assert.equal(page.data.phase, 'connected');
    assert.ok(!page.data.actions.some(({ key }) => key === 'confirm'));
    return voices.at(-1);
  }

  return { page, press, answer, voices };
}

test('one swipe with repeated direction events moves one item on both pages', async (t) => {
  const home = await loadPage(t, 'index');
  await home.press('ArrowRight');
  await home.press('ArrowRight', 68);
  assert.equal(home.page.data.focus, 1);

  const { page, press, answer } = await loadPage(t);
  const call = await answer();
  call.onVoiceState('live');
  assert.equal(page.data.focus, 'mic');
  await press('ArrowRight');
  await press('ArrowRight', 68);
  await press('ArrowDown', 24);
  assert.equal(page.data.focus, 'confirm');
});

test('resuming and reconnecting require fresh audio and start muted', async (t) => {
  const { page, press, answer, voices } = await loadPage(t);
  const first = await answer();
  first.onVoiceState('live');
  await press();
  assert.equal(first.mic, true);
  page.onHide();
  assert.equal(first.mic, false);
  page.onShow();
  await settle();

  const resumed = voices[1];
  first.onVoiceState('live');
  assert.ok(!page.data.actions.some(({ key }) => key === 'confirm'));
  resumed.onVoiceState('live');
  assert.equal(resumed.mic, false);
  await press();
  assert.equal(resumed.mic, true);
  resumed.onVoiceState('unavailable');
  assert.equal(resumed.mic, false);
  assert.equal(page.data.focus, 'reconnect');
  await press();
  assert.equal(voices[2].callId, first.callId);
  assert.ok(!page.data.actions.some(({ key }) => key === 'confirm'));
  voices[2].onVoiceState('live');
  assert.equal(page.data.focus, 'mic');
  await press();
  assert.equal(voices[2].mic, true);
});

test('two calls carry the first clue into the second briefing and finish the game', async (t) => {
  const { page, press, answer } = await loadPage(t);
  const first = await answer();
  first.onVoiceState('live');
  await press();
  assert.equal(first.mic, true);
  first.onCaption([{ role: 'assistant', text: '完成后读取调度底稿。' }]);
  assert.match(page.data.caption, /调度底稿/);
  await press('ArrowRight');
  await press();
  assert.equal(first.stops, 1);
  assert.equal(page.data.phase, 'playing');

  await press();
  await press();
  assert.equal(page.state.intel, null);
  assert.match(page.data.notice, /未命中/);
  await press('ArrowLeft');
  assert.match(page.data.scopeLabel, /羽/);
  await press();
  await press();
  assert.equal(page.data.phase, 'report');
  assert.match(page.data.status, /雾灯/);
  await press();

  const second = await answer();
  assert.equal(second.gameId, first.gameId);
  assert.notEqual(second.callId, first.callId);
  second.onVoiceState('live');
  assert.match(page.data.lines.join(''), /雾灯/);
  await press();
  second.onCaption([{ id: 'reply', role: 'user', status: 'final', text: '收到！' }]);
  await settle();
  assert.equal(second.stops, 1);
  assert.equal(page.data.phase, 'playing');
  await press('ArrowRight');
  assert.match(page.data.scopeLabel, /环/);
  await press();
  await press();
  assert.equal(page.data.phase, 'report');
  assert.match(page.data.status, /灯塔/);
  await press();
  assert.equal(page.data.phase, 'finished');
});
