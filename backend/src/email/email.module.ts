import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { SmtpConfigurationRepository } from './smtp-configuration.repository.js';
import { PrismaSmtpConfigurationRepository } from './prisma-smtp-configuration.repository.js';
import { SmtpConfigurationService } from './smtp-configuration.service.js';
import { SmtpConfigurationController } from './smtp-configuration.controller.js';
import { SmtpCredentialsCipher } from './smtp-credentials.js';
import { SmtpTestService } from './smtp-test.service.js';
import { SmtpTransport } from './smtp-transport.js';

@Module({
  imports: [DatabaseModule, AuthorizationModule],
  controllers: [SmtpConfigurationController],
  providers: [SmtpConfigurationService, SmtpCredentialsCipher, SmtpTestService, SmtpTransport,
    { provide: SmtpConfigurationRepository, useClass: PrismaSmtpConfigurationRepository }],
  exports: [SmtpConfigurationService, SmtpTransport],
})
export class EmailModule {}
