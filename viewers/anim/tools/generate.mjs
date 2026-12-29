// Turns a recording into a real-looking video with an AI model on the Runway API. COSTS MONEY, one take per call:
// 8 s cost $0.64 with muse (the default) and $3.84 with seedance, which also counts the seconds of the recording.
//   node --env-file=.env tools/generate.mjs videos/hop-side.mp4 --prompt prompts/hop.txt [--image prompts/hop.jpg] [--model seedance]
// The recording is @Video1 in the prompt, the images are @Image1, @Image2. It must be 16:9 and 4 to 10 s long: the model drifts after that.
// The take goes to videos/takes/, with its prompt and price in a JSON file beside it.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parseArgs } from 'node:util';

const API = 'https://api.dev.runwayml.com/v1', POLL = 6000;
// Credits (one cent each) for a second of 720p and for a second of the recording.
const MODELS = { muse: { id: 'muse_video_2', out: 8, ref: 0 }, seedance: { id: 'seedance2_6', out: 32, ref: 16 } };
const TYPES = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
const { values: o, positionals: [video] } = parseArgs({ allowPositionals: true, options: { prompt: { type: 'string' }, image: { type: 'string', multiple: true, default: [] }, model: { type: 'string', default: 'muse' } } });
if (!video || !o.prompt) throw new Error('Name a video and a --prompt file');
const model = MODELS[o.model];
if (!model) throw new Error(`--model is one of ${Object.keys(MODELS).join(', ')}`);

const headers = { Authorization: `Bearer ${process.env.RUNWAYML_API_SECRET}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' };
async function call(path, body) {
  const answer = await fetch(API + path, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
  return answer.json();
}
async function upload(file) {
  const { uploadUrl, fields, runwayUri } = await call('/uploads', { filename: basename(file), type: 'ephemeral' });
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('file', new Blob([await readFile(file)], { type: TYPES[extname(file)] }), basename(file));
  const answer = await fetch(uploadUrl, { method: 'POST', body: form });
  if (!answer.ok) throw new Error(`upload of ${file}: ${answer.status} ${await answer.text()}`);
  return runwayUri;
}

const promptText = (await readFile(o.prompt, 'utf8')).trim();
const duration = Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video])));
const references = [];
for (const image of o.image) references.push({ uri: await upload(image) });
const referenceVideos = [{ type: 'video', uri: await upload(video) }];

const dir = 'videos/takes';
await mkdir(dir, { recursive: true });
const name = basename(video, '.mp4'), taken = (await readdir(dir)).filter((f) => f.startsWith(`${name}-${o.model}-`) && f.endsWith('.json')).length;
const take = join(dir, `${name}-${o.model}-${taken + 1}`);
const { id } = await call('/text_to_video', { model: model.id, promptText, ratio: '1280:720', duration, references, referenceVideos });
const note = { id, model: model.id, video, images: o.image, duration, dollars: (duration * (model.out + model.ref)) / 100, promptText };
// The task is paid from here on: its id is on the disk before anything else can fail.
await writeFile(`${take}.json`, JSON.stringify(note, null, 2));
console.log(`task ${id}, ${duration} s, $${note.dollars}`);

let task;
do {
  await new Promise((done) => { setTimeout(done, POLL); });
  task = await call(`/tasks/${id}`);
} while (['PENDING', 'THROTTLED', 'RUNNING'].includes(task.status));
if (task.status !== 'SUCCEEDED') {
  await writeFile(`${take}.json`, JSON.stringify({ ...note, status: task.status, failure: task.failure, failureCode: task.failureCode }, null, 2));
  throw new Error(`${task.status}: ${task.failure} (${task.failureCode})`);
}
await writeFile(`${take}.mp4`, Buffer.from(await (await fetch(task.output[0])).arrayBuffer()));
console.log(`${take}.mp4`);
