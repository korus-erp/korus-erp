import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { loadLocalEnv } from '../config/load-local-env.js';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaAdministradoresRepository } from './prisma-administradores.repository.js';
import { SmtpConviteEmailGateway } from './smtp.gateway.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';
import { SmtpConfigurationRepository } from '../email/smtp-configuration.repository.js';
import { PrismaSmtpConfigurationRepository } from '../email/prisma-smtp-configuration.repository.js';
import { EntregarConvitesService } from './entregar-convites.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [PrismaAdministradoresRepository, SmtpConfigurationService,
    { provide: SmtpConfigurationRepository, useClass: PrismaSmtpConfigurationRepository }],
})
class ConvitesWorkerModule {}

async function main() {
  if (process.argv.length > 2) throw new Error();
  loadLocalEnv(new URL('../../../.env', import.meta.url), [
    'DATABASE_URL',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASSWORD',
    'SMTP_FROM',
    'SMTP_ENCRYPTION_KEY',
    'SMTP_ENCRYPTION_PREVIOUS_KEY',
    'CONVITE_ACTIVATION_URL',
  ]);
  const app = await NestFactory.createApplicationContext(ConvitesWorkerModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    let enviados = 0,
      pendentes = 0;
    for (let i = 0; i < 100; i++) {
      const config = await app.get(SmtpConfigurationService).paraEnvio();
      const service = new EntregarConvitesService(
        app.get(PrismaAdministradoresRepository), new SmtpConviteEmailGateway(config), config.activationUrl,
      );
      const resultado = await service.executar();
      if (resultado === 'VAZIO') break;
      if (resultado === 'ENVIADO') enviados++;
      else pendentes++;
    }
    console.log(
      `Convites confirmados pelo SMTP: ${enviados}. Envios pendentes: ${pendentes}.`,
    );
    if (pendentes) process.exitCode = 1;
  } finally {
    await app.close();
  }
}
main().catch(() => {
  console.error(
    'Não foi possível processar os convites. Verifique a configuração SMTP e o banco; os envios permanecem recuperáveis.',
  );
  process.exitCode = 1;
});
