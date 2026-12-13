import { randomUUID } from 'node:crypto';
import { ServiceError } from './errors.js';
import { streetAssignment, streetBrief } from './street-brief.js';
import { lastStationTopic, stationContext } from './station-lore.js';

const ringDuration = 25_000;
const idleLifetime = 2 * 60 * 60 * 1000;
const maxGames = 48;

const missions = [
  {
    text: '夜线呼叫。站台模型上有三盏信标，找到正在闪烁的菱形，完成校准。听清后请说，收到。',
    summary: '校准正在闪烁的菱形信标',
    prompt: '站台信标',
    options: [
      { id: 'round', label: '圆形', symbol: '○', blink: false },
      { id: 'diamond', label: '菱形', symbol: '◇', blink: true },
      { id: 'square', label: '方形', symbol: '□', blink: false },
    ],
    sequence: ['diamond'],
  },
  {
    text: '夜线呼叫。备用信道已上线。先校准圆形信标，再校准方形信标。听清后请说，收到。',
    summary: '先校准圆形，再校准方形',
    prompt: '备用信道',
    options: [
      { id: 'square', label: '方形', symbol: '□', blink: false },
      { id: 'diamond', label: '菱形', symbol: '◇', blink: false },
      { id: 'round', label: '圆形', symbol: '○', blink: false },
    ],
    sequence: ['round', 'square'],
  },
];

const sniperMissions = [
  {
    title: '两盏灯',
    target: '乌鸦',
    text: '夜线呼叫。代号乌鸦篡改了诊室和居民楼的轮供记录。认准羽形记号。完成任务后读取调度底稿。听清后请说，收到。',
    summary: '辨认带有羽形记号的乌鸦',
    prompt: '停电后的能源站',
    options: [
      { id: 'left', label: '乌鸦', symbol: '羽' },
      { id: 'center', label: '备用箱', symbol: '□' },
      { id: 'right', label: '空信号灯', symbol: '○' },
    ],
    hitId: 'left',
    intel: { title: '截获的调度底稿', code: '雾灯', text: '原始轮供单的转运批次是「雾灯」。箱单上还有接收人灰影的签记。' },
  },
  {
    title: '雾灯回拨',
    target: '灰影',
    text: '夜线回拨。你带回的{code}底稿确认了接收人。代号灰影正看守一只转运箱，认准环形记号。取回箱内的轮供名单。听清后请说，收到。',
    summary: '辨认带有环形记号的灰影',
    prompt: '夜班转运站',
    options: [
      { id: 'left', label: '空站牌', symbol: '▱' },
      { id: 'center', label: '转运箱', symbol: '□' },
      { id: 'right', label: '灰影', symbol: '环' },
    ],
    hitId: 'right',
    intel: { title: '原始轮供名单', code: '灯塔', text: '箱内名单确认诊室与居民楼轮流恢复供电。名单的归档代号是「灯塔」。' },
  },
];

const unavailable = () => new ServiceError(409, 'ACTION_UNAVAILABLE');
const staleCall = () => new ServiceError(409, 'CALL_CHANGED');

function campaignMissions(game) {
  return game.campaign === 'sniper' ? sniperMissions : missions;
}

function makeBrief(game) {
  if (game.campaign === 'street') return { ...game.streetBrief };
  const mission = campaignMissions(game)[game.missionIndex];
  if (game.campaign !== 'sniper') return { text: mission.text, summary: mission.summary };
  return {
    title: mission.title,
    target: mission.target,
    text: mission.text.replace('{code}', game.previousIntel?.code ?? ''),
    summary: mission.summary,
  };
}

export function createNightLineGameStore({ now = Date.now } = {}) {
  const games = new Map();

  function releaseVoice(game) {
    const previous = game.voice;
    game.voice = null;
    return previous?.stop();
  }

  function ring(game, { newCall = false } = {}) {
    if (newCall) game.callId = randomUUID();
    game.expiresAt = now() + ringDuration;
    game.phase = 'ringing';
    game.feedback = '';
    game.briefQueued = false;
  }

  function get(id, owner) {
    const game = games.get(id);
    if (!game || game.owner !== owner || game.updatedAt + idleLifetime <= now())
      throw new ServiceError(404, 'GAME_NOT_FOUND');
    game.updatedAt = now();
    if (game.phase === 'ringing' && game.expiresAt <= now()) {
      game.phase = 'missed';
      game.feedback = '有一通未接来电';
    }
    return game;
  }

  function snapshot(game) {
    const chapters = game.campaign === 'street' ? null : campaignMissions(game);
    const mission = chapters?.[game.missionIndex];
    const sniper = game.campaign === 'sniper';
    const briefingVisible = ['connected', 'playing', 'report', 'finished'].includes(game.phase);
    const callActive = ['ringing', 'missed', 'connected'].includes(game.phase);
    const playing = game.phase === 'playing';
    return {
      id: game.id,
      phase: game.phase,
      missionNumber: game.missionIndex + 1,
      missionCount: chapters?.length ?? null,
      ...(game.campaign && { campaign: game.campaign, missionId: game.callId }),
      ...(sniper && {
        intel: ['report', 'finished'].includes(game.phase) && game.intel ? { ...game.intel } : null,
      }),
      call: callActive ? {
        id: game.callId,
        caller: '夜线调度',
        expiresAt: game.phase === 'ringing' ? game.expiresAt : null,
      } : null,
      briefing: briefingVisible ? makeBrief(game) : null,
      challenge: playing && mission ? {
        prompt: mission.prompt,
        options: mission.options.map((option) => ({ ...option })),
        step: game.step + 1,
        total: sniper ? 1 : mission.sequence.length,
      } : null,
      feedback: game.feedback,
    };
  }

  function checkCall(game, callId) {
    if (game.callId !== callId) throw staleCall();
  }

  function checkVoice(game, voiceId) {
    if (game.campaign === 'street' && (!voiceId || game.voice?.id !== voiceId)) throw staleCall();
  }

  function connected(id, owner, callId) {
    const game = get(id, owner);
    checkCall(game, callId);
    if (game.phase !== 'connected') throw unavailable();
    return game;
  }

  return {
    create(owner, { campaign, order, previous } = {}) {
      if (campaign !== undefined && campaign !== 'sniper' && campaign !== 'street')
        throw new ServiceError(400, 'INVALID_CAMPAIGN');
      for (const [id, game] of games) {
        if (game.updatedAt + idleLifetime <= now()) {
          releaseVoice(game);
          games.delete(id);
        }
      }
      if (games.size >= maxGames) throw new ServiceError(429, 'GAME_LIMIT');
      const game = { id: randomUUID(), owner, campaign, missionIndex: 0, step: 0, updatedAt: now() };
      if (campaign === 'street') game.assignment = streetAssignment(order, previous);
      ring(game, { newCall: true });
      games.set(game.id, game);
      return snapshot(game);
    },

    read(id, owner) {
      return snapshot(get(id, owner));
    },

    async prepareVoice(id, owner, callId) {
      const game = connected(id, owner, callId);
      const briefing = makeBrief(game);
      if (game.campaign !== 'street') return { briefing };

      // Reconnecting keeps the call and cards, but only the newest reservation
      // may play the brief. A hangup can arrive before reservation completes.
      const stopping = releaseVoice(game);
      game.briefQueued = false;
      const pending = { stop: () => stopping };
      game.voice = pending;
      // Wait for the old slot even if a second reconnect overtakes this one.
      if (stopping) await stopping;
      if (game.voice !== pending) throw staleCall();
      return {
        briefing,
        stationRecord: stationContext(game),
        observeTopics(turns) {
          if (game.voice !== pending || game.phase !== 'connected') return;
          const topic = lastStationTopic(turns);
          if (topic) game.lastTopic = topic;
        },
        attach(voiceId, stop) {
          if (game.voice !== pending) {
            stop();
            throw staleCall();
          }
          pending.id = voiceId;
          pending.stop = stop;
        },
      };
    },

    getBrief(id, owner, callId, voiceId) {
      const game = connected(id, owner, callId);
      checkVoice(game, voiceId);
      return makeBrief(game);
    },

    markBriefQueued(id, owner, callId, voiceId) {
      const game = get(id, owner);
      if (!game.campaign) return;
      checkCall(game, callId);
      checkVoice(game, voiceId);
      if (game.phase === 'connected') game.briefQueued = true;
      else if (!game.briefQueued) throw unavailable();
    },

    act(id, owner, input) {
      if (input?.type === 'close') {
        const game = games.get(id);
        if (game) {
          if (game.owner !== owner) throw new ServiceError(404, 'GAME_NOT_FOUND');
          if (game.campaign !== 'street') throw unavailable();
          releaseVoice(game);
          games.delete(id);
        }
        return { closed: true };
      }
      const game = get(id, owner);
      if (!input || typeof input.type !== 'string') throw new ServiceError(400, 'INVALID_ACTION');
      const { type, callId, optionId, step, missionNumber, missionId } = input;
      const sniper = game.campaign === 'sniper';
      if (['answer', 'later', 'redial', 'confirm', 'hangup'].includes(type)) checkCall(game, callId);
      if (game.campaign && ['fire', 'next', 'restart'].includes(type) &&
          (missionNumber !== game.missionIndex + 1 || missionId !== game.callId)) throw staleCall();
      switch (type) {
        case 'answer':
          if (game.phase === 'connected') break;
          if (game.phase !== 'ringing') throw unavailable();
          if (game.campaign === 'street') game.streetBrief = streetBrief(game.assignment, input.extraSeconds);
          game.phase = 'connected';
          game.feedback = '';
          break;
        case 'later':
        case 'hangup':
          if (game.phase === 'missed') break;
          if (game.phase !== (type === 'later' ? 'ringing' : 'connected')) throw unavailable();
          releaseVoice(game);
          game.phase = 'missed';
          game.briefQueued = false;
          game.feedback = '这通任务电话可回拨';
          break;
        case 'redial':
          if (game.phase === 'ringing') break;
          if (game.phase !== 'missed') throw unavailable();
          ring(game, { newCall: !!game.campaign });
          break;
        case 'confirm':
          if (['playing', 'report', 'finished'].includes(game.phase)) break;
          if (game.phase !== 'connected') throw unavailable();
          if (game.campaign && !game.briefQueued) throw new ServiceError(409, 'BRIEF_NOT_QUEUED');
          releaseVoice(game);
          game.phase = 'playing';
          game.feedback = '';
          break;
        case 'select': {
          if (game.campaign) throw unavailable();
          if (game.phase === 'report') break;
          if (game.phase !== 'playing') throw unavailable();
          const mission = missions[game.missionIndex];
          if (!mission.options.some((option) => option.id === optionId) || !Number.isInteger(step))
            throw new ServiceError(400, 'INVALID_SELECTION');
          if (step < game.step + 1) break;
          if (step !== game.step + 1) throw unavailable();
          if (mission.sequence[game.step] !== optionId) {
            game.feedback = '序列有误，请再试一次';
            break;
          }
          game.step++;
          if (game.step === mission.sequence.length) {
            game.phase = 'report';
            game.feedback = '信标校准成功';
          } else game.feedback = '校准完成，请选择下一盏';
          break;
        }
        case 'fire': {
          if (!sniper) throw unavailable();
          if (game.phase === 'report') break;
          if (game.phase !== 'playing') throw unavailable();
          const mission = sniperMissions[game.missionIndex];
          if (step !== 1 || !mission.options.some((option) => option.id === optionId))
            throw new ServiceError(400, 'INVALID_SELECTION');
          if (optionId !== mission.hitId) {
            game.feedback = '未命中任务目标，请核对记号后重试';
            break;
          }
          game.intel = mission.intel;
          game.phase = 'report';
          game.feedback = '目标已击倒，发现情报';
          break;
        }
        case 'next':
          if (game.campaign === 'street') {
            if (game.phase !== 'playing') throw unavailable();
            const next = streetAssignment(input.order, input.result, game.assignment.total);
            game.lastFace = game.assignment.target;
            game.assignment = next;
            game.missionIndex++;
            ring(game, { newCall: true });
            break;
          }
          if (missionNumber !== undefined && missionNumber !== game.missionIndex + 1) break;
          if (['ringing', 'finished'].includes(game.phase)) break;
          if (game.phase !== 'report') throw unavailable();
          if (game.missionIndex + 1 === campaignMissions(game).length) {
            game.phase = 'finished';
            game.feedback = sniper ? '两份情报均已归档' : '夜线值班结束';
          } else {
            game.previousIntel = game.intel;
            game.intel = null;
            game.missionIndex++;
            game.step = 0;
            ring(game, { newCall: true });
          }
          break;
        case 'restart':
          if (game.campaign === 'street') throw unavailable();
          if (game.phase === 'ringing' && game.missionIndex === 0) break;
          if (game.phase !== 'finished') throw unavailable();
          game.missionIndex = 0;
          game.step = 0;
          game.intel = null;
          game.previousIntel = null;
          ring(game, { newCall: true });
          break;
        default:
          throw new ServiceError(400, 'INVALID_ACTION');
      }
      return snapshot(game);
    },
  };
}
