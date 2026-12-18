import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { LedgerService } from './ledger.service.js';
import { MutationResolver } from './mutation.resolver.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AccountResolver, UserResolver } from './user.resolver.js';
import { UserService } from './user.service.js';

const production = process.env.NODE_ENV === 'production';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      playground: false,
      includeStacktraceInErrorResponses: !production,
      plugins: [
        production
          ? ApolloServerPluginLandingPageDisabled()
          : ApolloServerPluginLandingPageLocalDefault(),
      ],
      formatError(error) {
        if (production && error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
          return {
            message: 'Internal server error',
            extensions: { code: 'INTERNAL_SERVER_ERROR' },
          };
        }
        return error;
      },
    }),
    PrismaModule,
  ],
  providers: [
    AppResolver,
    UserResolver,
    AccountResolver,
    UserService,
    MutationResolver,
    LedgerService,
  ],
})
export class AppModule {}
