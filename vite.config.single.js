import { defineConfig } from 'vite';

/**
 * Single-file build.
 *
 * The normal build splits three.js and the content chunk out so the browser can
 * cache them separately, which is the right thing for a real deployment. This
 * variant collapses everything into one JS file and one CSS file instead, so
 * `scripts/bundle-single.mjs` can inline them into a self-contained page for
 * hosts that will only serve a single document.
 *
 *   npx vite build --config vite.config.single.js
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist-single',
    sourcemap: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        // One chunk, always: no manualChunks and no separate dynamic-import
        // chunks, so there is exactly one script to inline.
        inlineDynamicImports: true,
        manualChunks: undefined,
      },
    },
  },
});
