// Production entry point: the normal worker, with ASSETS served from files bundled at deploy.
// worker/generated/assets.js is written by scripts/embed-assets.mjs (run by `npm run deploy`).
import worker, { Room } from './index.js';
import { FILES } from './generated/assets.js';
import { makeStaticAssets } from './static.js';

export { Room };

const ASSETS = makeStaticAssets(FILES);
const withAssets = (env) => Object.create(env, { ASSETS: { value: ASSETS } });

export default {
  fetch: (request, env, ctx) => worker.fetch(request, withAssets(env), ctx),
  scheduled: (event, env, ctx) => worker.scheduled(event, withAssets(env), ctx),
};
