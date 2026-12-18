import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('Transaction')
export class WalletTransaction {
  @Field(() => Int)
  id!: number;

  @Field()
  amount!: string;

  @Field()
  createdAt!: Date;

  @Field()
  status!: string;
}

@ObjectType()
export class Account {
  @Field(() => Int)
  id!: number;

  @Field()
  currency!: string;

  @Field()
  balance!: string;

  @Field()
  available!: string;

  loadHistory!: () => Promise<WalletTransaction[]>;
}

@ObjectType()
export class MonthlyStats {
  @Field()
  month!: string;

  @Field()
  currency!: string;

  @Field()
  income!: string;

  @Field()
  expense!: string;

  @Field(() => Int)
  count!: number;
}

@ObjectType()
export class User {
  @Field(() => Int)
  id!: number;

  @Field()
  name!: string;
}
