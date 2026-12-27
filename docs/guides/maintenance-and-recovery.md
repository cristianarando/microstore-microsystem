# Backups, upgrades and recovery

Keep the release package, the store's environment and keys, and a verified portable backup. Store the keys in a protected location separate from the backup files. Record the business, source installation ID, version, backup time and last successful recovery exercise.

## Check the store and its backups

- Use `/api/v1/health` for the running version. As the owner, open “Respaldos e integridad” and check the foreign-key, physical stock, reservation and cash reconciliation counters. A healthy result shows zero errors.
- The process runs daily maintenance at **03:00 Bolivia time** and checks for overdue work on startup. A completed backup less than 20 hours old suppresses the startup copy. The daily job still runs after a recent manual copy. A request that has passed its confirmation deadline cannot reserve stock, even before the daily job cancels it. For an on-demand run choose “Crear respaldo”. Refresh until its status is “Completado”.
- Set `EXTERNAL_BACKUP_DIR` to the absolute path of a pre-mounted external disk or network storage directory, for example `E:/MicrostoreBackups/Acme` or `/mnt/store-backups/acme`. Create the directory first, grant the service account access and restart with the setting.
- The service stages each copy, reads the files back, verifies SHA-256 and publishes a completed directory named for the run. Check the owner's external-copy status and time after the first backup. The page flags a copy older than 24 hours and shows the most recent local snapshot, successful external verification and recorded restore. A failed external transfer gets one automatic retry. If the retry fails, check the mount, free space and permissions, then create another backup. The local backup remains available. Manage retention separately on the external destination.

A portable backup consists of `snapshot.enc`, `manifest.json` and every file listed in the manifest under `media/`, which can include database parts, product images and private expense attachments. Keep the entire completed directory together. The main download button supplies only the encrypted snapshot.

## Reconcile an existing installation

1. Keep the current release and a verified portable backup. Rehearse the upgrade and restore on isolated storage. Retain a copy of the original evidence.
2. Run the new migrations on the rehearsal store. Check the owner’s stock, reservation, cash and cost counters in “Respaldos e integridad”. A drawer with missing close amounts or a mismatch in its ledger requires investigation. A correctly recorded cash difference is valid.
3. A historic fractional unit cost raises an alert. It still permits the original evidence to be backed up and restored. For each affected branch, use the cost review in “Inventario”. See the [user guide](user-manual.md). Review pre-existing integer values against invoices too. An integer check cannot reveal earlier rounding drift.
4. Test a sale, exchange, transfer, external copy and restore with disposable data before accepting the upgrade. Confirm the external mount, free space, permissions, timestamps and restoration duration on the target host. If rollback is necessary, restore the previous release and its matching pre-upgrade snapshot together. Reconcile post-upgrade transactions before resuming service.

## Download a portable copy on demand

The release includes `scripts/store-transfer.py`. Give it a JSON configuration on standard input. The URL is the store origin, without a path. Remote connections use HTTPS. Local rehearsals can use loopback HTTP. Protect configuration files containing operations credentials.

For a download, choose a **new directory** under an existing parent. Put the following in `download.json` outside the repository, replacing the example values.

```json
{
  "directory": "D:/StoreCopies/acme-before-upgrade",
  "source": {
    "url": "https://shop.example.com",
    "operations_secret": "<source OPERATIONS_SECRET>"
  }
}
```

From the release directory, use the command for your shell with the actual path to your private JSON file.

```powershell
Get-Content -Raw D:/Private/download.json | python scripts/store-transfer.py
```

```sh
python3 scripts/store-transfer.py < /secure/config/download.json
```

The command creates a fresh backup, downloads the snapshot and all listed files, checks their digests and writes the local manifest. A successful command prints the backup ID. If interrupted, use a new destination for the next download. A completed external copy from the service can also be used directly for recovery.

## Restore on an isolated target

1. Choose the release compatible with the backup. Extract it into a separate directory, provision an empty `DATA_DIR` and a separate port and URL. Keep the target off the live storefront. Generate a new target installation ID and its own `OPERATIONS_SECRET`. Configure the source's `BACKUP_SECRET` to decrypt the files. Preserve the original `AUTH_SECRET` and `TRACKING_SECRET` for existing authenticator enrollments and tracking links.
2. Start the target as described in [Installation](installation.md). Leave the first-owner wizard untouched. The restore requires a target with no users, orders or earlier restore in progress. Owner and staff records come from the backup.
3. Point `restore.json` at the completed backup directory and the **target's** operations credential.

   ```json
   {
     "directory": "D:/StoreCopies/acme-before-upgrade",
     "target": {
       "url": "http://127.0.0.1:3010",
       "operations_secret": "<target OPERATIONS_SECRET>"
     }
   }
   ```

4. Run the tool with that file. In PowerShell, use `Get-Content -Raw D:/Private/restore.json | python scripts/store-transfer.py`. In a POSIX shell, use `python3 scripts/store-transfer.py < /secure/config/restore.json`. It verifies the snapshot and manifest files, reconstructs records and objects, and reconciles the restored store. If interrupted, retain the failed target for diagnosis and repeat against a fresh empty target.
5. The recovered store finishes in maintenance mode. Sign in as the original owner. Check integrity, a real historic tracking link and receipt, a product image and any private receipt attachment. Compare open drawers, branch stock, reservations, unconfirmed orders and transfers with the backup time. Restart the target and repeat a representative read. Record the recovery result.
6. For live recovery, account for orders or cash taken after the snapshot, stop the previous writer and switch the service or proxy to the verified target. Use the original public origin so customer links reach it. Turn off maintenance under “Configuración” when the owner is ready. For a rehearsal, keep the target private.

## Upgrade an existing business

1. Record the live version and retain its release package and protected configuration. Agree a write cutoff with the team. Resolve pending checkout responses, stop staff transactions and enable maintenance mode. Record a few order codes, branch balances, reservations and the current drawer figures for comparison.
2. On the **old** release, create and verify a complete portable copy while sales are paused. Keep that backup with its matching release. Rehearse restoration and the upgrade against an isolated copy before changing the live service.
3. Stage the new release separately. Stop the old service. Give the new service the same installation ID, secrets, persistent data directory and public origin. From its release directory, run `node --env-file=.env dist/server/index.js --migrate`, then start with `node --env-file=.env dist/server/index.js`. From a compiled source checkout, `pnpm db:migrate` runs the same migration. The migrator checks recorded file names and checksums and applies outstanding SQL in a transaction. On a checksum or history error, stop and check the identity of the release and database against your records.
4. Check health and reconciliation. On an upgrade from the original single-location release, check “Principal” for existing stock, order reservations, historical sales and open drawers. Confirm the branch grants, settings, tracking link and sample transactions from step 1. Disable maintenance and have the owner verify the first new transaction.

**Roll back a failed upgrade.** Keep the failed release and data for investigation. Run the retained previous release against a fresh data directory and restore its matching **pre-upgrade** portable backup using the steps above. Reconcile all activity after the backup timestamp before routing the business back. The application supplies forward SQL migrations. Returning to an older release requires a database compatible with that release.
