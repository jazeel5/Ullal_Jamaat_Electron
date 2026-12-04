# Desktop request workflows: offline verification

Implemented and verified locally on 17 November 2026. These changes have not been pushed or deployed.

## Behavior

- Electron sends request/announcement API calls through its main-process IPC bridge. Packaged builds use the central HTTPS API by default; development uses the configured local API. No bundled Express process is needed for these pages.
- Successful reads are saved in an atomic file scoped to the verified committee account and API address. Saved request lists and announcement text can be read offline after an initial online sign-in/load.
- Profile/marriage registration review, marriage assistance review, and demise report review have a durable decision queue. A local decision remains **Awaiting sync**, while the canonical server record retains its original status.
- Decisions retain a stable ID across restarts and lost responses. The backend recognizes exact retries, checks the request timestamp and rejects conflicting decisions. Client and server changes should be deployed together.
- Reconnection and a 30-second retry timer synchronize queued decisions. The **Offline changes** dialog also supports manual synchronization and removal of a local decision. Conflicts remain available for manual review.
- Authentication failures do not fall back to cached private data. One account cannot open another account's queue/cache.
- Older household uploads retain drafts and local documents until explicit remote acknowledgement. Successful items can complete independently of failed items. Existing households with different remote data remain queued for review instead of overwriting newer data.
- Failed household synchronization retains the refresh signal and displays an error.

## Evidence

- `client-tests.log`: complete client unit suite, including persistent storage, IPC routing, outage/restart, exact retry, conflicts, authentication and household draft preservation.
- Backend unit suite: `server/qa/local-forms-contracts-2026-11-16/offline-full-server-tests.log`.
- `build.log`: renderer production build.
- `eslint-new-code.log`: changed request/announcement components, new offline UI and helpers pass lint. `AuthContext.jsx` still has pre-existing lint findings; a full repository lint pass is not claimed.
- `integration.log` and `integration-results.json`: seven real HTTP/Mongo/disk integration checks using only the disposable API at `http://127.0.0.1:5003/api` and database `ullal_forms_qa_20261116` on localhost port 27028.
- Reproducible integration runner: `node scripts/verify-offline-workflows.cjs`, with the disposable API running via `server/scripts/local-form-lifecycle.cjs serve`. It creates fictional records only in that database and refuses a different health-check database/host.

## Electron UI verification

Used a separate Electron profile with the disposable local backend. Verified:

1. Signed in, opened the Requests page, and loaded profile, assistance and demise lists.
2. Loaded announcements, stopped the API, and refreshed. Saved announcements displayed with their saved timestamp.
3. Edited a fictional announcement and attempted to save offline. The dialog stayed open with a reconnect message, and the entered description remained intact. It was not published.
4. Opened the cached `QA Offline UI-PENDING` household request and applied its review offline. The list continued to show **Pending**, plus **Awaiting sync**, and disabled a second decision.
5. Opened the Offline changes dialog and verified the queued item and manual controls fit correctly.
6. Quit Electron, reopened the same profile with the API still stopped, and verified the cached inbox and queued decision were retained.
7. Restarted the API. Automatic synchronization changed the fictional request to **Approved**, cleared the Awaiting sync badge, emptied the queue, and refreshed the pending count without a manual sync click.

## Boundaries

This is desktop request-workflow offline support, not a claim that every screen or attachment is fully available offline. An initial verified online session and initial data download are required. Remote document/image binaries are not newly cached by this change. Announcement publishing/editing/deletion requires a connection; a failed save keeps the open draft but is not automatically published later. Browser-only offline storage/sync and packaged Windows/macOS installer validation were not performed. No production database records or real notification/email deliveries were used in this verification.

Disposable Electron profiles and integration caches are excluded from Git because they contain local session data. Do not ship them.
