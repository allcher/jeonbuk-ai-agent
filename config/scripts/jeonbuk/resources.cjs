module.exports = [
  { from: 'src/shared/jeonbuk-product.json', to: 'src/shared/jeonbuk-product.json' },
  { from: 'src/shared/jeonbuk-scenes.json', to: 'src/shared/jeonbuk-scenes.json' },
  {
    from: 'src/main/jeonbuk',
    to: 'src/main/jeonbuk',
    filter: ['*.mjs', 'vendor/*.mjs', 'standards/*.mjs', 'standards/*.json']
  },
  {
    from: 'node_modules/pdfjs-dist',
    to: 'node_modules/pdfjs-dist',
    filter: [
      'package.json',
      'LICENSE',
      'legacy/build/pdf.mjs',
      'legacy/build/pdf.worker.mjs',
      'cmaps/**/*',
      'standard_fonts/**/*'
    ]
  },
  ...['@rhwp/core', 'fflate', 'sax', 'zod', 'iconv-lite', 'safer-buffer'].map((name) => ({
    from: `node_modules/${name}`,
    to: `node_modules/${name}`
  }))
]
