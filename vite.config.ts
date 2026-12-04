import { defineConfig } from 'vite';

// Relative base so the build works from any static host path (GitHub Pages, artifacts, the bundled server).
export default defineConfig({
  base: './',
  // NOHMR=1: no hot reload (stable headless screenshots while files change)
  server: { host: true, port: 5173, hmr: process.env.NOHMR ? false : undefined },
  // Parallel agents each run a dev server on their own PORT: give each its own dep-optimizer cache (a shared cache
  // caused 504 "Outdated Optimize Dep"), and pre-scan every source file so lazily imported addons never re-optimise.
  cacheDir: process.env.PORT ? `node_modules/.vite-${process.env.PORT}` : 'node_modules/.vite',
  optimizeDeps: {
    entries: ['index.html', 'src/**/*.ts'],
    include: [
      'three',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/libs/meshopt_decoder.module.js',
      'three/addons/utils/BufferGeometryUtils.js',
      'three/addons/utils/SkeletonUtils.js',
      'three/addons/postprocessing/EffectComposer.js',
      'three/addons/postprocessing/RenderPass.js',
      'three/addons/postprocessing/ShaderPass.js',
      'three/addons/postprocessing/UnrealBloomPass.js',
      'three/addons/postprocessing/Pass.js',
      'three/addons/environments/RoomEnvironment.js',
    ],
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    cssCodeSplit: false, // one stylesheet, so single-page packaging can inline all of it
    chunkSizeWarningLimit: 4000,
  },
});
