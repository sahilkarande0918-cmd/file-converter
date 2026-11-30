import { base, blobOf, ext } from './util.js'

// FFmpeg compiled to WebAssembly (single-thread core: no special COOP/COEP headers needed,
// works on iOS/Android). Input files are mounted with WORKERFS, so they're read lazily
// instead of being copied into wasm memory.
// ponytail: single-thread core; switch to @ffmpeg/core-mt + COOP/COEP headers for ~2x speed.
const CORE = ['https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm', 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm']
let ready
async function ffmpeg(progress) {
  if (!ready) {
    ready = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg')
      const { toBlobURL } = await import('@ffmpeg/util')
      const ff = new FFmpeg()
      let lastErr
      for (const base of CORE) {
        try {
          progress?.(0.01, 'Downloading video engine (~30 MB, once)…')
          await ff.load({ coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'), wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm') })
          return ff
        } catch (e) { lastErr = e }
      }
      throw new Error(`Couldn't load the video engine (${lastErr?.message || 'network error'}). Check your connection and retry.`)
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

let jobId = 0
// Run one ffmpeg job on one input file → output bytes.
async function run(file, makeArgs, outExt, progress, label) {
  const ff = await ffmpeg(progress)
  const dir = `/job${++jobId}`
  const out = `/out${jobId}.${outExt}`
  const logs = []
  const onLog = ({ message }) => { logs.push(message); if (logs.length > 200) logs.shift() }
  const onProg = ({ progress: p }) => p >= 0 && p <= 1 && progress(p, label)
  ff.on('log', onLog)
  ff.on('progress', onProg)
  await ff.createDir(dir)
  await ff.mount('WORKERFS', { files: [file] }, dir)
  try {
    const input = `${dir}/${file.name}`
    const args = [...(await makeArgs(input, ff, logs)), out]
    const code = await ff.exec(['-hide_banner', '-y', ...args])
    if (code !== 0) throw new Error(friendly(logs))
    const data = await ff.readFile(out)
    if (!data?.length) throw new Error(friendly(logs))
    return data
  } finally {
    ff.off('log', onLog)
    ff.off('progress', onProg)
    await ff.deleteFile(out).catch(() => {})
    await ff.unmount(dir).catch(() => {})
    await ff.deleteDir(dir).catch(() => {})
  }
}

function friendly(logs) {
  const tail = logs.slice(-8).join(' ')
  if (/Invalid data found|could not find codec|moov atom not found/i.test(tail)) return "This file's format couldn't be read. It may be damaged or use an unsupported codec."
  if (/memory|OOM|Aborted/i.test(tail)) return 'Your device ran out of memory. Try a smaller output resolution or a shorter clip.'
  if (/does not contain any stream|Output file is empty|matches no streams/i.test(tail)) return 'This file has no audio/video stream for that output.'
  return `Conversion failed: ${logs.slice(-2).join(' ').slice(0, 200) || 'unknown error'}`
}

// Probe codecs by running ffmpeg with no output (it lists streams in the log, then errors).
async function probe(ff, input, logs) {
  const start = logs.length
  await ff.exec(['-hide_banner', '-i', input]).catch(() => {})
  const text = logs.slice(start).join('\n')
  return { video: text.match(/Video: (\w+)/)?.[1], audio: text.match(/Audio: (\w+)/)?.[1] }
}

export const VIDEO = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif']
export const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']
const AUDIO_ARGS = {
  mp3: ['-c:a', 'libmp3lame', '-q:a', '2'],
  wav: ['-c:a', 'pcm_s16le'],
  m4a: ['-c:a', 'aac', '-b:a', '192k'],
  aac: ['-c:a', 'aac', '-b:a', '192k', '-f', 'adts'],
  ogg: ['-c:a', 'libvorbis', '-q:a', '5'],
  flac: ['-c:a', 'flac'],
  opus: ['-c:a', 'libopus', '-b:a', '128k'],
}
const H264 = (crf = 23) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p']
const EVEN = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

function videoArgs(fmt, info, fast) {
  const copyV = fast && info.video === 'h264' && ['mp4', 'mov', 'mkv'].includes(fmt)
  const copyA = copyV && ['aac', 'mp3'].includes(info.audio)
  const audio = info.audio ? (copyA ? ['-c:a', 'copy'] : ['-c:a', fmt === 'webm' ? 'libvorbis' : fmt === 'avi' ? 'libmp3lame' : 'aac', '-b:a', '160k']) : ['-an']
  if (fmt === 'gif') return ['-vf', 'fps=12,scale=min(640\\,iw):-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', '-an']
  if (fmt === 'webm') return ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2M', '-vf', EVEN, ...audio]
  if (fmt === 'avi') return ['-c:v', 'mpeg4', '-q:v', '4', ...audio]
  const v = copyV ? ['-c:v', 'copy'] : [...H264(), '-vf', EVEN]
  return [...v, ...audio, ...(fmt === 'mp4' || fmt === 'mov' ? ['-movflags', '+faststart'] : [])]
}

export async function convertMedia(files, { format, fast = true }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    const label = `Converting ${f.name}${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}`
    const p = (x, l) => progress((i + x) / files.length, l || label)
    const data = await run(f, async (input, ff, logs) => {
      if (AUDIO.includes(format)) return ['-i', input, '-vn', ...AUDIO_ARGS[format]]
      const info = await probe(ff, input, logs)
      if (!info.video) throw new Error(`"${f.name}" has no video track — pick an audio format instead.`)
      return ['-i', input, ...videoArgs(format, info, fast)]
    }, format, p, label)
    out.push({ name: `${base(f.name)}.${format}`, blob: blobOf(data, format) })
  }
  return out
}

const VLEVEL = { low: { crf: 26, h: 1080, a: '128k' }, recommended: { crf: 30, h: 720, a: '96k' }, extreme: { crf: 35, h: 480, a: '64k' } }

export async function compressVideo(files, { level }, progress) {
  const L = VLEVEL[level] || VLEVEL.recommended
  const out = []
  for (const [i, f] of files.entries()) {
    const label = `Compressing ${f.name}`
    const data = await run(f, (input) => ['-i', input, ...H264(L.crf), '-vf', `scale=-2:min(${L.h}\\,trunc(ih/2)*2)`, '-c:a', 'aac', '-b:a', L.a, '-movflags', '+faststart'], 'mp4', (x, l) => progress((i + x) / files.length, l || label), label)
    out.push({ name: `${base(f.name)}_compressed.mp4`, blob: data.length < f.size ? blobOf(data, 'mp4') : f })
  }
  return out
}

const ALEVEL = { low: '160k', recommended: '112k', extreme: '64k' }

export async function compressAudio(files, { level }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    const label = `Compressing ${f.name}`
    const data = await run(f, (input) => ['-i', input, '-vn', '-c:a', 'libmp3lame', '-b:a', ALEVEL[level] || '112k'], 'mp3', (x) => progress((i + x) / files.length, label), label)
    out.push({ name: `${base(f.name)}_compressed.mp3`, blob: data.length < f.size ? blobOf(data, 'mp3') : f })
  }
  return out
}

const ts = (s) => String(s || '').trim()
export async function trimMedia([f], { start, end }, progress) {
  const e = ext(f.name) || 'mp4'
  const data = await run(f, (input) => ['-ss', ts(start) || '0', ...(ts(end) ? ['-to', ts(end)] : []), '-i', input, '-c', 'copy', '-avoid_negative_ts', 'make_zero'], e, progress, 'Cutting…')
  return [{ name: `${base(f.name)}_trimmed.${e}`, blob: blobOf(data, e) }]
}

export async function muteVideo(files, _, progress) {
  const out = []
  for (const f of files) {
    const e = ext(f.name) || 'mp4'
    const data = await run(f, (input) => ['-i', input, '-an', '-c:v', 'copy'], e, progress, `Removing audio from ${f.name}`)
    out.push({ name: `${base(f.name)}_muted.${e}`, blob: blobOf(data, e) })
  }
  return out
}
