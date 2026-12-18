import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const url = process.env.WALLET_URL ?? 'http://127.0.0.1:3001/graphql';

async function graphql(query, variables = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.WALLET_API_TOKEN
        ? { Authorization: 'Bearer ' + process.env.WALLET_API_TOKEN }
        : {}),
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  return result;
}

function success(result) {
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
  return result.data;
}

async function wallet(name, details = false) {
  const result = await graphql(
    `query ($name: String!, $details: Boolean!) {
      user(name: $name) {
        name
        accounts {
          id currency balance available
          transactions @include(if: $details) { amount createdAt }
        }
        monthlyStats @include(if: $details) { month currency income expense count }
      }
    }`,
    { name, details },
  );
  const { user } = success(result);
  if (user === null) return null;
  assert.equal(user.name, name);
  return {
    accounts: Object.fromEntries(user.accounts.map((a) => [a.id, a])),
    monthlyStats: user.monthlyStats,
  };
}

async function accounts(name) {
  return (await wallet(name)).accounts;
}

function checkMonth(user, month, currency, income, expense, count) {
  const row = user.monthlyStats.find(
    (r) => r.month === month && r.currency === currency,
  );
  assert.deepEqual(row, { month, currency, income, expense, count });
}

test('Alice has case-sensitive accounts, open holds and separate currency totals', async () => {
  const alice = await wallet('Alice', true);
  assert.equal(await wallet('Unknown user'), null);
  assert.deepEqual(await accounts('Dave'), {});
  assert.deepEqual(Object.keys(await accounts('alice')), ['401']);
  assert.deepEqual(
    Object.values(alice.accounts).map((a) => [
      a.id, a.currency, a.balance, a.available,
    ]),
    [
      [101, 'USD', '5723.68', '5423.68'],
      [102, 'USD', '501.23', '301.23'],
      [103, 'EUR', '972.62', '972.62'],
      [104, 'GBP', '0.00', '0.00'],
    ],
  );
  checkMonth(alice, '2026-01', 'USD', '2500.40', '215.66', 7);
  checkMonth(alice, '2026-02', 'EUR', '1012.00', '59.97', 4);
});

test('Charlie receives the Dec 31 deposit in January UTC', async () => {
  const charlie = await wallet('Charlie', true);
  const deposit = charlie.accounts[301].transactions.find(
    (tx) => tx.amount === '1000.00',
  );
  assert.equal(
    new Date(deposit.createdAt).toISOString(),
    '2026-01-01T01:00:00.000Z',
  );
  checkMonth(charlie, '2026-01', 'USD', '1250.00', '77.77', 3);
});

test('Bob has reserved funds and an April chargeback reversing a refund', async () => {
  const bob = await wallet('Bob', true);
  assert.deepEqual(
    Object.values(bob.accounts).map((a) => [a.balance, a.available]),
    [
      ['620.57', '560.57'],
      ['309.40', '309.40'],
      ['150.00', '116.67'],
    ],
  );
  checkMonth(bob, '2026-03', 'USD', '10.00', '489.18', 6);
  checkMonth(bob, '2026-04', 'USD', '0.00', '0.00', 2);
});

// Only enable against a disposable seeded database. Successful runs restore
// both balances, but the ledger retains every completed operation.
if (process.env.WALLET_WRITE_TESTS === '1') {
  function mutate(
    operation,
    amount,
    requestId = randomUUID(),
    from = 1001,
    to = 401,
  ) {
    const target =
      operation === 'transfer'
        ? `fromAccountId: ${from}, toAccountId: ${to}`
        : `accountId: ${from}`;
    return graphql(
      `mutation ($amount: String!, $requestId: String!) {
      tx: ${operation}(${target}, amount: $amount, requestId: $requestId) {
        id amount createdAt status
      }
    }`,
      { amount, requestId },
    );
  }

  function concurrent(operation) {
    return Promise.all(Array.from({ length: 4 }, () => operation()));
  }

  function rejected(result, reason) {
    assert.equal(result.data, null);
    assert.match(result.errors[0].message, reason);
  }

  test('invalid requests and attempts to spend held funds are rejected', async () => {
    for (const amount of ['0', '-1', '0.001', '1e2', 'NaN']) {
      rejected(await mutate('deposit', amount), /positive amount/i);
    }
    rejected(
      await mutate('deposit', '1', randomUUID(), 999999),
      /account not found/i,
    );
    rejected(
      await mutate('transfer', '1', randomUUID(), 1001, 1001),
      /different/i,
    );
    rejected(
      await mutate('transfer', '1', randomUUID(), 1001, 103),
      /currencies/i,
    );
    const before = await accounts('Bob');
    rejected(
      await mutate('withdraw', '560.58', randomUUID(), 201),
      /insufficient funds/i,
    );
    assert.deepEqual(await accounts('Bob'), before);
  });

  test('concurrent retries credit once and transfers update both balances', async () => {
    const before = await accounts('Alice Jr');
    const recipient = await accounts('alice');
    assert.equal(before[1001].balance, '999.99');
    assert.equal(recipient[401].balance, '139.99');
    const key = randomUUID();
    const results = await concurrent(() => mutate('deposit', '0.01', key));
    const txs = results.map((result) => success(result).tx);
    for (const tx of txs) assert.deepEqual(tx, txs[0]);
    assert.equal(txs[0].status, 'COMPLETED');
    rejected(await mutate('deposit', '0.02', key), /already used/i);
    assert.equal((await accounts('Alice Jr'))[1001].balance, '1000.00');
    success(await mutate('transfer', '0.01'));
    assert.equal((await accounts('alice'))[401].balance, '140.00');
    assert.deepEqual(await accounts('Alice Jr'), before);
    success(await mutate('transfer', '0.01', randomUUID(), 401, 1001));
    success(await mutate('withdraw', '0.01'));
    assert.deepEqual(await accounts('alice'), recipient);
    assert.deepEqual(await accounts('Alice Jr'), before);
  });

  test('only one concurrent withdrawal can spend the same funds', async () => {
    const before = await accounts('Alice Jr');
    assert.equal(before[1001].available, '999.99');
    const results = await concurrent(() => mutate('withdraw', '600.00'));
    assert.equal(
      results.filter((r) => r.data?.tx?.status === 'COMPLETED').length,
      1,
    );
    assert.equal(results.filter((r) => r.errors?.length).length, 3);
    assert.equal((await accounts('Alice Jr'))[1001].available, '399.99');
    success(await mutate('deposit', '600.00'));
    assert.deepEqual(await accounts('Alice Jr'), before);
  });
}
