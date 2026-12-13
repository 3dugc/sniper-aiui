import test from 'node:test';
import assert from 'node:assert/strict';
import { createNightLineGameStore } from './night-line-game.js';
import { lastStationTopic } from './station-lore.js';

test('the call remembers a single allowlisted topic without copying transcript or exposing unopened photos', async () => {
  const store = createNightLineGameStore();
  const owner = 'local';
  const start = () => store.create(owner,{ campaign:'street', order:['courier','clockmaker'] });
  const game = start();
  async function answer(state) {
    const callId = state.call.id;
    const act = (type) => store.act(state.id,owner,{type,callId});
    act('answer');
    const reservation = await store.prepareVoice(state.id,owner,callId);
    reservation.attach('line',()=>{});
    store.markBriefQueued(state.id,owner,callId,'line');
    return { ...reservation, act };
  }
  const first = await answer(game);
  assert.match(first.stationRecord, /送信员.*退信|送信员.*信折/);
  assert.doesNotMatch(first.stationRecord, /修钟师|怀表/);
  first.observeTopics([{role:'user',text:'那只猫，暗号是严禁复读。'}, {role:'assistant',text:'鲸鱼'}]);
  const { missionNumber, missionId } = first.act('confirm');
  const next = store.act(game.id, owner, {
    type: 'next', missionNumber, missionId, order: ['painter','stationer'],
    result: { outcome:'timeout',total:2,done:0,misses:0,score:0 },
  });
  first.observeTopics([{ role:'user', text:'列车' }]);
  const second = await answer(next);
  assert.match(second.stationRecord, /上一份档案第一张是送信员.*先前问过小猫.*画家.*红灯下/s);
  assert.doesNotMatch(second.stationRecord, /严禁复读|修钟师|记录员|鲸鱼|列车/);
  assert.doesNotMatch(JSON.stringify(store.read(game.id,owner)), /先前问过|旧闻|暗号/);
  assert.doesNotMatch((await answer(start())).stationRecord,/先前问过|上一份档案/);
  assert.equal(lastStationTopic([{ role:'user',text:'钟楼',interrupted:true },{role:'user',text:'鲸鱼',status:'in-progress'}]),undefined);
});

test('all seventeen approved first photos have their own details and private anecdote', async () => {
  const store = createNightLineGameStore(), lines = new Set();
  for(const card of 'bookseller stationer circle-pin traveler violinist newsvendor raincoat conductor painter vertical-strap barista ticket-collector courier vendor clockmaker full-cap composer'.split(' ')) {
    const { id, call } = store.create('test',{campaign:'street',order:[card]});
    const { briefing } = store.act(id,'test',{type:'answer',callId:call.id,extraSeconds:30});
    const { stationRecord } = await store.prepareVoice(id,'test',call.id);
    assert.ok(briefing.text.includes(briefing.target) && briefing.text.includes('60秒'));
    assert.doesNotMatch(briefing.text + stationRecord, /undefined|游戏|玩家|上局/);
    assert.ok(Buffer.byteLength(briefing.text) < 512);
    const rumor = stationRecord.split('才讲：')[1].split('。').slice(1).join('。');
    assert.match(rumor,/—/);
    lines.add(rumor);
  }
  assert.equal(lines.size,17);
});
