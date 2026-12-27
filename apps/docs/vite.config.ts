import { defineConfig } from 'vite-plus';

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: 'blume build',
        cache: false,
        dependsOn: ['@gradator/core#build', '@gradator/css#build'],
      },
    },
  },
});
