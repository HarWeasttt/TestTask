BEGIN;

ALTER TABLE transactions
  ALTER COLUMN amount TYPE NUMERIC(18, 2) USING amount::text::numeric(18, 2),
  ADD COLUMN request_id VARCHAR(128),
  ADD CONSTRAINT transactions_positive_amount CHECK (amount > 0 AND amount <> 'NaN');

CREATE UNIQUE INDEX transactions_request_id_key ON transactions(request_id);
CREATE INDEX users_name_idx ON users(name);
CREATE INDEX accounts_user_id_idx ON accounts(user_id);
CREATE INDEX transactions_account_from_created_at_id_idx ON transactions(account_from, created_at, id);
CREATE INDEX transactions_account_to_created_at_id_idx ON transactions(account_to, created_at, id);
CREATE INDEX transactions_parent_id_idx ON transactions(parent_id);

-- The seed inserts explicit ids, leaving the serial sequences behind.
SELECT setval('users_id_seq', greatest(max(id), (SELECT last_value FROM users_id_seq))) FROM users;
SELECT setval('accounts_id_seq', greatest(max(id), (SELECT last_value FROM accounts_id_seq))) FROM accounts;
SELECT setval('transactions_id_seq', greatest(max(id), (SELECT last_value FROM transactions_id_seq))) FROM transactions;

CREATE VIEW account_balances AS
SELECT a.id AS account_id, totals.balance, totals.balance - totals.reserved AS available
FROM accounts a
CROSS JOIN LATERAL (
  SELECT coalesce(sum(movement), 0.00) AS balance,
         coalesce(sum(reservation), 0.00) AS reserved
  FROM (
    SELECT amount AS movement, 0.00 AS reservation
    FROM transactions
    WHERE account_to = a.id AND status = 'COMPLETED'
    UNION ALL
    SELECT -amount, 0.00
    FROM transactions
    WHERE account_from = a.id AND status = 'COMPLETED'
    UNION ALL
    -- A terminal child releases the entire hold even for a partial capture.
    SELECT 0.00, h.amount
    FROM transactions h
    WHERE h.account_from = a.id AND h.status = 'HELD'
      AND NOT EXISTS (
        SELECT 1 FROM transactions c
        WHERE c.parent_id = h.id AND c.status IN ('COMPLETED', 'FAILED')
      )
  ) entries
) totals;

COMMIT;
