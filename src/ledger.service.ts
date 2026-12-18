import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service.js';
import type { WalletTransaction } from './wallet.types.js';

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async post(
    accountFromId: number | null,
    accountToId: number | null,
    amount: string,
    requestId: string | null = null,
  ): Promise<WalletTransaction> {
    if (
      !/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(amount) ||
      !/[1-9]/.test(amount)
    ) {
      throw new BadRequestException(
        'Expected a positive amount with up to two decimal places',
      );
    }
    if (requestId !== null && !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId)) {
      throw new BadRequestException('Invalid request ID');
    }
    if (accountFromId === accountToId) {
      throw new BadRequestException('Accounts must be different');
    }

    try {
      const row = await this.prisma.$transaction(
        async (tx) => {
          // Lock accounts in ID order for both transfer directions.
          const accounts = await tx.$queryRaw<{ currency: string }[]>`
            SELECT currency FROM accounts
            WHERE id IN (${accountFromId}::int, ${accountToId}::int)
            ORDER BY id FOR UPDATE
          `;
          const transfer = accountFromId !== null && accountToId !== null;
          if (accounts.length !== (transfer ? 2 : 1)) {
            throw new BadRequestException('Account not found');
          }
          if (transfer && accounts[0].currency !== accounts[1].currency) {
            throw new BadRequestException('Currencies must match');
          }

          if (requestId !== null) {
            const previous = await tx.transaction.findUnique({
              where: { requestId },
            });
            if (
              previous &&
              (previous.accountFromId !== accountFromId ||
                previous.accountToId !== accountToId ||
                !previous.amount.equals(amount))
            ) {
              throw new BadRequestException('Request ID already used');
            }
            if (previous) return previous;
          }

          // Read fresh balances after acquiring the locks.
          if (accountFromId !== null) {
            const [funds] = await tx.$queryRaw<{ sufficient: boolean }[]>`
              SELECT available >= ${amount}::numeric AS sufficient
              FROM account_balances WHERE account_id = ${accountFromId}
            `;
            if (!funds?.sufficient) {
              throw new BadRequestException('Insufficient funds');
            }
          }

          return tx.transaction.create({
            data: {
              accountFromId,
              accountToId,
              amount,
              requestId,
              status: 'COMPLETED',
              createdAt: new Date(),
            },
          });
        },
        { isolationLevel: 'ReadCommitted' },
      );

      return {
        id: row.id,
        amount: row.amount.toFixed(2),
        status: row.status,
        createdAt: row.createdAt,
      };
    } catch (error: unknown) {
      if (error instanceof BadRequestException) throw error;
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        throw new BadRequestException('Request ID already used');
      }
      throw new Error('Transaction could not be processed');
    }
  }
}
