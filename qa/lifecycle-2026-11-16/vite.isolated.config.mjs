import path from 'node:path';
import { fileURLToPath } from 'node:url';
import base from '../../react_ejamaat/vite.config.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, '../../react_ejamaat');
const apiConfigPath = path.resolve(root, '../server/api.config.json');

// This development-only transform replaces the served module. It never edits
// the real API configuration or connects the Electron data layer to this API.
export default {
  ...base,
  root,
  cacheDir: path.resolve(directory, 'vite-cache'),
  plugins: [
    {
      name: 'isolated-lifecycle-api',
      enforce: 'pre',
      load(id) {
        if (id.split('?')[0] === apiConfigPath) {
          return JSON.stringify({ baseUrl: 'http://127.0.0.1:5003/api' });
        }
      },
    },
    ...base.plugins,
  ],
  server: {
    ...base.server,
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    fs: { allow: [path.resolve(root, '..')] },
  },
};
