# UML Studio short links

The Worker stores a compressed, encrypted snapshot under a random 12-character ID. In `#s/filename-code`, the code joins that ID and a 22-character AES-GCM key. The browser only sends the ID when fetching the snapshot. The filename and key stay in the URL fragment.

Links expire after one year. The Worker does not use the diagram name to find a document; the visible filename portion is only a human-readable label.

## Upload limits

Each public IP can submit 5 uploads in a rolling 60 seconds and 50 per UTC day. Shared networks use the same allowance. The Worker checks the origin and payload before reserving an upload. A later storage failure still counts. Reads and CORS preflights do not consume upload slots. A blocked upload returns HTTP 429 with the waiting time in the `Retry-After` header in seconds.

The `SHARE_LIMITS` SQLite Durable Object is keyed by a SHA-256 hash of Cloudflare's `CF-Connecting-IP`. Counters use separate storage from the diagram KV namespace. Missing IP information or a counter outage blocks uploads. The Worker schedules inactive counters for deletion at 00:01 UTC.

## One-time setup

1. Create or sign in to a Cloudflare account and install Node.js.
2. From this folder, create a KV namespace:

   ```powershell
   npx wrangler kv namespace create SHARES
   ```

3. Copy `wrangler.toml.example` to `wrangler.toml`, replace the KV `id` with the ID printed by the command, and set `ALLOWED_ORIGINS` to the exact published site origin. For GitHub Pages this is only the host, such as `https://yavuzyunusoglu.github.io` (no repository path).
4. Keep the `durable_objects.bindings` and `exports.ShareLimit` sections from the template, including when upgrading an existing installation. Deploy with a current Wrangler version (4.176.0 or later):

   ```powershell
   npx wrangler deploy
   ```

5. Copy the deployed `https://…workers.dev` URL into `shareApiUrl` in `js/config.js`, then publish the app files.

Sharing requests send only the encrypted snapshot to the Worker. The decryption key stays in the short link fragment. Anyone with the full link can view the snapshot. The Worker accepts requests only from origins listed in `ALLOWED_ORIGINS` and removes stored links after one year.
