import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/vercel.cjs',
  footer: {
    js: 'if (module.exports && module.exports.default) { const app = module.exports.default; app.default = app; module.exports = app; }',
  },
});
