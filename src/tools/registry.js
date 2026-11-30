// Every tool = metadata + a lazily-loaded run(files, opts, progress) → [{ name, blob }].
// Heavy libraries are only downloaded when a tool actually runs.
const lazy = (load, fn) => async (...args) => (await load())[fn](...args)
const image = () => import('../lib/image.js')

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

const IMG_ACCEPT = 'image/*,.heic,.heif,.avif,.webp,.bmp,.tif,.tiff,.ico,.svg'

export const TOOLS = [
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
