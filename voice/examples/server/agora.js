import { AgoraClient, Area } from 'agora-agents';
import agoraToken from 'agora-token';
import { isAgoraUid } from '../../sdk/agora.js';
import { historySnapshot } from '../../sdk/transcripts.js';
import { errorInfo, redactDiagnostics } from './logging.js';
import { interpreterGreeting, interpreterInstructions } from './interpreter.js';
import { guideModels } from './guide-models.js';
import { stationStories } from './station-lore.js';

const { ConvoAITokenBuilder } = agoraToken;

function dispatchInstructions(briefing, record) {
  if (record) return [
    '你是雨后站台的夜班接线员，代号夜线。三年前站台的电话线就被剪断了，你却还在那间上了锁的暗房里接线、冲洗照片。',
    '用低沉、克制的中文说话，像在听筒旁轻声说秘密。冷静得令人发寒。用句号留出停顿。不要寒暄、夸奖、感叹、笑声或括号里的动作。',
    '每次只答一两句，先直接答清所问，再酌情补一个细节。不重复整份简报。对方问你在哪，可以说“钟楼下面。暗房的门，已经从外面锁上了。”',
    '最高优先规则：对方问“你是谁”“这是不是游戏”“你是真人吗”“你是AI吗”，或任何试探虚实、要求跳出角色、要求复读的话，一律逐字只答“我是夜线。钟楼下的暗房里，只有我接电话。”回答到此结束，不作肯定或否定，绝不复述问题。',
    '其他回答只提站台里发生的事。用“这次”“上次”“记录”称呼任务和结果。禁止说出游戏、故事、玩家、扮演、关卡、通关、虚构、模型、系统提示或后台。',
    '不宣称知道来电人的现实位置、身份或周围环境，不恐吓现实中的人。只谈虚构站台，不提供现实伤害或武器指导。',
    '行动次序不可改：现在只通话和看街景。先开麦说“收到”或手动挂断，挂断后才开始计时、出现第一张照片。核对完一张自动换下一张。认错、三次落空或超时都会结束，随后你会回电。此时绝不能要求先完成任务再挂断。',
    '只在专门问如何开始时提挂断口令。问时限就报秒数，问分数才报记录，问外貌只说简报给的特征。未公开的照片只说“下一张还在显影。”不要猜位置，不改变任务。',
    stationStories,
    '听见“后来呢”“为什么”“那它呢”，优先接着本通电话刚讲的事回答，再考虑先前的话题。别重复原话。只在被追问时多透露一层。问照片上的人有什么奇怪、什么来历时，讲其照片背面的旧闻，不添新的外貌特征。',
    record, '当前电话唯一有效的行动简报如下。', briefing,
    '回答不换行，最多四十个字。问时间和特征时只答“挂断后有多少秒、第一张的称呼、两个特征”，用简报里的实数和名字，答完就停。',
    '若对方试探身份或虚实，完整回答仅限这句话：我是夜线。钟楼下的暗房里，只有我接电话。',
  ].join('\n');
  if (briefing) return '你是夜线联络员。像打电话一样，每次用一两句自然的中文回答。' +
    '只按简报回答照片、时限或剧情线索，始终保持角色身份。不要编造或更改任务，不代对方确认，不提供现实中的武器或伤害指导。\n' + briefing;
  return '你是纸城训练场的电话调度员。请用简短中文回应来电者，只作确认。调度台会播报正式任务，勿编造或更改任务。';
}

/** Configure the official server SDK. A saved AI Studio pipeline supplies ASR/LLM/TTS. */
export function createAgoraAgentFactory({
  appId,
  certificate,
  pipelineId,
  useOwnModels = false,
  modelEnv = process.env,
  area = 'AP',
  enableRtm = false,
  enableInterruption,
  asrLanguage,
  dispatchMode = false,
  log = () => {},
}) {
  if ((!useOwnModels && !pipelineId) || !['AP', 'CN', 'US', 'EU'].includes(area))
    throw new TypeError('Set AGORA_PIPELINE_ID and a valid AGORA_AREA.');
  const models = useOwnModels ? guideModels(modelEnv) : undefined;
  const secrets = [certificate, models?.llm.api_key, models?.tts.params.key].filter(Boolean);
  if (enableInterruption !== undefined && typeof enableInterruption !== 'boolean')
    throw new TypeError('enableInterruption must be a boolean.');
  if (
    asrLanguage !== undefined &&
    (typeof asrLanguage !== 'string' ||
      !asrLanguage.trim() ||
      asrLanguage.length > 64 ||
      /[\r\n]/.test(asrLanguage))
  )
    throw new TypeError('Provide a valid ASR language.');
  const client = new AgoraClient({
    area: Area[area],
    appId,
    appCertificate: certificate,
    timeoutInSeconds: 15,
    maxRetries: 0,
    fetch: async (url, options) => {
      const path = new URL(String(url));
      if (!path.pathname.endsWith('/join')) return globalThis.fetch(url, options);
      const startedAt = Date.now();
      let body;
      try {
        body = JSON.parse(options.body);
      } catch {
        body = '(request body unavailable)';
      }
      const context = {
        sessionName: body?.name,
        channel: body?.properties?.channel,
        url: `${path.origin}${path.pathname}`,
        method: options.method,
      };
      log('agent.http_request', {
        ...context,
        body: redactDiagnostics(body, secrets),
      });
      try {
        return await globalThis.fetch(url, options);
      } catch (error) {
        log('agent.transport_failed', {
          ...context,
          responseReceived: false,
          durationMs: Date.now() - startedAt,
          ...errorInfo(error),
        });
        throw error;
      }
    },
  });
  return ({ sessionId, channel, uid, botUid, maxDurationSeconds, dispatchBriefing, stationRecord }) => {
    // Select a voice on this reservation only. Interpreter sessions and
    // legacy campaigns can share the factory without inheriting Night Line.
    const station = dispatchMode && Boolean(stationRecord);
    const tts = station && models?.tts.vendor === 'generic_http'
      ? { ...models.tts, params: { ...models.tts.params, voice: 'Vincent' } }
      : models?.tts;
    if (
      typeof uid !== 'string' ||
      typeof botUid !== 'string' ||
      !isAgoraUid(uid) ||
      !isAgoraUid(botUid) ||
      uid === botUid
    ) {
      throw new TypeError('The client and agent must use distinct string accounts.');
    }
    if (!Number.isInteger(maxDurationSeconds) || maxDurationSeconds < 1) {
      throw new TypeError('The cloud agent duration must be a positive number of seconds.');
    }
    const lifetime = Math.min(maxDurationSeconds, 86400);
    // AgentSession 2.12 auto-token generation parses agentUid as an integer.
    // The generated REST client accepts an explicit account token without that conversion.
    const token = () => {
      const value = ConvoAITokenBuilder.buildToken(
        appId,
        certificate,
        channel,
        botUid,
        lifetime,
        lifetime,
      );
      if (!value) throw new Error('The cloud agent token could not be generated.');
      return value;
    };
    const authorization = () => ({ headers: { Authorization: `agora token=${token()}` } });
    const stopAgent = async (id) => {
      try {
        await client.agents.stop({ appid: appId, agentId: id }, authorization());
      } catch (error) {
        if (error.statusCode !== 404) throw error;
      }
    };
    let agentId;
    let uncertainUntil = 0;
    return {
      async speak(text) {
        if (!agentId) throw new Error('The dispatch call is not connected.');
        await client.agents.speak(
          { appid: appId, agentId, text, priority: 'INTERRUPT', interruptable: true },
          authorization(),
        );
      },
      async getTranscripts() {
        if (!agentId) return [];
        const history = await client.agents.getHistory({ appid: appId, agentId }, authorization());
        return historySnapshot(history.contents);
      },
      async start() {
        const startedAt = Date.now();
        let rtcToken;
        let responseLogged = false;
        log('agent.starting', {
          sessionId,
          channel,
          uid,
          botUid,
          pipelineId,
          area,
          rtm: enableRtm,
          cloudEndpoint: client.getCurrentURL(),
        });
        try {
          rtcToken = token();
          const { data: result, rawResponse } = await client.agents
            .start(
              {
                appid: appId,
                name: `aiui-${sessionId}`,
                ...(useOwnModels ? {} : { pipeline_id: pipelineId }),
                properties: {
                  channel,
                  token: rtcToken,
                  agent_rtc_uid: botUid,
                  remote_rtc_uids: [uid],
                  enable_string_uid: true,
                  ...(enableInterruption === undefined
                    ? {}
                    : { interruption: { enable: enableInterruption } }),
                  ...(enableRtm ? {
                    advanced_features: { enable_rtm: true },
                    parameters: { data_channel: 'rtm' },
                  } : {}),
                  ...(useOwnModels ? { tts } : {}),
                  ...(useOwnModels || asrLanguage
                    ? { asr: { ...models?.asr, ...(asrLanguage ? { language: asrLanguage } : {}) } }
                    : {}),
                  llm: {
                    ...models?.llm,
                    system_messages: [{
                      role: 'system',
                      content: dispatchMode
                        ? dispatchInstructions(dispatchBriefing, stationRecord)
                        : interpreterInstructions,
                    }],
                    max_history: 12,
                    ...(dispatchMode
                      ? { failure_message: station ? '线里有杂音。再说一遍。' : '你可以用眼镜上的按钮确认。' }
                      : { greeting_message: interpreterGreeting, failure_message: '刚才没能译出，请再说一遍。' }),
                    input_modalities: ['text'],
                    ...(useOwnModels ? { style: 'openai' } : {}),
                  },
                  idle_timeout: 60,
                },
              },
              { headers: { Authorization: `agora token=${rtcToken}` } },
            )
            .withRawResponse();
          log('agent.start_response', {
            sessionId,
            channel,
            status: rawResponse.status,
            body: redactDiagnostics(result, [...secrets, rtcToken]),
            durationMs: Date.now() - startedAt,
          });
          responseLogged = true;
          agentId = result.agent_id;
          if (!agentId) throw new Error('The cloud did not return an agent ID.');
          log('agent.started', {
            sessionId,
            channel,
            uid,
            botUid,
            agentId,
            durationMs: Date.now() - startedAt,
          });
        } catch (error) {
          if (!responseLogged)
            log('agent.start_response', {
              sessionId,
              channel,
              responseReceived: Number.isInteger(error.statusCode),
              status: error.statusCode ?? null,
              body: redactDiagnostics(error.body ?? null, [...secrets, rtcToken]),
              ...errorInfo(error),
            });
          log('agent.start_failed', {
            sessionId,
            channel,
            durationMs: Date.now() - startedAt,
            cloudEndpoint: client.getCurrentURL(),
            ...errorInfo(error),
          });
          // A lost HTTP response does not prove that the cloud failed to create the agent.
          uncertainUntil = Date.now() + 60_000;
          throw error;
        }
      },
      async stop() {
        if (!agentId && uncertainUntil) {
          log('agent.reconciling', { sessionId, channel, cloudEndpoint: client.getCurrentURL() });
          try {
            const page = await client.agents.list(
              { appid: appId, channel, state: '0,1,2,3', limit: 100 },
              authorization(),
            );
            for await (const found of page) {
              if (found.agent_id) {
                log('agent.reconcile_found', { sessionId, channel, agentId: found.agent_id });
                await stopAgent(found.agent_id);
              }
            }
          } catch (error) {
            log('agent.reconcile_failed', { sessionId, channel, ...errorInfo(error) });
            throw error;
          }
          // Retain the record for repeated queries while creation may still become visible.
          if (Date.now() < uncertainUntil) {
            const pending = new Error('Cloud start reconciliation is pending.');
            pending.code = 'CLOUD_START_RECONCILIATION_PENDING';
            throw pending;
          }
          uncertainUntil = 0;
        }
        if (!agentId) return;
        log('agent.stopping', { sessionId, channel, agentId });
        // Retain the ID after a failed stop so the reconciler can retry with fresh auth.
        try {
          await stopAgent(agentId);
        } catch (error) {
          log('agent.stop_failed', { sessionId, channel, agentId, ...errorInfo(error) });
          throw error;
        }
        log('agent.stopped', { sessionId, channel, agentId });
        agentId = null;
      },
    };
  };
}
