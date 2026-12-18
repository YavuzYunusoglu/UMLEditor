# UML Studio short links

The Worker stores an encrypted, compressed snapshot under a random 12-character code. The short URL keeps the document key in its URL fragment, which browsers do not send in the request. A recipient can open the read-only diagram, while the Worker only receives ciphertext.

Links expire after one year. The Worker does not use the diagram name to find a document; the visible filename portion is only a human-readable label.

## One-time setup

1. Create or sign in to a Cloudflare account and install Node.js.
2. From this folder, create a KV namespace:

   ```powershell
   npx wrangler kv namespace create SHARES
   ```

3. Copy `wrangler.toml.example` to `wrangler.toml`, replace the KV `id` with the ID printed by the command, and set `ALLOWED_ORIGINS` to the exact published site origin. For GitHub Pages this is only the host, such as `https://yavuzyunusoglu.github.io` (no repository path).
4. Deploy the Worker:

   ```powershell
   npx wrangler deploy
   ```

5. Copy the deployed `https://…workers.dev` URL into `shareApiUrl` in `js/config.js`, then publish the app files.

Sharing requests send only the encrypted snapshot to the Worker. The decryption key stays in the short link fragment. Anyone with the full link can view the snapshot. The Worker accepts requests only from origins listed in `ALLOWED_ORIGINS` and removes stored links after one year.
