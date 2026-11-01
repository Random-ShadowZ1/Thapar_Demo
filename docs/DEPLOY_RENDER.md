# RelayNova: single Render deployment

One Render Node web service serves the React build and the Express API. MongoDB Atlas remains the database. Local Vite development remains unchanged.

## Exact Render settings

- Repository: Random-ShadowZ1/Thapar_Demo
- Branch: codex/render-deploy
- Service type: Web Service
- Language/runtime: Node
- Root Directory: leave EMPTY (repository root, not backend or frontend)
- Build Command: npm ci --include=dev && npm run build
- Start Command: npm start
- Health Check Path: /ready
- Region: Singapore (or your chosen region)
- Instance: Free for a fictional demo; do not select a paid plan unless you intend to pay.

The root build compiles shared -> backend -> frontend in order. Both frontend and API use the resulting single HTTPS origin. No VITE_API_BASE_URL is needed or read by this app.

## Environment variables in Render

NODE_ENV=production
SERVE_FRONTEND=true
DEMO_MODE=true
DEMO_CLINIC_ID=demo-clinic
SEED_DEMO_DATA=true
MONGODB_DB_NAME=relaynova_demo
MONGODB_URI=<your Atlas connection string, entered only in Render's secret environment UI>

Render supplies PORT and RENDER_EXTERNAL_URL; do not hardcode PORT=5000. The backend binds 0.0.0.0. Its CORS allowlist includes Render's own supplied external URL. For a later custom domain, set PUBLIC_ORIGIN=https://your-domain.example.

MONGODB_DB_NAME overrides the database named in the URI, so the public demo uses relaynova_demo rather than the existing local database. The Atlas database user must have access to this new database. The app remains an unauthenticated demo: use fictional data, not real patient records. Do not paste the connection string in Git, screenshots or chat.

## Dashboard sequence

1. Push this deployment branch to GitHub first.
2. Sign in at https://dashboard.render.com and choose New -> Web Service.
3. Connect/select the repository and the codex/render-deploy branch.
4. Enter the settings above, select Free and add environment variables.
5. In MongoDB Atlas, open Network Access. Add only the outbound IP/ranges shown for your Render service. Do not broadly open all IP addresses as a shortcut. Keep existing entries required for local work.
6. Create/deploy the web service. Check the build and runtime logs. Do not publish credentials from logs.
7. Wait for /ready to return HTTP 200 with data.database.state = connected. /health alone only proves the process is alive.
8. Open your service URL and then /patients directly. Reload the deep link; it should still load the app.
9. Verify /manifest.webmanifest and /sw.js return their own content, not index.html.
10. Test using normal and incognito on the SAME deployed HTTPS URL. First load online in each. Use the in-app offline switch for the presentation.

The Render Blueprint in render.yaml contains the same service configuration and prompts for the secret URI if you choose New -> Blueprint instead of manual Web Service setup.

## What the deployment change fixes

- Express serves frontend/dist and SPA deep links.
- API failures/missing asset files remain 404 and are never replaced with React HTML.
- Hashed assets can be cached; index/service-worker responses are revalidated for deployments.
- Existing missing favicon/PWA icon paths are replaced with a self-contained scalable app icon.
- Cloud production uses platform DNS rather than forcing public DNS resolvers.
- Optional startup seed inserts only missing fictional fixtures using $setOnInsert, without resetting edits on redeploy. The existing developer seed command is different: it resets fixture values, so do not run it as the production start command.

## Demo behaviour on hosting

- Normal and incognito use separate browser storage; multiple windows of the same incognito session can share it. Closing all incognito windows may discard its data.
- Simulated offline blocks the app's synchronization flow; it is not a browser-wide network switch.
- A production service worker can cache the previously loaded application shell. First-ever offline loading is not supported, and private-mode service-worker behaviour varies.
- Free Render web services sleep after idle time; the first request can have a cold start. Open the site before the presentation and check /ready. There is no zero-timeout guarantee.
- Saved reliability-report numbers are historical test evidence, not a new measurement of Render performance.

## Verification of this preparation

Root production build passed. A dedicated HTTP smoke test passed for deep links, API/asset 404 handling, health and cache headers. A full database-suite rerun was declined; it is not claimed as rerun for this deployment change. Public hosting is only complete after Render actually deploys and the live URL passes readiness and two-profile sync checks.

Official documentation:
https://render.com/docs/deploy-node-express-app
https://render.com/docs/monorepo-support
https://render.com/docs/free
