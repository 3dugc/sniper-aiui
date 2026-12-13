import { ServiceError } from './errors.js';

// The glasses deal the cards. Never forward device-supplied dialogue, names or
// failure descriptions to either the speaking agent or its system prompt.
const residents = {
  bookseller: '旧书商',
  stationer: '记录员',
  'circle-pin': '圆徽旅客',
  traveler: '提箱客',
  violinist: '琴手',
  newsvendor: '报摊主',
  raincoat: '雨披客',
  conductor: '值班员',
  painter: '画家',
  'vertical-strap': '竖带旅客',
  barista: '茶摊店员',
  'ticket-collector': '检票员',
  courier: '送信员',
  vendor: '端杯摊主',
  clockmaker: '修钟师',
  'full-cap': '平檐旅客',
  composer: '作曲家',
};

const failures = { wrong: '认错人了', misses: '三次落空', timeout: '时间用完了' };
const counts = ['零', '一', '两', '三'];
const inRange = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const limit = (total) => 15 * (total + 1);

function review(result, expectedTotal) {
  const { outcome, total, done, score, misses } = result ?? {};
  const success = outcome === 'success';
  if (!inRange(total, 1, 3) || (expectedTotal !== undefined && total !== expectedTotal) ||
      !inRange(done, 0, total) || success !== (done === total) ||
      !inRange(misses, 0, 3) || (outcome === 'misses') !== (misses === 3) ||
      (typeof outcome !== 'string' || (!success && !Object.hasOwn(failures, outcome))) ||
      !inRange(score, done * 100 - misses * 25, done * 150 - misses * 25 + (success ? limit(total) * 10 : 0)) ||
      Object.keys(result).length !== 5)
    throw new ServiceError(400, 'INVALID_STREET_RESULT');

  if (success) {
    const praise = misses ? `落空${counts[misses]}次后稳住了` : '一次也没落空';
    return `上局${counts[total]}张全部完成，${praise}，拿到${score}分。`;
  }
  const points = score < 0 ? '负' + Math.abs(score) : score;
  const progress = done ? `${counts[total]}张里完成了${counts[done]}张` : '没能完成任务';
  return `上局${failures[outcome]}，${progress}，得${points}分。再来一次。`;
}

export function streetBrief(order, previous, expectedTotal) {
  if (!Array.isArray(order) || !inRange(order.length, 1, 3) ||
      new Set(order).size !== order.length ||
      !order.every((id) => typeof id === 'string' && Object.hasOwn(residents, id)))
    throw new ServiceError(400, 'INVALID_STREET_ORDER');

  const total = order.length;
  const target = residents[order[0]];
  const intro = previous === undefined && expectedTotal === undefined
    ? '夜线呼叫，欢迎来到雨后站台。'
    : '夜线回电。' + review(previous, expectedTotal);
  const task = total === 1 ? `核对一张照片，是${target}` : `按顺序核对${total}张照片，第一张是${target}`;
  return {
    title: '雨后站台', target, total,
    summary: `${total} 张照片 · ${limit(total)} 秒 · ${target}`,
    text: `${intro}这局有${limit(total)}秒，${task}。有问题就问我，准备好了就说收到。`,
  };
}
