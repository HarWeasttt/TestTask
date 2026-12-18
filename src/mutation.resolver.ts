import { Args, Int, Mutation, Resolver } from '@nestjs/graphql';
import { LedgerService } from './ledger.service.js';
import { WalletTransaction } from './wallet.types.js';

@Resolver()
export class MutationResolver {
  constructor(private readonly ledger: LedgerService) {}

  @Mutation(() => WalletTransaction)
  deposit(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount') amount: string,
    @Args('requestId', { type: () => String, nullable: true })
    requestId?: string | null,
  ): Promise<WalletTransaction> {
    return this.ledger.post(null, accountId, amount, requestId);
  }

  @Mutation(() => WalletTransaction)
  withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount') amount: string,
    @Args('requestId', { type: () => String, nullable: true })
    requestId?: string | null,
  ): Promise<WalletTransaction> {
    return this.ledger.post(accountId, null, amount, requestId);
  }

  @Mutation(() => WalletTransaction)
  transfer(
    @Args('fromAccountId', { type: () => Int }) fromAccountId: number,
    @Args('toAccountId', { type: () => Int }) toAccountId: number,
    @Args('amount') amount: string,
    @Args('requestId', { type: () => String, nullable: true })
    requestId?: string | null,
  ): Promise<WalletTransaction> {
    return this.ledger.post(fromAccountId, toAccountId, amount, requestId);
  }
}
