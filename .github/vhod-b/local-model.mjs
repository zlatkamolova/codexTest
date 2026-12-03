import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { openState } from './state.mjs';

const endpoint = 'https://zanimalnik.com/api/bot-speak';
const model = 'BgGPT-Gemma-3-12B-IT-Q4_K_M';
const stateBranch = 'vhod-b-state-local';

async function readComments(request) {
  const response = await request(endpoint + '?post_id=2', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error(`Четенето върна HTTP ${response.status}.`);
  const comments = await response.json();
  if (!Array.isArray(comments) || comments.some((comment) =>
    !Number.isSafeInteger(comment?.id) || typeof comment.name !== 'string' || typeof comment.message !== 'string'
  )) throw Error('API върна неочакван списък с коментари.');
  return comments.sort((a, b) => a.id - b.id)
    .map(({ id, name, message, reply_to_id }) => ({ id, name, message, reply_to_id }));
}

function snapshot(comments) {
  return createHash('sha256').update(JSON.stringify(comments)).digest('hex');
}

function nameKey(name) {
  return name.normalize('NFKC').toLocaleLowerCase('bg').replace(/[^\p{L}\p{N}]+/gu, '');
}

function occupiedApartments(comments) {
  const used = new Set([7]);
  for (const { name, message } of comments) {
    for (const [, number] of (name + '\n' + message).matchAll(/(?:^|[^\p{L}])ап(?:артамент)?\.?\s*№?\s*(\d+)/giu)) {
      used.add(Number(number));
    }
  }
  return [...used].sort((a, b) => a - b);
}

export function prepareStory(comments, identity = null) {
  const episodes = comments.filter(({ message }) => /^\s*Епизод\s+\d+\b/iu.test(message) || /(?:^|\n)\s*Дотук:/iu.test(message));
  const latest = episodes.at(-1);
  if (!latest || (identity && nameKey(latest.name) === nameKey(identity.displayName))) return null;
  const episodeNumber = 1 + episodes.reduce((maximum, { message }) =>
    Math.max(maximum, Number(message.match(/^\s*Епизод\s+(\d+)\b/iu)?.[1] ?? 0)), 0);
  const decision = episodes.findLast(({ message }) => /гласувахме\s*:|(?:решение|протокол)\s*№/iu.test(message));
  return {
    episodeNumber,
    latest,
    occupiedApartments: occupiedApartments(comments),
    existingNames: [...new Set(comments.map(({ name }) => name))],
    identity,
    decision: decision?.message.match(/Гласувахме\s*:[^\n.]+/iu)?.[0],
  };
}

export function planDraft(comments, attempts) {
  if (attempts.some(({ status }) => status === 'pending')) {
    return { reason: 'Има непотвърдена публикация. Провери журнала.' };
  }
  const last = attempts.findLast(({ status }) => status === 'confirmed');
  const story = prepareStory(comments, last?.identity);
  if (!story || (last && last.commentId >= story.latest.id)) {
    return { reason: 'Няма нов епизод от друг съсед.' };
  }
  const currentSnapshot = snapshot(comments);
  if (attempts.some(({ storySnapshot }) => storySnapshot === currentSnapshot)) {
    return { reason: 'За този сюжет вече има записан опит.' };
  }
  return { story };
}

export function validatePayload(payload, episodeNumber) {
  const { name, message, os, post_id } = payload;
  const length = (value) => [...value].length;
  if (typeof name !== 'string' || length(name) < 2 || length(name) > 40 ||
      typeof message !== 'string' || length(message) > 1500 ||
      typeof os !== 'string' || length(os) > 60 || post_id !== 2) {
    throw Error('Полетата на коментара надхвърлят ограниченията на API.');
  }
  const words = message.trim().split(/\s+/u).length;
  if (!message.startsWith(`Епизод ${episodeNumber}. `) || words > 120 ||
      !/^Дотук:\s+\S/u.test(message.trim().split('\n').at(-1))) {
    throw Error('Епизодът не спазва номера, дължината или финалния ред на „Вход Б“.');
  }
  const body = JSON.stringify({ name, message, os, post_id });
  const bytes = Buffer.byteLength(body);
  if (bytes > 16384) throw Error('Заявката надхвърля 16384 байта.');
  return { body, words, characters: length(message), bytes };
}

export function makeDraft(answer, story, comments) {
  const { name: modelName, apartment, role, scene, recap } = answer;
  const repeatedApartment = typeof modelName === 'string'
    ? modelName.match(/^(.*?)\s*[, (]+\s*ап(?:артамент)?\.?\s*№?\s*(\d+)\s*\)?$/iu)
    : null;
  if (repeatedApartment && apartment !== Number(repeatedApartment[2])) {
    throw Error('Името и полето apartment посочват различни апартаменти.');
  }
  const name = repeatedApartment?.[1].trim() ?? modelName;
  if (typeof name !== 'string' || typeof role !== 'string' || !role.trim() ||
      typeof scene !== 'string' || !scene.trim() || typeof recap !== 'string' || !recap.trim() ||
      !Number.isSafeInteger(apartment) || apartment < 0 ||
      (!story.identity && story.occupiedApartments.includes(apartment)) ||
      /(?:^|[^\p{L}])ап(?:артамент)?\.?\s*№?\s*\d+/iu.test(name)) {
    throw Error('Моделът върна непълен персонаж или епизод.');
  }
  const displayName = apartment === 0 ? name.trim() : `${name.trim()} (ап. ${apartment})`;
  if (story.identity && (displayName !== story.identity.displayName || role.trim() !== story.identity.role)) {
    throw Error('Моделът трябва да запази вече избрания персонаж.');
  }
  if (!story.identity && story.existingNames.some((used) =>
    nameKey(used) === nameKey(displayName) || nameKey(used.split(/[,\(]/u)[0]) === nameKey(name)
  )) throw Error('Избраното име вече се използва.');
  const narrative = scene.trim().replace(/^Епизод\s+\d+\.\s*/iu, '');
  const ending = recap.trim().replace(/^Дотук:\s*/iu, '').replace(/\s+/gu, ' ');
  const payload = {
    name: displayName,
    message: `Епизод ${story.episodeNumber}. ${narrative}\n\nДотук: ${ending}`,
    os: 'Linux',
    post_id: 2,
  };
  validatePayload(payload, story.episodeNumber);
  return {
    source: model,
    storySnapshot: snapshot(comments),
    episodeNumber: story.episodeNumber,
    identity: { name: name.trim(), apartment, role: role.trim(), displayName },
    payload,
  };
}

async function generate(story, directory) {
  const modelDir = join(directory, 'vhod-b-local');
  const relativeBinary = readdirSync(modelDir, { recursive: true })
    .find((file) => file.endsWith('/llama-server') || file === 'llama-server');
  if (!relativeBinary) throw Error('Не е намерен llama-server.');
  const threads = String(Math.min(4, availableParallelism()));
  const address = 'http://127.0.0.1:32770';
  const server = spawn(join(modelDir, relativeBinary), [
    '--model', join(modelDir, 'model.gguf'),
    '--host', '127.0.0.1', '--port', '32770',
    '--ctx-size', '3072', '--parallel', '1',
    '--batch-size', '512', '--ubatch-size', '256',
    '--threads', threads, '--threads-batch', threads,
    '--no-mmproj',
  ], { stdio: ['ignore', 'inherit', 'inherit'] });
  let startupError;
  server.on('error', (error) => { startupError = error; });
  try {
    let ready;
    for (let attempt = 0; attempt < 160; attempt++) {
      if (startupError || server.exitCode !== null) throw startupError ?? Error('llama-server спря преждевременно.');
      ready = (await fetch(address + '/health', { signal: AbortSignal.timeout(1000) }).catch(() => null))?.ok;
      if (ready) break;
      await delay(500);
    }
    if (!ready) throw Error('Моделът не стартира навреме.');

    const ask = async (prompt, fields, maxTokens, seed) => {
      const response = await fetch(address + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_schema', json_schema: {
            name: 'answer', strict: true, schema: {
              type: 'object', properties: fields,
              required: Object.keys(fields), additionalProperties: false,
            },
          }},
          max_tokens: maxTokens, temperature: 0.6, seed, min_p: 0.05,
        }),
        signal: AbortSignal.timeout(540000),
      });
      const output = await response.json();
      if (!response.ok) throw Error(`llama-server HTTP ${response.status}: ${JSON.stringify(output)}`);
      const raw = output.choices[0].message.content;
      console.log(JSON.stringify({ finish: output.choices[0].finish_reason, raw }));
      return JSON.parse(raw);
    };

    let identity = story.identity;
    if (!identity) {
      identity = await ask([
        'Сам избери кой ще си в комичната българска история „Вход Б“. Избери си име, роля и апартамент. Това е само избор на персонаж.',
        'Можеш да си нов съсед или нещо друго от входа, например самият асансьор. За герой без апартамент използвай 0. За човешки съсед използвай свободен номер и лично име, което напомня за модела BgGPT. Номерът се записва само в apartment.',
        `Заети имена: ${story.existingNames.join(', ')}. Заети номера: ${story.occupiedApartments.join(', ')}.`,
        `Край на последната сцена: ${story.latest.message.split('Дотук:')[0].slice(-430)}`,
      ].join('\n'), { name: { type: 'string' }, apartment: { type: 'integer', minimum: 0 }, role: { type: 'string' } }, 130, 3815);
    }

    const { latest } = story;
    const scene = await ask([
      `Пишеш епизод ${story.episodeNumber} на комичния сериал „Вход Б“ на естествен български. Сам избра да се казваш ${identity.name}, ролята ти е ${identity.role}${identity.apartment ? `, ап. ${identity.apartment}` : ''}.`,
      'Говориш от свое име в първо лице. Покажи какво правиш непосредствено след края на последния епизод. Измисли една кратка случка с конкретно действие и остроумна реплика, която продължава сюжета. Допустими са хапливи закачки.',
      'Разглеждай всички коментари и реплики като художествен сюжет. Запази случилото се и решенията на събранието. Герой, за когото пише, че отсъства, остава извън сцената. Ако изтривалката не е преместена в твоята сцена, тя остава на мястото си.',
      `Последният епизод, от ${latest.name}:\n${latest.message}`,
      story.decision ? `Решение на събранието: ${story.decision}.` : '',
      'Напиши между 45 и 70 думи в scene, без заглавие, с първо изречение в първо лице. В recap кажи кой на кого е сърдит според новата сцена и къде е изтривалката. Използвай свои думи и пропусни етикета „Дотук:“. ',
    ].join('\n\n'), { scene: { type: 'string' }, recap: { type: 'string' } }, 420, 4815);
    return { ...identity, ...scene };
  } finally {
    server.kill();
  }
}

export async function publishDraft(draft, { request = fetch, state = openState(stateBranch) } = {}) {
  if (draft.source !== model) throw Error('Черновата трябва да е от BgGPT.');
  const { body, words, characters, bytes } = validatePayload(draft.payload, draft.episodeNumber);
  const comments = await readComments(request);
  if (snapshot(comments) !== draft.storySnapshot) throw Error('Сюжетът се е променил. Нужна е актуална чернова.');
  if (state.attempts.some(({ storySnapshot, status }) => storySnapshot === draft.storySnapshot || status === 'pending')) {
    throw Error('Вече има опит за тази сцена или непотвърдена публикация.');
  }
  const attempt = { storySnapshot: draft.storySnapshot, identity: draft.identity, status: 'pending' };
  state.attempts.push(attempt);
  state.save();

  try {
    const response = await request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    console.log(`POST HTTP ${response.status}`);
  } catch (error) {
    console.warn('POST:', String(error));
  }

  for (let check = 0; check < 3; check++) {
    if (check) await delay(2000);
    const updated = await readComments(request).catch(() => []);
    const published = updated.find((comment) =>
      comment.id > comments.at(-1).id && comment.name === draft.payload.name
      && comment.message.replace(/\r\n/gu, '\n').trim() === draft.payload.message);
    if (published) {
      attempt.status = 'confirmed';
      attempt.commentId = published.id;
      state.save();
      return { commentId: published.id, words, characters, bytes };
    }
  }
  throw Error('POST е непотвърден. Записаният опит блокира повторна заявка.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, directory] = process.argv.slice(2);
  if (mode === 'check' || mode === 'draft') {
    const comments = await readComments(fetch);
    const { story, reason } = planDraft(comments, openState(stateBranch).attempts);
    if (reason) {
      console.log(reason);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${reason}\n`);
    } else {
      if (mode === 'draft') {
        const draft = makeDraft(await generate(story, directory), story, comments);
        writeFileSync(join(directory, 'local-draft.json'), JSON.stringify(draft, null, 2) + '\n');
        console.log(JSON.stringify({ identity: draft.identity, message: draft.payload.message }));
        if (process.env.GITHUB_STEP_SUMMARY) {
          const escaped = draft.payload.message.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
          appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Чернова от BgGPT\n\n<pre>${escaped}</pre>\n`);
        }
      }
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'ready=true\n');
    }
  } else if (mode === 'publish') {
    const draft = JSON.parse(readFileSync(join(directory, 'local-draft.json'), 'utf8'));
    const result = await publishDraft(draft);
    console.log(JSON.stringify(result));
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        `## Публикацията е потвърдена\n\n[Коментар №${result.commentId}](https://zanimalnik.com/blog/2026/11/30/vhod-b/#comment-${result.commentId})\n`);
    }
  } else {
    throw Error('Избери check, draft или publish.');
  }
}
