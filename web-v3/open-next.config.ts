import { defineCloudflareConfig } from '@opennextjs/cloudflare';

/** Defaults: no incremental cache, no queue. The shop's pages are cheap to render. */
export default defineCloudflareConfig();
