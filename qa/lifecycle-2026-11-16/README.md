# Isolated request lifecycle UI

Run from `client`:

```sh
./react_ejamaat/node_modules/.bin/vite --config qa/lifecycle-2026-11-16/vite.isolated.config.mjs
```

The real browser UI is served at `http://127.0.0.1:5174` and its API module is
served with `http://127.0.0.1:5003/api` as the base URL. The committed application
configuration remains unchanged. Start the disposable test backend separately.

This process does not start Electron, reuse its local database, or access its
saved token. Use only the test accounts belonging to the disposable backend.
The dedicated origin keeps its browser token separate from the regular client.

Do not use the root `npm run dev` command for this test: its predev hook kills
other Vite instances on ports 5173 and 5174.
