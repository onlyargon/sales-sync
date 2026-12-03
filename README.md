# SalesSync

SalesSync is a Next.js application that searches and edits sales transactions in Neon PostgreSQL and MongoDB Atlas. The interface uses shadcn/ui and Tailwind CSS.

## Run the application

1. Install Node.js 22.12 or later and run `npm ci`.
2. Copy `.env.example` to `.env.local` if the file does not exist. Set the following values.

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon pooled PostgreSQL connection string for the app and worker |
   | `DIRECT_DATABASE_URL` | Neon direct connection string for the same branch and database, used during import |
   | `MONGODB_URI` | MongoDB Atlas driver connection string |
   | `MONGODB_DB` | MongoDB database name. The default is `sales_sync`. |

   Use a Neon role that can create tables in the `sales_sync` schema. Give the Atlas database user read and write access to the selected database and add this machine's outbound IP to the Atlas IP access list. [Neon connection setup](https://neon.com/docs/connect/connect-from-any-app), [Atlas connection setup](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/?interface=atlas-ui).

3. Import the transactions CSV. Use `--check` before the path to validate the CSV and preview the counts without database access.

   ```sh
   npm run db:import -- /path/to/Sales_transactions_2022_2025.csv
   ```

4. Run `npm run dev` and open [SalesSync](http://127.0.0.1:3000). This starts the web app and the replication worker. To run the production build on this machine, use `npm run build` followed by `npm start`.

## Run on Vercel

Set `DATABASE_URL`, `MONGODB_URI`, and `MONGODB_DB` for the Vercel deployment. Saving a shared transaction starts replication after the response. The dashboard's replication status checks also retry queued edits when their backoff has elapsed. The deployed app handles both operations.

## Verify the assignment

1. Check that the dashboard shows 18,000 unique transactions and 6,000 in each storage group. **PostgreSQL** and **MongoDB** each list 12,000 records. **All databases** lists each transaction once.
2. Search by transaction ID, product, customer, or any CSV field. Switch the database scope to see which database holds the record.
3. Edit a PostgreSQL-only or MongoDB-only transaction. Search for the edited value in its database scope.
4. Edit a shared transaction in either view. Check the PostgreSQL and MongoDB revision numbers in the editor. Wait for **In sync**, then look up the same ID in the MongoDB view to confirm the new value.

## Data allocation and replication

The transactions file has 18,045 rows. The importer skips 45 exact repeats and keeps 18,000 unique transaction IDs. It sorts by `Transaction_ID` and assigns records in rotation to PostgreSQL only, MongoDB only, and both. It rejects conflicting duplicate IDs and verifies the final placement against each database. You can rerun the same import to recover from an interruption. Existing edits survive the rerun.

The data dictionary defines the 36 imported fields. PostgreSQL uses typed columns, and MongoDB stores each transaction as a document. Transaction IDs are stable. Order year is recalculated when the order date changes.

A shared edit saves the new revision and schedules replication in one PostgreSQL transaction. The worker locks a due outbox entry, reads that revision, and writes it to MongoDB if the MongoDB revision is older or the copy is missing. It marks the job delivered after MongoDB acknowledges the write. A failed transfer remains in the outbox and retries with backoff. Applying the same revision again is safe if a worker stops before marking it delivered.

PostgreSQL is the source of truth for shared transactions. Edits from the MongoDB view follow the same PostgreSQL-to-MongoDB path. Single-database transactions stay in their assigned database. Concurrent edits with stale revisions receive a conflict and can reload the current data.

The app binds to localhost for a single-user demonstration. Keep the web app and replication worker running during the demonstration.
