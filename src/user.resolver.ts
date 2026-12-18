import { Args, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { UserService } from './user.service.js';
import {
  Account,
  MonthlyStats,
  User,
  WalletTransaction,
} from './wallet.types.js';

@Resolver(() => User)
export class UserResolver {
  constructor(private readonly users: UserService) {}

  @Query(() => User, { nullable: true })
  user(@Args('name') name: string) {
    return this.users.getUser(name);
  }

  @ResolveField(() => [Account])
  accounts(@Parent() user: User) {
    return this.users.getAccounts(user.id);
  }

  @ResolveField(() => [MonthlyStats])
  monthlyStats(@Parent() user: User) {
    return this.users.getMonthlyStats(user.id);
  }
}

@Resolver(() => Account)
export class AccountResolver {
  @ResolveField(() => [WalletTransaction])
  transactions(@Parent() account: Account) {
    return account.loadHistory();
  }
}
