import { lazy as lazyComponent } from 'react'

// Every tool = metadata + a lazily-loaded run(files, opts, progress) → [{ name, blob }].
// Heavy libraries are only downloaded when a tool actually runs.
const lazy = (load, fn) => async (...args) => (await load())[fn](...args)
const image = () => import('../lib/image.js')
const pdf = () => import('../lib/pdf.js')
const office = () => import('../lib/office.js')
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
const IMG_ACCEPT = 'image/*,.heic,.heif,.avif,.webp,.bmp,.tif,.tiff,.ico,.svg'

export const TOOLS = [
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
    options: [{ key: 'level', label: 'Compression', type: 'select', choices: [['low', 'Light'], ['recommended', 'Recommended'], ['extreme', 'Extreme']], default: 'recommended' }],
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
      { key: 'format', label: 'Convert to', type: 'select', choices: ['jpg', 'png', 'webp', 'avif'], default: 'jpg' },
      { key: 'quality', label: 'Quality', type: 'range', min: 40, max: 100, default: 92, unit: '%' },
    ],
    to: (o) => o.format,
    run: lazy(image, 'convertImages'),
  },
]

export const toolById = (id) => TOOLS.find((t) => t.id === id)
