import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  
  // Custom parsing of .env file to ensure local .env file overrides process.env
  let localCloudName = '';
  let localUploadPreset = '';
  let localMapboxToken = '';
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      const cloudNameMatch = envContent.match(/^VITE_CLOUDINARY_CLOUD_NAME=(.*)$/m);
      const uploadPresetMatch = envContent.match(/^VITE_CLOUDINARY_UPLOAD_PRESET=(.*)$/m);
      const mapboxMatch = envContent.match(/^VITE_MAPBOX_TOKEN=(.*)$/m);
      if (cloudNameMatch) localCloudName = cloudNameMatch[1].trim();
      if (uploadPresetMatch) localUploadPreset = uploadPresetMatch[1].trim();
      if (mapboxMatch) localMapboxToken = mapboxMatch[1].trim();
    }
  } catch (e) {
    console.error("Error reading local .env file:", e);
  }

  const cloudName = localCloudName || env.VITE_CLOUDINARY_CLOUD_NAME || '';
  const uploadPreset = localUploadPreset || env.VITE_CLOUDINARY_UPLOAD_PRESET || '';
  const mapboxToken = localMapboxToken || env.VITE_MAPBOX_TOKEN || '';

  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.VITE_CLOUDINARY_CLOUD_NAME': JSON.stringify(cloudName),
      'import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET': JSON.stringify(uploadPreset),
      'import.meta.env.VITE_MAPBOX_TOKEN': JSON.stringify(mapboxToken),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('.', import.meta.url)),
      },
      dedupe: ['react', 'react-dom'],
    },
    build: {
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('react-dom') || id.includes('react-router') || /\/react\//.test(id)) {
              return 'vendor-react';
            }
            if (id.includes('firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('mapbox-gl') || id.includes('maplibre-gl')) {
              return 'vendor-maps-gl';
            }
            if (id.includes('leaflet') || id.includes('pmtiles')) {
              return 'vendor-leaflet';
            }
            if (id.includes('/three/')) {
              return 'vendor-three';
            }
            if (id.includes('@vladmandic/face-api') || id.includes('@mediapipe/tasks-vision')) {
              return 'vendor-biometrics';
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'vendor-charts';
            }
            if (id.includes('motion')) {
              return 'vendor-motion';
            }
            if (id.includes('qr-code-styling') || id.includes('qrcode') || id.includes('jsqr')) {
              return 'vendor-qr';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
      include: [
        'react',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-dom',
        'react-dom/client',
        'motion/react',
        'lucide-react',
        'react-router-dom',
        'three',
        'three/examples/jsm/environments/RoomEnvironment.js',
      ],
    },
    server: {
      // HMR is disabled in AI Studio to prevent WebSocket port collisions and watcher stalls during edits.
      hmr: process.env.ENABLE_HMR === 'true',
      ws: process.env.ENABLE_HMR === 'true',
      watch:
        process.env.ENABLE_HMR === 'true'
          ? {
              ignored: [
                '**/papo_hapo_grocery_vendor/**',
                '**/dist/**',
                '**/.aistudio/**',
                '**/node_modules/**',
              ],
            }
          : { ignored: ['**/*'] },
      allowedHosts: true,
    },
  };
});
