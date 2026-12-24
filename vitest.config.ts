import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    {
      name: 'virtual-pwa-register-stub',
      resolveId(id) {
        if (id === 'virtual:pwa-register/react') {
          return `\0${id}`;
        }
        return undefined;
      },
      load(id) {
        if (id === '\0virtual:pwa-register/react') {
          return 'export function useRegisterSW() { return { needRefresh: [false, () => {}], offlineReady: [false, () => {}], updateServiceWorker: async () => {} }; }';
        }
        return undefined;
      },
    },
  ],
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
  },
});
