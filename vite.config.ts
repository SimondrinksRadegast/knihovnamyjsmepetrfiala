import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  base: '/knihovnamyjsmepetrfiala/',
  build: {
    rolldownOptions: {
      output: {
        // Tesseract appends eng.traineddata.gz to langPath when loading the model.
        assetFileNames: asset => asset.names.includes('eng.traineddata.gz')
          ? 'assets/[hash]/[name][extname]' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
