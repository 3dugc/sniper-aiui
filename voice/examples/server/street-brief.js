import { ServiceError } from './errors.js';

// The glasses deal the cards. Never forward device-supplied dialogue, names or
// failure descriptions to either the speaking agent or its system prompt.
const residents = {
  bookseller: ['旧书商', '裹着披肩，怀里抱着书'],
  stationer: ['记录员', '高帽子，方框眼镜'],
  'circle-pin': ['圆徽旅客', '斜带上别着一枚圆徽'],
  traveler: ['提箱客', '条纹头盔，手里拎着箱子'],
  violinist: ['琴手', '长辫子，裙子上有道闪电'],
  newsvendor: ['报摊主', '戴着耳罩，留着八字胡'],
  raincoat: ['雨披客', '戴着兜帽，手里有把伞'],
  conductor: ['值班员', '大檐帽，脸上戴着面罩'],
  painter: ['画家', '头发竖着，带着一幅画'],
  'vertical-strap': ['竖带旅客', '戴着面罩，肩带是竖的'],
  barista: ['茶摊店员', '眯着眼笑，围裙上有只杯子'],
  'ticket-collector': ['检票员', '帽顶有绒球，别着菱形章'],
  courier: ['送信员', '戴着护目镜，别着三角章'],
  vendor: ['端杯摊主', '睁着眼，围裙上有道闪电'],
  clockmaker: ['修钟师', '圆眼镜，带着一块怀表'],
  'full-cap': ['平檐旅客', '条纹帽，肩带斜着'],
  composer: ['作曲家', '戴着耳罩和方框眼镜'],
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

  const points = score < 0 ? '负' + Math.abs(score) : score;
  const record = `上次${success ? '全部完成' : failures[outcome]}。共${total}张，完成${done}张，落空${misses}次，记录${points}分。`;
  const praise = total === 1 ? '上次那张，你认对了。' : `上次${counts[total]}张都对了。`;
  const lines = {
    success: [praise + '底片上，又多了一张脸。', praise + '照片，我已经锁起来了。'],
    wrong: ['上次你认错人了。那张脸还印在底片上。', '上次认错人了。这回，把照片看仔细。'],
    misses: ['上次，三次落空。每一声，我都记着。', '上次三次落空。回声还没散。'],
    timeout: ['上次时间用完了。钟楼里，还有人在数。', '上次时间用完了。那只钟，可不会等你。'],
  };
  return { intro: lines[outcome][(total + misses + done) % 2], record };
}

export function streetAssignment(order, previous, expectedTotal) {
  if (!Array.isArray(order) || !inRange(order.length, 1, 3) ||
      new Set(order).size !== order.length ||
      !order.every((id) => typeof id === 'string' && Object.hasOwn(residents, id)))
    throw new ServiceError(400, 'INVALID_STREET_ORDER');

  const total = order.length;
  const [target, clue] = residents[order[0]];
  const first = previous === undefined && expectedTotal === undefined;
  const { intro, record } = first
    ? { intro: '喂。这里是雨后站台。这根电话线，三年前就剪断了。', record: '首次接线，没有上次记录。' }
    : review(previous, expectedTotal);
  const task = total === 1 ? `只核对一张照片。是${target}` : `按顺序核对${total}张照片。第一张，${target}`;
  return { total, target, intro, task, clue, record, first };
}

// Only the client knows the player's progress after a service restart.
// The extra time never changes the standard score ceiling in review().
export function streetBrief({ total, target, intro, task, clue, first }, extraSeconds = 0) {
  if (!inRange(extraSeconds, 0, limit(total)) || extraSeconds % (total + 1) !== 0)
    throw new ServiceError(400, 'INVALID_STREET_TIME');
  const seconds = limit(total) + extraSeconds;
  return {
    title: '雨后站台', target, total, seconds,
    summary: `${total} 张照片 · ${seconds} 秒 · ${target}`,
    text: `${intro}挂断后，你有${seconds}秒。${task}。${clue}。` +
      (first ? '有话就问。听清了，说声收到。' : '听清了，就说收到。'),
  };
}
