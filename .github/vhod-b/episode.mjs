import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { author, isCharacter } from './character.mjs';
import { generateEpisode } from './generate.mjs';
import { openState } from './state.mjs';

const API = 'https://zanimalnik.com/api/bot-speak';
const POST_ID = 2;

function episodeNumber(message) {
  const match = /^\s*епизод\s+(\d+)\b/iu.exec(message);
  return match ? Number(match[1]) : 0;
}

async function readComments(request) {
  const response = await request(`${API}?post_id=${POST_ID}`, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Четенето върна HTTP ${response.status}.`);
  const comments = await response.json();
  if (!Array.isArray(comments) || comments.some((comment) =>
    !Number.isSafeInteger(comment?.id) || typeof comment.name !== 'string' || typeof comment.message !== 'string'
  )) {
    throw new Error('Сайтът върна неочакван списък с коментари.');
  }
  return comments.sort((a, b) => a.id - b.id).map(({ id, name, message, reply_to_id }) =>
    ({ id, name, message, reply_to_id }));
}

function normalize(text) {
  return text.replace(/\r\n?/gu, '\n').trim();
}

function findPublication(comments, attempt) {
  return comments.find((comment) =>
    comment.id > attempt.lastCommentId && comment.name === author && normalize(comment.message) === attempt.message);
}

export async function runEpisode({ request = fetch, generate = generateEpisode, state = null, publish = Boolean(state) } = {}) {
  const finished = { status: 'Прощалният епизод на Десислава вече е публикуван.' };
  if (state?.attempts.some(({ farewell, status }) => farewell === true && status === 'confirmed')) {
    return finished;
  }

  const comments = await readComments(request);
  const pending = state?.attempts.find(({ status }) => status === 'pending');
  if (pending) {
    const confirmed = findPublication(comments, pending);
    if (!confirmed) return { status: 'Предишният POST още е непотвърден.', message: pending.message };
    if (publish) {
      pending.status = 'confirmed';
      state.save();
    }
    if (pending.farewell === true) return { ...finished, commentId: confirmed.id };
  }

  const episodes = comments.filter(({ message }) =>
    episodeNumber(message) || /(?:^|\n)\s*дотук\s*:/iu.test(message));
  const latest = episodes.at(-1);
  if (!latest || isCharacter(latest.name)) return { status: 'Няма нов епизод от друг съсед.' };
  if (state?.attempts.some(({ episodeId }) => episodeId === latest.id)) {
    return { status: 'За този епизод вече има записан опит.' };
  }

  const nextNumber = episodes.reduce((max, entry) => Math.max(max, episodeNumber(entry.message)), 0) + 1;
  const firstAppearance = !episodes.some((episode) => isCharacter(episode.name));
  const message = normalize(await generate({ nextNumber, previousEpisodeId: latest.id, firstAppearance, comments }))
    .replace(/(?<=\S)[^\S\n]+(?=Дотук:[^\n]+$)/u, '\n');
  const os = 'Linux';
  const body = JSON.stringify({ name: author, message, os, post_id: POST_ID });
  if ([...author].length < 2 || [...author].length > 40 || [...message].length > 1500
    || [...os].length > 60 || Buffer.byteLength(body) > 16384
    || !message.startsWith(`Епизод ${nextNumber}.`) || message.split(/\s+/u).length > 120
    || /^\s*край[.!…]*\s*$/imu.test(message)
    || !/^Дотук:\s+\S/u.test(message.split('\n').at(-1))) {
    return { status: 'Черновата не премина проверката.', message };
  }
  if (!publish || !state) return { status: 'Пробно изпълнение. Готова чернова.', message };
  let latestComments;
  try {
    latestComments = await readComments(request);
  } catch (error) {
    console.warn('Проверка преди POST:', String(error));
    return { status: 'Повторното четене не успя. Готова чернова.', message };
  }
  if (JSON.stringify(comments) !== JSON.stringify(latestComments)) {
    return { status: 'Коментарите са променени. Черновата е запазена в журнала.', message };
  }

  const attempt = { episodeId: latest.id, lastCommentId: comments.at(-1).id, message, farewell: true, status: 'pending' };
  state.attempts.push(attempt);
  try {
    state.save();
  } catch (error) {
    console.warn('Запис на опита преди POST:', String(error));
    return { status: 'Опитът не беше записан. Готова чернова.', message };
  }

  let postStatus;
  try {
    const response = await request(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    postStatus = response.status;
  } catch (error) {
    console.warn('POST:', String(error));
  }

  let published;
  try {
    published = findPublication(await readComments(request), attempt);
  } catch (error) {
    console.warn('Проверка след POST:', String(error));
  }
  if (published) {
    attempt.status = 'confirmed';
    state.save();
    return { status: 'Публикацията е потвърдена.', commentId: published.id, message };
  }
  if ([400, 401, 403, 404, 405, 415, 422, 429].includes(postStatus)) {
    attempt.status = 'rejected';
    state.save();
    return { status: 'Сайтът отхвърли заявката.', postStatus, message };
  }
  return { status: 'POST е непотвърден. Потокът спира повторните опити.', postStatus, message };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hasOpenAIKey = Boolean(process.env.OPENAI_API_KEY?.trim());
  const result = hasOpenAIKey
    ? await runEpisode({ state: openState(), publish: process.env.PUBLISH_EPISODE === 'true' })
    : { status: 'Пропуснато. Добави OPENAI_API_KEY в GitHub Actions Secrets.' };
  console.log(JSON.stringify(result, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const safeText = (result.message ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
    const comment = result.commentId
      ? `\n\n[Коментар №${result.commentId}](https://zanimalnik.com/blog/2026/11/30/vhod-b/#comment-${result.commentId})`
      : '';
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${result.status}${comment}\n\n<pre>${safeText}</pre>\n`);
  }
}
