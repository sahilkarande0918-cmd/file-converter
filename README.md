# File-Converter

**Live:** https://file-converter-studio.vercel.app

Convert, compress and edit any file: PDF, Word, PowerPoint, Excel, images, video and audio.
Everything runs **in the browser** (WebAssembly), so files are never uploaded and there is no
server-side size cap. Works on iPhone, Android, iPad and every desktop browser.

## Tools (46)

| Area | Tools |
| --- | --- |
| Universal | Convert Anything, File Compressor (any file, any size) |
| Organize PDF | Merge, Split/Extract, Remove pages, Organize (drag thumbnails), Rotate, Repair |
| Convert | PDF ⇄ Word / PowerPoint / Excel, PDF → Text, PDF ⇄ JPG, HTML → PDF, Scan to PDF (camera), OCR |
| Edit & Sign | Edit PDF, Sign PDF, Page numbers, Watermark, Crop, Compare |
| Security | Protect (AES-256), Unlock, Redact (true removal) |
| Video & Audio | Video/Audio converter, MOV → MP4, Video → MP3/GIF, Compress video/audio, Trim, Mute |
| Image | Convert (JPG/PNG/WEBP/AVIF/BMP/ICO), HEIC → JPG, Resize, Compress, Remove Background (on-device AI) |
| Share | Send to Device (QR code, peer-to-peer), Receive |

## Signature features

- **Make it fit** — every compressor can target a size (Gmail 25 MB, WhatsApp 16 MB, custom). Video/audio
  pick a bitrate from the duration and re-encode tighter if needed; images search scale × quality; PDFs keep
  text until only flattening can fit.
- **Send to Device** — QR code / 8-letter code; files stream device-to-device over encrypted WebRTC
  (PeerJS's free broker only introduces the devices).
- **Remove Background** — ormbg (Apache-2.0) or MODNet via transformers.js, WebGPU with automatic CPU fallback.

## AI Detector & Humanizer (`/ai-checker`)

- **Detection on-device:** TMR RoBERTa (MIT; RAID AUROC 99.3% incl. paraphrase attacks) scores each
  passage; a stylometry engine (sentence rhythm, AI-phrase density, transitions, contractions) explains *why*.
  Optional second opinion: Mozilla Fakespot RoBERTa (Apache-2.0). Reads PDF, DOCX, PPTX, HTML, TXT/MD, images (OCR).
- **Humanize:** only flagged paragraphs go to `/api/humanize` (Vercel function → Groq free API, `GROQ_API_KEY`);
  headings, lists, short lines, numbers, dates and citations are preserved, rewrites that drop a fact are rejected,
  then the text is re-scored (up to 3 rounds). DOCX is written back into the original file (styles, tables, images kept).
- **Extras:** sentence heatmap with reasons, per-paragraph and rhythm charts, before/after across three engines,
  word-level diff, "Is this my writing?" style match, downloadable report, cross-document similarity (plagiarism).
- **Measured limits:** humanizing drops standard detectors a lot (Fakespot 100→5–63%) but the robust detector stays
  ~98–99%, as Turnitin-class tools likely would; formal reference writing can be over-flagged (a 2021 Wikipedia
  article scored 94%). The UI says so instead of promising "undetectable".

Local dev: put `GROQ_API_KEY=...` in `.env.local`; `npm run dev` serves `/api` too.

## How it works

- **Vite + React** static site, deployed on Vercel (every push to `main` redeploys).
- PDF: `@cantoo/pdf-lib` (edit/encrypt) + `pdfjs-dist` (render/text).
- Office: `docx`, `pptxgenjs`, SheetJS, `docx-preview`, `pptx-preview`, `html2canvas`.
- Media: `ffmpeg.wasm` (single-thread core from CDN; inputs mounted with WORKERFS).
- OCR: `tesseract.js`. Images: canvas, `heic2any`, `upng-js`. Zip: `fflate` (streaming).
- Smooth scroll: Lenis + transform-only parallax (disabled for reduced-motion users).

## Known limits

- "No size limit" means no upload limit: very large media is bounded by the device's memory
  (ffmpeg.wasm output lives in memory; ~2 GB per output on desktop, less on phones).
- Word/PowerPoint/Excel/HTML → PDF output is rendered pages (text not selectable). Run OCR PDF
  afterwards to make it searchable.
- Legacy `.doc` / `.ppt` aren't supported (save as `.docx` / `.pptx`). HTML → PDF takes a saved
  `.html` file, not a URL.

```bash
npm install
npm run dev               # http://localhost:5173
npm run build             # static site in dist/
node scripts/check.mjs    # self-check for pure helpers
```
