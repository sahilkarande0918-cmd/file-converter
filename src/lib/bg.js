import { base } from './util.js'
import { loadImage, canvas, toBlob } from './image.js'

// On-device background removal with transformers.js. Models download once, then the browser caches them.
//  - 'best': ormbg (Apache-2.0, ISNet) — any subject: products, pets, people. 44 MB (CPU) / 88 MB (GPU).
//  - 'fast': MODNet (Apache-2.0) — people/portraits only. ~7–13 MB.
const MODELS = {
  best: { id: 'onnx-community/ormbg-ONNX', dtype: { webgpu: 'fp16', wasm: 'q8' } },
  fast: { id: 'Xenova/modnet', dtype: { webgpu: 'fp16', wasm: 'q8' } },
}
const cache = {}

async function hasWebGPU() {
  try { return !!(navigator.gpu && (await navigator.gpu.requestAdapter())) } catch { return false }
}

async function load(kind, progress, forceWasm = false) {
  const device = !forceWasm && (await hasWebGPU()) ? 'webgpu' : 'wasm'
  const key = `${kind}:${device}`
  if (cache[key]) return cache[key]
  const T = await import('@huggingface/transformers')
  T.env.allowLocalModels = false
  const M = MODELS[kind]
  const bytes = {}
  const progress_callback = (e) => {
    if (e.status !== 'progress' || !e.total) return
    bytes[e.file] = [e.loaded, e.total]
    const [l, t] = Object.values(bytes).reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0])
    progress(0.02 + (l / t) * 0.6, t > 2e6 ? `Downloading AI model (${Math.round(t / 1e6)} MB, first time only)…` : 'Downloading AI model…')
  }
  const segment = await T.pipeline('background-removal', M.id, { device, dtype: M.dtype[device], progress_callback })
  return (cache[key] = { T, segment, device })
}

// Some GPUs (many phones) can't run every layer on WebGPU — fall back to the CPU build once.
async function cutout(kind, image, progress) {
  let s = await load(kind, progress)
  const first = (r) => (Array.isArray(r) ? r[0] : r)
  try { return first(await s.segment(image)) } catch (e) {
    if (s.device !== 'webgpu') throw e
    progress(null, 'Your GPU can’t run this model — switching to CPU (slower)…')
    s = await load(kind, progress, true)
    return first(await s.segment(image))
  }
}

export async function removeBackground(files, { quality = 'best', bg = 'transparent', color = '#ffffff' }, progress) {
  progress(0.01, 'Starting AI engine…')
  const { T } = await load(quality, progress)
  const out = []
  for (const [i, f] of files.entries()) {
    progress(0.65 + (i / files.length) * 0.33, `Removing background · ${f.name}`)
    // Normalize any input (HEIC, EXIF-rotated JPG, huge photos) through a canvas first.
    const bmp = await loadImage(f)
    const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height))
    const [c, x] = canvas(bmp.width * k, bmp.height * k)
    x.drawImage(bmp, 0, 0, c.width, c.height)
    const result = await cutout(quality, await T.RawImage.fromBlob(await toBlob(c)), progress)
    const [cut, cutX] = canvas(result.width, result.height)
    cutX.drawImage(result.toCanvas(), 0, 0) // toCanvas() may be an OffscreenCanvas (no toBlob)
    let final = cut
    if (bg !== 'transparent') {
      const [c2, x2] = canvas(cut.width, cut.height)
      x2.fillStyle = bg === 'white' ? '#ffffff' : color
      x2.fillRect(0, 0, c2.width, c2.height)
      x2.drawImage(cut, 0, 0)
      final = c2
    }
    const jpg = bg !== 'transparent'
    out.push({ name: `${base(f.name)}_no-bg.${jpg ? 'jpg' : 'png'}`, blob: await toBlob(final, jpg ? 'image/jpeg' : 'image/png', 0.92) })
  }
  return out
}
