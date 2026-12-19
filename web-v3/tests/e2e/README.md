# Auth E2E harness

Twelve Playwright scenarios for the sign-in screen: email OTP (new, existing,
invalid, expired, resend, change email), Google OAuth (new, existing, cancel,
failure), session persistence and logout + relogin.

## Prerequisites (local only)

1. **Google test double** (real authorization-code flow, Google's servers
   replaced only for the test):
   ```bash
   node web-v3/tests/e2e/google-mock.mjs        # port 8790
   ```
2. **Worker** on 8787, pointed at the mock and at web-v3 on 3001. The OTP is
   logged because `MAIL_DEBUG_BODY=true`; the API never returns it.
   This is a development-only setting and `src/env.ts` refuses it in production.
   ```bash
   npx wrangler dev --port 8787 --show-interactive-dev-session=false \
     --var APP_BASE_URL:http://localhost:3001 \
     --var CORS_ORIGINS:http://localhost:3000,http://localhost:3001 \
     --var MAIL_PROVIDER:console --var MAIL_DEBUG_BODY:true \
     --var GOOGLE_CLIENT_ID:staoky-e2e-client \
     --var GOOGLE_CLIENT_SECRET:e2e-secret \
     --var GOOGLE_REDIRECT_URI:http://localhost:8787/v1/auth/google/callback \
     --var GOOGLE_AUTHORIZE_URL:http://localhost:8790/authorize \
     --var GOOGLE_TOKEN_URL:http://localhost:8790/token \
     --var GOOGLE_JWKS_URL:http://localhost:8790/jwks
   ```
3. **web-v3** on 3001: `npm run dev` in `web-v3/`.

The Worker keeps rate limits in memory: restart it before a full run.

## Run

```bash
NODE_PATH=/home/selnker/.npm-global/lib/node_modules/@playwright/cli/node_modules \
  node web-v3/tests/e2e/auth.mjs
```

`PLAYWRIGHT_MODULE` can point at another Playwright install; `E2E_BASE_URL`,
`E2E_API_URL`, `E2E_GOOGLE_MOCK_URL` and `E2E_WRANGLER_LOG` override the defaults.
The mock's `/control` endpoint switches scenario (`new`, `existing`, `cancel`,
`failure`) and the identity it signs between tests.