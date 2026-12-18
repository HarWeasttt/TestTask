# Decisions

## Money type

Chosen: PostgreSQL stores amounts as `NUMERIC(18,2)`. GraphQL returns
strings so `0.10` keeps both decimal places (`prisma/schema.prisma`,
`src/wallet.types.ts`).

I chose `NUMERIC(18,2)` to avoid floating-point errors in monetary
calculations. I return amounts as strings in GraphQL to preserve precision
and keep two decimal places.
For example, the README shows `{"amount": "0.10"}`. With GraphQL `Float`,
the same amount would appear as `{"amount": 0.1}`, without the trailing zero.

## Primary keys and seed data

Chosen: The seed inserts IDs directly. The ledger migration advances
each sequence past the seeded IDs so the next transaction can use 71
(`prisma/migrations/20261217120000_ledger/migration.sql`).

The seed data specified IDs explicitly, so the sequences did not advance.
The first insert using an automatically generated ID would have caused a
primary key conflict. I used `setval()` to synchronize the sequences.

## Balance and available

Chosen: The `account_balances` view in the ledger migration sums completed
credits and debits. Available funds exclude open outgoing holds. A failed
or completed child closes the hold, even if only 64.50 of 80.00 was
charged, as in transactions 23 and 24.

I include only `COMPLETED` transactions in `balance`. To calculate `available`,
I subtract active outgoing holds (`HELD`) from `balance`. I use `parent_id`
to identify which holds have been closed. When Alice was charged $64.50
against an $80.00 hold, the remaining $15.50 was released.

## Monthly stats

Chosen: Group by UTC month and currency, excluding transfers between
a user's own accounts (`src/user.service.ts`). Refunds adjust the original
category in the month they arrive. Bob's April refund and chargeback
cancel out but still count as two transactions.

I use UTC to determine which month each transaction falls in. I include only
`COMPLETED` transactions and exclude transfers between a user's own accounts.
Refunds reduce expenses, and reversing a refund adds the amount back to
expenses. I calculate monthly totals separately for each currency.

## Mutations and concurrency

Chosen: `src/ledger.service.ts` locks accounts in ID order, then reads
available funds under `READ COMMITTED`. Both replicas use the same
database locks. Retrying with the same request ID and arguments returns
the original transaction.

Both replicas share the same database, so I use `FOR UPDATE` to lock accounts
in ascending ID order to reduce the risk of deadlocks. I check `available`
after acquiring the locks. Reusing the same `requestId` when retrying a
withdrawal prevents a second debit.

## Nested data in GraphQL

Chosen: `src/user.resolver.ts` loads accounts and monthly stats on demand.
The wallet query takes three SQL statements without history. A fourth
fetches transactions for all accounts at once (`src/user.service.ts`).

I use `@ResolveField` to load only the nested fields the client requests.
To avoid N+1 queries, I fetch the transaction history for all accounts in
one SQL query, share the same `Promise` across accounts, and group the
results by account ID in a `Map`. The README query runs three SQL statements
without transaction history and four with it.

## Database initialization

Chosen: One Compose service runs `prisma migrate deploy`. Both replicas
wait for it to succeed (`docker-compose.yml`).

I moved migrations into a separate container that waits until PostgreSQL
is ready. Both application replicas start only after the migrations complete
successfully. Prisma tracks which migrations it has applied, so subsequent
runs skip the seed migration and do not duplicate the data.

## Dockerfile

Chosen: The migration image keeps the Prisma CLI. The app image runs
compiled JavaScript as `node` with production dependencies. It measured
506 MB on ARM64 (`Dockerfile`).

I use a multi-stage build to reduce the size of the final image.
I copy `dist`, `package.json`, and `node_modules` into the runtime image
and run the application as the non-root user `node`.

With prebuilt images, a single replica took an average of 0.73 seconds
across three restarts to respond to a GraphQL `ping`. Starting the full
stack with an empty database took 14.53 seconds from `docker compose up`
to the first successful `ping` through Nginx.

## Template conventions

Chosen: Keep one NestJS app with two replicas (`docker-compose.yml`).
Process-local locks and caches would leave each replica unaware of
writes on the other one.

I kept the tests in `tests/` and continued using Prisma migrations.
Microservices and CQRS would add unnecessary complexity to a project of
this size. I chose `NUMERIC` for precise monetary calculations and moved
locking to PostgreSQL so both replicas share the same locks.

## What I delegated

<!-- OWNER: what you wrote or decided yourself, what you delegated to a
tool, and how you checked the result -->
