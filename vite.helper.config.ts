import vue from '@vitejs/plugin-vue';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

export default defineConfig({
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __PLUGIN_VERSION__: JSON.stringify(pkg.version ?? '1.0.0'),
    __BUILD_HASH__: JSON.stringify('__FLUENT_LOREBOOK_BUILD_HASH_PLACEHOLDER__'),
    __HELPER_MODE__: JSON.stringify(true),
  },

  plugins: [vue()],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },

  build: {
    cssCodeSplit: false,
    outDir: 'dist/_helper_tmp',
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    target: 'es2020',
    lib: {
      entry: path.resolve(__dirname, 'src/index.ts'),
      name: 'FluentLorebookApp',
      formats: ['iife'],
      fileName: () => 'bundle.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        assetFileNames: assetInfo => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'bundle.css';
          }
          return '[name].[ext]';
        },
      },
    },
  },
});
