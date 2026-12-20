import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const base = mode === 'production' ? '/asset-allocation-web/' : '/';

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-production-csp',
        transformIndexHtml(html) {
          if (mode !== 'production') return html;
          const csp =
            "default-src 'self'; connect-src 'self' https://finnhub.io; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'";
          return html.replace(
            '<meta name="referrer" content="no-referrer" />',
            `<meta name="referrer" content="no-referrer" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
          );
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['apple-touch-icon.png'],
        manifest: {
          name: 'Asset Allocation',
          short_name: 'Alloc',
          description: 'Mobile-first buy-only lazy rebalancing assistant',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          theme_color: '#020617',
          background_color: '#f8fafc',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
        },
      }),
    ],
  };
});
