// CLIP image encoder + sentence-transformers/clip-ViT-B-32-multilingual-v1
// (Apache-2.0). Text is encoded locally. Only the image vectors are cached on disk.
import fs from 'node:fs';
import path from 'node:path';
import { tx } from '../../shared/i18n';
import { modelsDir } from '../bins';
import { readExtra, writeExtra } from '../highlights';
import { CLIP, clipFrames, downloadClipModel, embedFrames } from './clip';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
const base = 'https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/58edf8cada9e398793dca955574a48cbb7f18be2/';
const files = [
  { file: 'vision-vocab.txt', url: base + 'vocab.txt', size: 995526, sha256: 'fe0fda7c425b48c516fc8f160d594c8022a0808447475c1a7c6d6479763f310c' },
  { file: 'vision-dense.safetensors', url: base + '2_Dense/model.safetensors', size: 1572984, sha256: 'd12568dc7300970a4d3dbb49068ad16cd89b99840b74b026f8e48071e9414f74' },
  { file: 'vision-text.onnx', url: base + 'onnx/model_quint8_avx2.onnx', size: 135377779, sha256: 'fbc8fbeaa5237d96bd1bf430057c70d34de8334a463e933a5faa305f6caeed9c' },
];
const D = 512, H = 768;

// Cased WordPiece. Never pass an overlength sequence to the text encoder.
export function wordPieces(query: string, vocab: Map<string, number>) {
  const tokens: number[] = [];
  const words = query.slice(0, 1000).normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[\p{P}\p{Script=Han}!-/:-@[-\x60{-~]/gu, ' $& ').trim().split(/\s+/);
  for (const word of words) {
    if (!word) continue;
    const sub: number[] = [];
    let i = 0;
    while (i < word.length && word.length <= 100) {
      let j = word.length;
      for (; j > i; j--) {
        const id = vocab.get((i ? '##' : '') + word.slice(i,j));
        if (id !== undefined) { sub.push(id); break; }
      }
      if (j === i) break;
      i = j;
    }
    tokens.push(...(i === word.length ? sub : [vocab.get('[UNK]')!]));
    if (tokens.length >= 126) break;
  }
  return [vocab.get('[CLS]')!, ...tokens.slice(0,126), vocab.get('[SEP]')!];
}

let last: { query: string; vector: Float32Array } | undefined;
async function encode(query: string) {
  if (last?.query === query) return last.vector;
  const file = (i: number) => path.join(modelsDir(), files[i].file);
  const vocab = new Map((await fs.promises.readFile(file(0),'utf8')).split(/\r?\n/).map((token, i) => [token,i]));
  const ids = wordPieces(query, vocab);
  const model = await ort.InferenceSession.create(file(2), { executionProviders: ['cpu'], intraOpNumThreads: 3 });
  try {
    const shape = [1,ids.length];
    const output = await model.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),
    });
    const data = output.last_hidden_state.data as Float32Array;
    const mean = new Float32Array(H);
    for (let i=0; i<data.length; i++) mean[i % H] += data[i] / ids.length;
    const raw = await fs.promises.readFile(file(1));
    const offset = 8 + raw.readUInt32LE(0);
    if (raw.length - offset !== D*H*4 || data.length !== H*ids.length) throw Error(tx('Проверь файлы Kadro Vision'));
    const projection = new Float32Array(raw.buffer, raw.byteOffset + offset, D*H);
    const vector = new Float32Array(D);
    for (let i=0; i<D; i++) {
      let v = 0;
      for (let j=0; j<H; j++) v += mean[j] * projection[i*H+j];
      vector[i] = v;
    }
    const norm = Math.hypot(...vector) || 1;
    for (let i=0; i<D; i++) vector[i] /= norm;
    last = { query, vector };
    return vector;
  } finally { await model.release(); }
}

// One signed byte per dimension, per-frame scale cancelled by cosine normalization.
function quantize(row: Float32Array) {
  let peak = 1e-8;
  for (const value of row) peak = Math.max(peak,Math.abs(value));
  return Buffer.from(Int8Array.from(row, value => Math.round(value * 127 / peak)));
}
export async function searchFrames(file: string, duration: number, query: string, light: boolean, signal: AbortSignal,
  onProgress: (progress: number, label: string) => void) {
  const check = () => { if (signal.aborted) throw Error(tx('Отменено')); };
  if (!query.trim() || !Number.isFinite(duration) || duration <= 0) throw Error(tx('Нужны описание и видео'));
  const all = [CLIP,...files];
  for (const [i, model] of all.entries()) {
    check();
    await downloadClipModel(model, p => onProgress(.25 * (i+p)/all.length, tx('Загружаю модели Kadro Vision')), signal);
  }
  check();
  onProgress(.26,tx('Разбираю запрос'));
  const vector = await encode(query.trim());
  check();
  const step = Math.max(light ? 2 : 1, Math.ceil(duration / (light ? 1200 : 3600)));
  const tag = 'vision2:' + step;
  const saved = readExtra<string>(file,tag);
  let rows = typeof saved === 'string' ? Buffer.from(saved,'base64') : Buffer.alloc(0);
  if (!rows.length || rows.length % D) {
    const chunks: Buffer[] = [];
    const batch: Buffer[] = [];
    const flush = async () => {
      if (!batch.length) return;
      check();
      const embeddings = await embedFrames(batch);
      check();
      for (let j=0; j<batch.length; j++) chunks.push(quantize(embeddings.subarray(j*D,(j+1)*D)));
      batch.length = 0;
      onProgress(.28+.7*Math.min(1,chunks.length*step/duration),tx('Индексирую кадры'));
    };
    for await (const image of clipFrames(file, 1/step, false, signal)) {
      batch.push(image);
      if (batch.length >= (light ? 2 : 8)) await flush();
    }
    await flush();
    if (!chunks.length) throw Error(tx('Не удалось прочитать кадры'));
    rows = Buffer.concat(chunks);
    writeExtra(file,tag,rows.toString('base64'));
  }
  const scores: number[] = [];
  const signed = new Int8Array(rows.buffer, rows.byteOffset, rows.length);
  for (let i=0; i<rows.length; i+=D) {
    let dot = 0, norm = 0;
    for (let j=0; j<D; j++) {
      const x = signed[i+j];
      dot += x*vector[j]; norm += x*x;
    }
    scores.push(dot / (Math.sqrt(norm) || 1));
  }
  check();
  onProgress(1,tx('Поиск завершён'));
  return { scores, step };
}
