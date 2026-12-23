import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
const { outputFiles } = await build({
  entryPoints: ['src/preview-entry.tsx'],
  bundle: true,
  write: false,
  outdir: 'dist',
  format: 'iife',
  minify: true,
  loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const file = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text
writeFileSync(
  '../VenueFlow-Mobile.html',
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VenueFlow 3D · Explore the room</title><style>' +
    file('.css') +
    '</style><body id="vf-offline"><div id="root"></div><script>' +
    file('.js').replaceAll('</script', '<\\/script') +
    '</script><template id="third-party-notices">' + readFileSync('public/third-party.txt','utf8').replaceAll('&','&amp;').replaceAll('<','&lt;') + '</template></body></html>',
)
