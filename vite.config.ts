import { defineConfig } from 'vite';

export default defineConfig({
  // relative base so the build works at any URL (GitHub Pages serves under /<repo>/)
  base: './',
});
