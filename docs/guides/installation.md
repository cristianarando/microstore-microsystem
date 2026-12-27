# Install Microstore

Use this guide once for each independent business. Several branches of the same business share one installation, product catalog and set of users. For an existing store with orders, follow [Backups, upgrades and recovery](maintenance-and-recovery.md).

## Prepare the host

Install Node.js 24.10 or newer and check `node --version`. The release ZIP contains the compiled application, web assets and SQL migrations. Python 3.9 or newer is needed for the portable backup and restore tool. Keep a copy of the release ZIP with the business's deployment records.

Choose a private release directory and a separate, persistent local directory for the SQLite database and objects. For example, on Windows use `C:/Microstore/acme/releases/1.1.0` and `C:/Microstore/acme/data`. On Linux use `/srv/microstore/acme/releases/1.1.0` and `/var/lib/microstore/acme`. The service account needs to read the release and write the data. A pre-created data directory on POSIX must belong to that account and have mode `0700`. On Windows, restrict the directory and configuration file through their access control lists.

## Install from the ZIP

1. Extract `microstore-self-hosted.zip`. Open a terminal in the extracted directory containing `package.json`. Run all commands below there.
2. Generate the business's configuration. If `.env` already exists, the command returns an error and preserves its contents.

   ```sh
   node scripts/setup-env.mjs
   ```

3. Edit `.env` with a text editor. Set `DATA_DIR` to the absolute persistent path selected above. Keep the generated `INSTALLATION_ID`, `SETUP_TOKEN`, `AUTH_SECRET`, `TRACKING_SECRET`, `BACKUP_SECRET` and `OPERATIONS_SECRET`. Save a protected copy separately. Use independent values, data directories, origins and ports when hosting multiple businesses.
4. Apply the migrations and start the server.

   ```sh
   node --env-file=.env dist/server/index.js --migrate
   node --env-file=.env dist/server/index.js
   ```

   The first command checks the recorded SQL checksums, applies pending migrations and exits. It is safe to repeat. The second command also runs migrations at startup, then keeps serving requests. Run one server process per data directory.
5. For a local first run, leave `PUBLIC_ORIGIN` unset and visit `http://127.0.0.1:3000/admin` on the host. If the wizard is already behind your HTTPS proxy, visit the configured public address instead. Enter the store name, owner name, email, a password of 12–128 characters and the generated `SETUP_TOKEN`. Sign in with the owner's email and password.
6. Visit `/api/v1/health`. Check that `ok` is true and the version matches the release. Stop the foreground process with Ctrl+C, start it again with the same configuration, and sign in again. The store name and owner should still be present.

## Put the store on its own domain

Keep `HOST=127.0.0.1` when the reverse proxy runs on the same host. Set `PORT` to its upstream port and `PUBLIC_ORIGIN` to the exact HTTPS origin customers use, for example `https://shop.example.com`. Configure the proxy to forward requests to that port and allow the order event stream to stay open. If client-IP forwarding is required, set `TRUST_PROXY_IP` to the address of the trusted proxy that connects to the process.

Configure your service manager with the release directory as its working directory, the service account as its identity, and the same Node start command as above. Prefer an absolute path to the Node executable in the service definition. Restart with the updated environment. From the public origin, check health, sign in, save a store setting and open the catalog. If a write reports an origin mismatch, compare the browser's scheme, hostname and port with `PUBLIC_ORIGIN`.

## Build the distribution from source

From the repository root, use the pnpm version pinned in `package.json`. The final packaging step uses Python.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm verify:artifact
pnpm release:package
```

The output is `outputs/microstore-self-hosted.zip`. Install it using the steps above. To run directly from a compiled checkout, `pnpm setup:env`, `pnpm db:migrate` and `pnpm start` invoke the corresponding setup, migration and server commands. For staff practice, use a separate installation with its own configuration and data.

Once the installation survives a restart, give the owner the sign-in address and complete [New business implementation](new-business.md).

## Choose the public tracking period

New environment files generated with `setup:env` include `TRACKING_RETENTION_DAYS=90`. A value from 1 to 3650 limits tracking after delivery or cancellation. The deadline leaves active orders and accounting records intact. Existing installations without the variable keep their previous link lifetime. Before enabling or changing it, review the effect on old links, set the value in the private environment file, restart the service and verify a test order. Never send actual tracking links to support logs.
