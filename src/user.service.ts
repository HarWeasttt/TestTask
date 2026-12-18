import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service.js';
import type {
  Account,
  MonthlyStats,
  User,
  WalletTransaction,
} from './wallet.types.js';

type History = Map<number, WalletTransaction[]>;

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  getUser(name: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { name },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
  }

  async getAccounts(userId: number): Promise<Account[]> {
    const accounts = await this.prisma.$queryRaw<
      Omit<Account, 'loadHistory'>[]
    >`
      SELECT a.id, a.currency, b.balance::text, b.available::text
      FROM accounts a
      JOIN account_balances b ON b.account_id = a.id
      WHERE a.user_id = ${userId}
      ORDER BY a.id
    `;

    // Load history once, only if requested.
    let history: Promise<History> | undefined;
    return accounts.map((account) => ({
      ...account,
      loadHistory: async () => {
        history ??= this.getHistory(userId);
        return (await history).get(account.id) ?? [];
      },
    }));
  }

  private async getHistory(userId: number): Promise<History> {
    const rows = await this.prisma.$queryRaw<
      (WalletTransaction & { accountId: number })[]
    >`
      SELECT a.id AS "accountId", t.id, t.amount::text AS amount, t.status::text AS status,
             t.created_at AS "createdAt"
      FROM accounts a
      JOIN transactions t ON a.id IN (t.account_from, t.account_to)
      WHERE a.user_id = ${userId}
      ORDER BY t.created_at, t.id
    `;
    const history: History = new Map();
    for (const { accountId, ...transaction } of rows) {
      const accountHistory = history.get(accountId) ?? [];
      accountHistory.push(transaction);
      history.set(accountId, accountHistory);
    }
    return history;
  }

  getMonthlyStats(userId: number): Promise<MonthlyStats[]> {
    // Reversals keep the original category and their own posting month.
    return this.prisma.$queryRaw<MonthlyStats[]>`
      WITH RECURSIVE flows AS (
        SELECT a.id AS account_id, a.currency,
               to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
               CASE WHEN a.id = t.account_from THEN -t.amount
                    ELSE t.amount END AS delta,
               t.account_from AS origin, t.parent_id
        FROM accounts a
        JOIN transactions t ON a.id IN (t.account_from, t.account_to)
        LEFT JOIN accounts other ON other.id = CASE
          WHEN a.id = t.account_from THEN t.account_to ELSE t.account_from END
        WHERE a.user_id = ${userId} AND t.status = 'COMPLETED'
          AND other.user_id IS DISTINCT FROM a.user_id
        UNION ALL
        SELECT f.account_id, f.currency, f.month, f.delta,
               p.account_from, p.parent_id
        FROM flows f
        JOIN transactions p ON p.id = f.parent_id
      )
      SELECT month, currency,
             round(sum(CASE WHEN origin = account_id THEN 0 ELSE delta END), 2)::text AS income,
             round(sum(CASE WHEN origin = account_id THEN -delta ELSE 0 END), 2)::text AS expense,
             count(*)::int AS count
      FROM flows
      WHERE parent_id IS NULL
      GROUP BY month, currency
      ORDER BY month, currency
    `;
  }
}
