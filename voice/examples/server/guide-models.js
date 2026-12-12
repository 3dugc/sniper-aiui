// Server-only BYOK configuration. Keep vendor keys out of the glasses bundle.
export function guideModels(env = process.env) {
  if (env.AGORA_MODEL_PROVIDER === 'next-router') {
    const apiKey = env.NEXT_ROUTER_API_KEY?.trim();
    if (!apiKey) throw new Error('Set NEXT_ROUTER_API_KEY in the backend environment.');
    return {
      asr: { vendor: 'fengming', language: 'zh-CN' },
      llm: {
        url: 'https://api.openai-next.com/v1/chat/completions', api_key: apiKey,
        params: { model: 'MiniMax-M3', thinking: { type: 'disabled' } },
      },
      tts: {
        vendor: 'generic_http',
        url: 'https://api.openai-next.com/v1/audio/speech',
        params: { api_key: apiKey, model: 'qwen3-tts-flash', voice: 'Cherry', sample_rate: 24000, response_format: 'pcm' },
      },
    };
  }
  const required = (name) => {
    const value = [env[name], env.MINIMAX_API_KEY]
      .map((key) => key?.trim())
      .find((key) => key && !/^(replace[-_]|your[-_]|<)/i.test(key));
    if (!value)
      throw new Error(`Set ${name} in the backend environment.`);
    return value;
  };
  const llmKey = required('MINIMAX_LLM_API_KEY');
  const ttsKey = required('MINIMAX_TTS_API_KEY');
  const url = env.MINIMAX_LLM_URL?.trim() || 'https://api.minimax.cn/v1/chat/completions';
  let endpoint;
  try {
    endpoint = new URL(url);
  } catch {
    throw new Error('Set MINIMAX_LLM_URL to a valid HTTPS Chat Completions endpoint.');
  }
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new Error(
      'Set MINIMAX_LLM_URL to an HTTPS endpoint without credentials, query or fragment.',
    );
  const model = env.MINIMAX_LLM_MODEL?.trim() || 'MiniMax-M3';
  return {
    asr: { vendor: 'fengming', language: 'zh-CN' },
    llm: {
      url,
      api_key: llmKey,
      params: { model, ...(model === 'MiniMax-M3' ? { thinking: { type: 'disabled' } } : {}) },
    },
    tts: {
      vendor: 'minimax',
      params: {
        key: ttsKey,
        ...(env.MINIMAX_GROUP_ID?.trim() ? { group_id: env.MINIMAX_GROUP_ID.trim() } : {}),
        model: env.MINIMAX_TTS_MODEL?.trim() || 'speech-2.8-turbo',
        voice_setting: { voice_id: env.MINIMAX_TTS_VOICE_ID?.trim() || 'female-shaonv' },
        audio_setting: { sample_rate: 16000 },
      },
    },
  };
}
