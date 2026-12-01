import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
  ],
  build: {
    // Seul le chunk CosmeticViewer (three, ~910 kB) dépasse 500 kB ; il n'est chargé qu'à l'ouverture d'un aperçu 3D.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // P3-01 : bibliothèques stables dans des fichiers séparés, conservés en cache d'un déploiement à l'autre.
        // three reste dans le chunk CosmeticViewer, chargé à la demande (P1-08c).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'vendor-motion';
          if (/[\\/]node_modules[\\/]@radix-ui[\\/]/.test(id)) return 'vendor-radix';
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },
})
