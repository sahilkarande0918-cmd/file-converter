import { lazy as lazyComponent } from 'react'
import { targetsFor } from '../lib/universal.js'

// Every tool = metadata + a lazily-loaded run(files, opts, progress) → [{ name, blob }].
// Heavy libraries are only downloaded when a tool actually runs.
const lazy = (load, fn) => async (...args) => (await load())[fn](...args)
const image = () => import('../lib/image.js')
const pdf = () => import('../lib/pdf.js')
const office = () => import('../lib/office.js')
const media = () => import('../lib/media.js')
const uni = () => import('../lib/universal.js')
const PageGrid = lazyComponent(() => import('../components/PageGrid.jsx'))
const PdfEditor = lazyComponent(() => import('../components/PdfEditor.jsx'))

export const CATS = [
  ['all', 'All'],
  ['pdf', 'Organize PDF'],
  ['convert', 'Convert'],
  ['edit', 'Edit & Sign'],
  ['secure', 'Security'],
  ['media', 'Video & Audio'],
  ['image', 'Image'],
  ['compress', 'Compress'],
]

const PDF = '.pdf,application/pdf'
const RANGES_HELP = 'e.g. 1-3, 5, 8-'
const VIDEO_ACCEPT = 'video/*,.mov,.mkv,.avi,.wmv,.flv,.3gp,.m4v,.mts,.m2ts,.ts,.vob,.ogv'
const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.wma,.amr,.aiff,.caf'
const LEVELS = { key: 'level', label: 'Compression', type: 'select', choices: [['low', 'Light'], ['recommended', 'Recommended'], ['extreme', 'Extreme']], default: 'recommended' }
// Target-size compression: pick where the file must fit and we search for the best quality that does.
const SIZE_OPTS = [
  { key: 'target', label: 'Make it fit', type: 'select', choices: [['', 'Best balance'], ['25', 'Gmail · 25 MB'], ['16', 'WhatsApp · 16 MB'], ['10', '10 MB'], ['5', '5 MB'], ['1', '1 MB'], ['custom', 'Custom size']], default: '' },
  { key: 'customMB', label: 'Maximum size (MB)', type: 'number', default: 8, when: (o) => o.target === 'custom' },
  { ...LEVELS, when: (o) => !o.target },
]
const fixed = (key, value) => ({ key, default: value, when: () => false })
const VIDEO_OUT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif', 'mp3', 'wav', 'm4a']
const AUDIO_OUT = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']
const ext0 = (files) => (files[0]?.name.split('.').pop() || 'file').toLowerCase()
const IMG_ACCEPT = 'image/*,.heic,.heif,.avif,.webp,.bmp,.tif,.tiff,.ico,.svg'

export const TOOLS = [
  {
    id: 'ai-checker', href: '/ai-checker', name: 'AI Detector & Humanizer', badge: 'AI', color: '#a855f7', cat: 'edit', cats: ['convert'],
    desc: 'See how AI-written a document looks, sentence by sentence — then humanize it and watch the score drop.',
  },
  {
    id: 'send', href: '/send', name: 'Send to Device', badge: 'QR', color: '#2f7cf6', cat: 'convert',
    desc: 'Scan a QR code to beam files straight to your phone or laptop — no upload, no limit.',
  },
  {
    id: 'converter', name: 'Convert Anything', badge: 'ANY', color: '#111111', cat: 'convert',
    desc: 'Drop any file — PDF, Office, image, video, audio, spreadsheet — and pick the format you need.',
    multiple: true, to: (o) => o.format || 'file', action: 'Convert',
    options: [{ key: 'format', label: 'Convert to', type: 'select', choices: (o, files) => targetsFor(files), default: '' }],
    run: lazy(uni, 'convertAny'),
  },
  {
    id: 'compress', name: 'File Compressor', badge: 'MIN', color: '#22a35a', cat: 'compress',
    desc: 'Shrink any file of any size — videos, images, PDFs, Office docs, audio or anything else.',
    multiple: true, to: (o, files) => ext0(files), showSaving: true, action: 'Compress',
    options: SIZE_OPTS,
    note: 'Media is re-encoded smartly; other files are packed into a maximum-compression .zip.',
    run: lazy(uni, 'compressAny'),
  },
  {
    id: 'merge-pdf', name: 'Merge PDF', badge: 'MRG', color: '#e5322d', cat: 'pdf',
    desc: 'Combine PDFs in the order you want into one single document.',
    accept: PDF, multiple: true, min: 2, to: 'pdf', run: lazy(pdf, 'merge'),
  },
  {
    id: 'split-pdf', name: 'Split PDF', badge: 'SPL', color: '#ff7a1a', cat: 'pdf',
    desc: 'Separate pages or page ranges into independent PDF files.',
    accept: PDF, to: 'pdf',
    options: [
      { key: 'mode', label: 'Split by', type: 'select', choices: [['ranges', 'Custom ranges'], ['every', 'Every N pages'], ['all', 'Every page']], default: 'ranges' },
      { key: 'ranges', label: `Page ranges (${RANGES_HELP})`, default: '1-2', when: (o) => o.mode === 'ranges' },
      { key: 'single', label: 'Merge all ranges into one PDF (extract pages)', type: 'checkbox', default: false, when: (o) => o.mode === 'ranges' },
      { key: 'every', label: 'Pages per file', type: 'number', default: 1, when: (o) => o.mode === 'every' },
    ],
    run: lazy(pdf, 'split'),
  },
  {
    id: 'compress-pdf', name: 'Compress PDF', badge: 'CMP', color: '#22a35a', cat: 'compress', cats: ['pdf'],
    desc: 'Shrink PDF file size while keeping text sharp and selectable.',
    accept: PDF, multiple: true, to: 'pdf', showSaving: true,
    options: SIZE_OPTS,
    note: 'Images inside the PDF are recompressed; text and vector graphics stay untouched.',
    run: lazy(pdf, 'compress'),
  },
  {
    id: 'organize-pdf', name: 'Organize PDF', badge: 'ORG', color: '#8b5cf6', cat: 'pdf',
    desc: 'Sort, rotate and delete pages visually — drag thumbnails into place.',
    accept: PDF, to: 'pdf', editor: PageGrid, action: 'Save PDF', run: lazy(pdf, 'organize'),
  },
  {
    id: 'remove-pages', name: 'Remove Pages', badge: 'DEL', color: '#ef4444', cat: 'pdf',
    desc: 'Delete the pages you don’t need from a PDF.',
    accept: PDF, to: 'pdf',
    options: [{ key: 'ranges', label: `Pages to remove (${RANGES_HELP})`, default: '1' }],
    run: lazy(pdf, 'removePages'),
  },
  {
    id: 'rotate-pdf', name: 'Rotate PDF', badge: 'ROT', color: '#0ea5e9', cat: 'pdf',
    desc: 'Rotate all pages or just the ones you choose.',
    accept: PDF, multiple: true, to: 'pdf',
    options: [
      { key: 'angle', label: 'Rotate', type: 'select', choices: [[90, '90° →'], [180, '180°'], [270, '90° ←']], default: 90 },
      { key: 'ranges', label: 'Only these pages (blank = all)', default: '', placeholder: RANGES_HELP },
    ],
    run: lazy(pdf, 'rotate'),
  },
  {
    id: 'repair-pdf', name: 'Repair PDF', badge: 'FIX', color: '#f59e0b', cat: 'pdf',
    desc: 'Recover data from damaged or corrupt PDF files.',
    accept: PDF, multiple: true, to: 'pdf', run: lazy(pdf, 'repair'),
  },
  {
    id: 'pdf-to-jpg', name: 'PDF to JPG', badge: 'JPG', color: '#f5b400', cat: 'convert', cats: ['image'],
    desc: 'Turn every PDF page into a high-quality JPG or PNG image.',
    accept: PDF, to: (o) => o.format,
    options: [
      { key: 'format', label: 'Image format', type: 'select', choices: ['jpg', 'png'], default: 'jpg' },
      { key: 'dpi', label: 'Resolution', type: 'select', choices: [[96, 'Screen'], [150, 'Standard'], [300, 'Print']], default: 150 },
    ],
    run: lazy(pdf, 'toImages'),
  },
  {
    id: 'jpg-to-pdf', name: 'JPG to PDF', badge: 'PDF', color: '#e5322d', cat: 'convert', cats: ['image'],
    desc: 'Convert JPG, PNG, WEBP and other images to PDF in seconds.',
    accept: IMG_ACCEPT, multiple: true, to: 'pdf',
    options: [
      { key: 'size', label: 'Page size', type: 'select', choices: [['fit', 'Same as image'], ['a4', 'A4'], ['letter', 'US Letter']], default: 'a4' },
      { key: 'orientation', label: 'Orientation', type: 'select', choices: [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], default: 'auto', when: (o) => o.size !== 'fit' },
      { key: 'margin', label: 'Margin', type: 'range', min: 0, max: 60, default: 20, unit: 'pt', when: (o) => o.size !== 'fit' },
    ],
    run: lazy(pdf, 'imagesToPdf'),
  },
  {
    id: 'scan-to-pdf', name: 'Scan to PDF', badge: 'SCN', color: '#10b981', cat: 'convert',
    desc: 'Use your phone camera to scan documents straight into a clean PDF.',
    accept: 'image/*', multiple: true, capture: 'environment', to: 'pdf', action: 'Create PDF',
    options: [
      { key: 'scan', label: 'Enhance (black & white document look)', type: 'checkbox', default: true },
      { key: 'size', label: 'Page size', type: 'select', choices: [['a4', 'A4'], ['letter', 'US Letter'], ['fit', 'Same as photo']], default: 'a4' },
    ],
    run: lazy(pdf, 'imagesToPdf'),
  },
  {
    id: 'page-numbers', name: 'Add Page Numbers', badge: '123', color: '#6366f1', cat: 'edit',
    desc: 'Number your PDF pages with your choice of position and style.',
    accept: PDF, multiple: true, to: 'pdf',
    options: [
      { key: 'position', label: 'Position', type: 'select', choices: [['bottom-center', 'Bottom center'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-center', 'Top center'], ['top-right', 'Top right'], ['top-left', 'Top left']], default: 'bottom-center' },
      { key: 'format', label: 'Format', type: 'select', choices: [['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of N'], ['{n} / {total}', '1 / N']], default: '{n}' },
      { key: 'start', label: 'First number', type: 'number', default: 1 },
      { key: 'size', label: 'Font size', type: 'range', min: 7, max: 24, default: 11, unit: 'pt' },
    ],
    run: lazy(pdf, 'pageNumbers'),
  },
  {
    id: 'watermark-pdf', name: 'Watermark', badge: 'WM', color: '#0891b2', cat: 'edit',
    desc: 'Stamp text over your PDF — centered or tiled, any angle and opacity.',
    accept: PDF, multiple: true, to: 'pdf',
    options: [
      { key: 'text', label: 'Watermark text', default: 'CONFIDENTIAL' },
      { key: 'layout', label: 'Layout', type: 'select', choices: [['center', 'Centered'], ['tile', 'Tiled']], default: 'center' },
      { key: 'size', label: 'Size', type: 'range', min: 12, max: 120, default: 54, unit: 'pt' },
      { key: 'opacity', label: 'Opacity', type: 'range', min: 5, max: 100, default: 25, unit: '%' },
      { key: 'angle', label: 'Angle', type: 'range', min: -90, max: 90, default: 45, unit: '°' },
      { key: 'color', label: 'Color', type: 'color', default: '#e5322d' },
    ],
    run: lazy(pdf, 'watermark'),
  },
  {
    id: 'crop-pdf', name: 'Crop PDF', badge: 'CRP', color: '#14b8a6', cat: 'edit',
    desc: 'Trim page margins to the area you need.',
    accept: PDF, multiple: true, to: 'pdf',
    options: [
      { key: 'top', label: 'Top (mm)', type: 'number', default: 10 },
      { key: 'bottom', label: 'Bottom (mm)', type: 'number', default: 10 },
      { key: 'left', label: 'Left (mm)', type: 'number', default: 10 },
      { key: 'right', label: 'Right (mm)', type: 'number', default: 10 },
      { key: 'ranges', label: 'Only these pages (blank = all)', default: '', placeholder: RANGES_HELP },
    ],
    run: lazy(pdf, 'crop'),
  },
  {
    id: 'protect-pdf', name: 'Protect PDF', badge: 'LCK', color: '#1f2937', cat: 'secure',
    desc: 'Encrypt your PDF with a password (AES-256).',
    accept: PDF, multiple: true, to: 'pdf',
    options: [
      { key: 'password', label: 'Password', type: 'password', default: '' },
      { key: 'confirm', label: 'Repeat password', type: 'password', default: '' },
      { key: 'allowPrint', label: 'Allow printing', type: 'checkbox', default: true },
      { key: 'allowCopy', label: 'Allow copying text', type: 'checkbox', default: false },
    ],
    run: lazy(pdf, 'protect'),
  },
  {
    id: 'unlock-pdf', name: 'Unlock PDF', badge: 'UNL', color: '#64748b', cat: 'secure',
    desc: 'Remove the password and restrictions from a PDF you have access to.',
    accept: PDF, multiple: true, to: 'pdf',
    options: [{ key: 'password', label: 'Current password (blank if it only has restrictions)', type: 'password', default: '' }],
    run: lazy(pdf, 'unlock'),
  },
  {
    id: 'edit-pdf', name: 'Edit PDF', badge: 'EDT', color: '#7c3aed', cat: 'edit',
    desc: 'Add text, white-out, highlights and boxes anywhere on your PDF.',
    accept: PDF, to: 'pdf', editor: PdfEditor, editorMode: 'edit', action: 'Save PDF', run: lazy(pdf, 'applyEdits'),
  },
  {
    id: 'sign-pdf', name: 'Sign PDF', badge: 'SGN', color: '#2563eb', cat: 'edit',
    desc: 'Draw or type your signature and place it on any page.',
    accept: PDF, to: 'pdf', editor: PdfEditor, editorMode: 'sign', action: 'Sign PDF', run: lazy(pdf, 'applyEdits'),
  },
  {
    id: 'redact-pdf', name: 'Redact PDF', badge: 'RDC', color: '#111111', cat: 'secure', cats: ['edit'],
    desc: 'Permanently black out sensitive text and images — they are removed, not just hidden.',
    accept: PDF, to: 'pdf', editor: PdfEditor, editorMode: 'redact', action: 'Redact PDF', run: lazy(pdf, 'redact'),
  },
  {
    id: 'pdf-to-word', name: 'PDF to Word', badge: 'W', color: '#2b579a', cat: 'convert',
    desc: 'Convert PDF to an editable Word (.docx) document.',
    accept: PDF, to: 'docx',
    options: [{ key: 'mode', label: 'Output', type: 'select', choices: [['text', 'Editable text'], ['layout', 'Exact look (page images)']], default: 'text' }],
    note: 'Scanned pages are kept as images — run OCR PDF first to make them editable.',
    run: lazy(office, 'pdfToWord'),
  },
  {
    id: 'pdf-to-powerpoint', name: 'PDF to PowerPoint', badge: 'P', color: '#d24726', cat: 'convert',
    desc: 'Turn each PDF page into a PowerPoint slide (.pptx), text kept in notes.',
    accept: PDF, to: 'pptx', run: lazy(office, 'pdfToPpt'),
  },
  {
    id: 'pdf-to-excel', name: 'PDF to Excel', badge: 'X', color: '#1d7044', cat: 'convert',
    desc: 'Pull tables and data out of PDFs into an Excel spreadsheet.',
    accept: PDF, to: 'xlsx',
    options: [{ key: 'layout', label: 'Sheets', type: 'select', choices: [['pages', 'One sheet per page'], ['one', 'Everything in one sheet']], default: 'pages' }],
    run: lazy(office, 'pdfToExcel'),
  },
  {
    id: 'pdf-to-text', name: 'PDF to Text', badge: 'TXT', color: '#475569', cat: 'convert',
    desc: 'Extract all the text from a PDF into a plain .txt file.',
    accept: PDF, to: 'txt', run: lazy(office, 'pdfToText'),
  },
  {
    id: 'word-to-pdf', name: 'Word to PDF', badge: 'W', color: '#2b579a', cat: 'convert',
    desc: 'Make DOCX files easy to read and share by converting them to PDF.',
    accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', multiple: true, to: 'pdf',
    run: lazy(office, 'wordToPdf'),
  },
  {
    id: 'powerpoint-to-pdf', name: 'PowerPoint to PDF', badge: 'P', color: '#d24726', cat: 'convert',
    desc: 'Turn PPTX slideshows into PDFs that open anywhere.',
    accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', multiple: true, to: 'pdf',
    run: lazy(office, 'pptToPdf'),
  },
  {
    id: 'excel-to-pdf', name: 'Excel to PDF', badge: 'X', color: '#1d7044', cat: 'convert',
    desc: 'Convert XLSX, XLS, ODS and CSV spreadsheets to PDF tables.',
    accept: '.xlsx,.xls,.xlsm,.ods,.csv', multiple: true, to: 'pdf',
    options: [{ key: 'rowsPerPage', label: 'Rows per page', type: 'range', min: 15, max: 80, default: 40 }],
    run: lazy(office, 'excelToPdf'),
  },
  {
    id: 'html-to-pdf', name: 'HTML to PDF', badge: '</>', color: '#ea580c', cat: 'convert',
    desc: 'Convert saved web pages (.html) into PDF documents.',
    accept: '.html,.htm,text/html', multiple: true, to: 'pdf',
    options: [{ key: 'width', label: 'Page width', type: 'select', choices: [[794, 'A4'], [1024, 'Tablet'], [1280, 'Desktop']], default: 1024 }],
    run: lazy(office, 'htmlToPdf'),
  },
  {
    id: 'ocr-pdf', name: 'OCR PDF', badge: 'OCR', color: '#0d9488', cat: 'convert', cats: ['edit'],
    desc: 'Make scanned PDFs and photos searchable and copyable with text recognition.',
    accept: `${PDF},image/*`, multiple: true, to: (o) => (o.output === 'txt' ? 'txt' : 'pdf'),
    options: [
      { key: 'lang', label: 'Document language', type: 'select', choices: [['eng', 'English'], ['hin', 'Hindi'], ['mar', 'Marathi'], ['spa', 'Spanish'], ['fra', 'French'], ['deu', 'German'], ['por', 'Portuguese'], ['ara', 'Arabic'], ['chi_sim', 'Chinese'], ['jpn', 'Japanese']], default: 'eng' },
      { key: 'output', label: 'Output', type: 'select', choices: [['pdf', 'Searchable PDF'], ['txt', 'Text file'], ['both', 'Both']], default: 'pdf' },
    ],
    note: 'Language data (~2–15 MB) downloads once on first use.',
    run: lazy(office, 'ocr'),
  },
  {
    id: 'compare-pdf', name: 'Compare PDF', badge: 'CMP', color: '#db2777', cat: 'edit',
    desc: 'Spot every text difference between two versions of a document.',
    accept: PDF, multiple: true, min: 2, to: 'html', action: 'Compare',
    run: lazy(office, 'comparePdf'),
  },
  {
    id: 'image-converter', name: 'Convert Image', badge: 'IMG', color: '#f5b400', cat: 'image',
    desc: 'Turn JPG, PNG, WEBP, GIF, BMP and more into the image format you need.',
    accept: IMG_ACCEPT, multiple: true,
    options: [
      { key: 'format', label: 'Convert to', type: 'select', choices: ['jpg', 'png', 'webp', 'avif', 'bmp', 'ico'], default: 'jpg' },
      { key: 'quality', label: 'Quality', type: 'range', min: 40, max: 100, default: 92, unit: '%' },
    ],
    to: (o) => o.format,
    run: lazy(image, 'convertImages'),
  },
  {
    id: 'video-converter', name: 'Video Converter', badge: 'VID', color: '#ff3d2e', cat: 'media', cats: ['convert'],
    desc: 'Convert MOV, MKV, AVI, WEBM, MP4 and more — or pull the audio out.',
    accept: VIDEO_ACCEPT, multiple: true, to: (o) => o.format,
    options: [
      { key: 'format', label: 'Convert to', type: 'select', choices: VIDEO_OUT, default: 'mp4' },
      { key: 'fast', label: 'Fast mode — skip re-encoding when the codec already fits', type: 'checkbox', default: true },
    ],
    run: lazy(media, 'convertMedia'),
  },
  {
    id: 'mov-to-mp4', name: 'MOV to MP4', badge: 'MP4', color: '#ff7a1a', cat: 'media', cats: ['convert'],
    desc: 'Turn iPhone and camera MOV videos into MP4 that plays everywhere.',
    accept: VIDEO_ACCEPT, multiple: true, to: 'mp4', options: [fixed('format', 'mp4'), fixed('fast', true)],
    run: lazy(media, 'convertMedia'),
  },
  {
    id: 'video-to-mp3', name: 'Video to MP3', badge: 'MP3', color: '#9333ea', cat: 'media', cats: ['convert'],
    desc: 'Extract the soundtrack from any video as an MP3.',
    accept: VIDEO_ACCEPT, multiple: true, to: 'mp3', options: [fixed('format', 'mp3')],
    run: lazy(media, 'convertMedia'),
  },
  {
    id: 'video-to-gif', name: 'Video to GIF', badge: 'GIF', color: '#ec4899', cat: 'media', cats: ['image'],
    desc: 'Make a smooth, optimized animated GIF from a video clip.',
    accept: VIDEO_ACCEPT, to: 'gif', options: [fixed('format', 'gif')],
    note: 'Tip: trim long videos first with Trim Video — GIFs get big fast.',
    run: lazy(media, 'convertMedia'),
  },
  {
    id: 'audio-converter', name: 'Audio Converter', badge: 'AUD', color: '#1d1d1f', cat: 'media', cats: ['convert'],
    desc: 'Convert between MP3, WAV, M4A, AAC, OGG, FLAC, OPUS and more.',
    accept: AUDIO_ACCEPT, multiple: true, to: (o) => o.format,
    options: [{ key: 'format', label: 'Convert to', type: 'select', choices: AUDIO_OUT, default: 'mp3' }],
    run: lazy(media, 'convertMedia'),
  },
  {
    id: 'compress-video', name: 'Compress Video', badge: 'CMP', color: '#e11d48', cat: 'compress', cats: ['media'],
    desc: 'Make videos much smaller for WhatsApp, email or uploads — any size in.',
    accept: VIDEO_ACCEPT, multiple: true, to: 'mp4', showSaving: true, options: SIZE_OPTS,
    run: lazy(media, 'compressVideo'),
  },
  {
    id: 'compress-audio', name: 'Compress Audio', badge: 'CMP', color: '#7c3aed', cat: 'compress', cats: ['media'],
    desc: 'Reduce audio file size while keeping it clear.',
    accept: AUDIO_ACCEPT, multiple: true, to: 'mp3', showSaving: true, options: SIZE_OPTS,
    run: lazy(media, 'compressAudio'),
  },
  {
    id: 'trim-media', name: 'Trim Video & Audio', badge: 'CUT', color: '#0ea5e9', cat: 'media',
    desc: 'Cut a clip out of a video or song instantly, without re-encoding.',
    accept: VIDEO_ACCEPT + ',' + AUDIO_ACCEPT, to: (o, files) => ext0(files), action: 'Trim',
    options: [
      { key: 'start', label: 'Start (seconds or hh:mm:ss)', default: '0', placeholder: '00:00:05' },
      { key: 'end', label: 'End (blank = until the end)', default: '', placeholder: '00:01:30' },
    ],
    run: lazy(media, 'trimMedia'),
  },
  {
    id: 'mute-video', name: 'Mute Video', badge: 'MUT', color: '#64748b', cat: 'media',
    desc: 'Remove the sound from a video in seconds.',
    accept: VIDEO_ACCEPT, multiple: true, to: (o, files) => ext0(files),
    run: lazy(media, 'muteVideo'),
  },
  {
    id: 'compress-image', name: 'Compress Image', badge: 'CMP', color: '#16a34a', cat: 'compress', cats: ['image'],
    desc: 'Shrink JPG, PNG, WEBP and HEIC images with minimal quality loss.',
    accept: IMG_ACCEPT, multiple: true, to: (o, files) => ext0(files), showSaving: true, options: SIZE_OPTS,
    run: lazy(image, 'compressImages'),
  },
  {
    id: 'resize-image', name: 'Resize Image', badge: 'RSZ', color: '#0891b2', cat: 'image',
    desc: 'Resize images by pixels or percentage, keeping the aspect ratio.',
    accept: IMG_ACCEPT, multiple: true, to: (o, files) => ext0(files),
    options: [
      { key: 'mode', label: 'Resize by', type: 'select', choices: [['pixels', 'Max pixels'], ['percent', 'Percentage']], default: 'pixels' },
      { key: 'width', label: 'Max width (px)', type: 'number', default: 1920, when: (o) => o.mode === 'pixels' },
      { key: 'height', label: 'Max height (px)', type: 'number', default: 1920, when: (o) => o.mode === 'pixels' },
      { key: 'percent', label: 'Scale', type: 'range', min: 5, max: 200, default: 50, unit: '%', when: (o) => o.mode === 'percent' },
    ],
    run: lazy(image, 'resizeImages'),
  },
  {
    id: 'remove-background', name: 'Remove Background', badge: 'AI', color: '#a855f7', cat: 'image', cats: ['edit'],
    desc: 'Cut out people, products or pets in one click — AI runs on your device, no upload, no watermark.',
    accept: IMG_ACCEPT, multiple: true, to: (o) => (o.bg === 'transparent' ? 'png' : 'jpg'), action: 'Remove background',
    options: [
      { key: 'quality', label: 'AI model', type: 'select', choices: [['best', 'Best — any subject (~45–90 MB once)'], ['fast', 'Fast — people only (~10 MB once)']], default: 'best' },
      { key: 'bg', label: 'New background', type: 'select', choices: [['transparent', 'Transparent'], ['white', 'White'], ['color', 'Color']], default: 'transparent' },
      { key: 'color', label: 'Background color', type: 'color', default: '#2f7cf6', when: (o) => o.bg === 'color' },
    ],
    note: 'The AI model downloads once and is cached — later runs start instantly and work offline.',
    run: lazy(() => import('../lib/bg.js'), 'removeBackground'),
  },
  {
    id: 'heic-to-jpg', name: 'HEIC to JPG', badge: 'HEIC', color: '#f59e0b', cat: 'image', cats: ['convert'],
    desc: 'Convert iPhone HEIC photos into JPGs that open on any device.',
    accept: '.heic,.heif,image/heic,image/heif', multiple: true, to: 'jpg', options: [fixed('format', 'jpg'), fixed('quality', 92)],
    run: lazy(image, 'convertImages'),
  },
]

export const toolById = (id) => TOOLS.find((t) => t.id === id)
