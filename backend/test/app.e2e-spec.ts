import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { DatabaseConfig } from './../src/database/database-config.js';
import { PrismaService } from './../src/database/prisma.service.js';

describe('AppController (e2e)', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: 'postgresql://korus_runtime:unused@localhost/test' })
      .overrideProvider(PrismaService)
      .useValue({ onModuleInit: vi.fn(), onModuleDestroy: vi.fn() })
      .compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('does not expose demonstration /authorization/example/* endpoints in runtime', async () => {
    await request(app.getHttpServer())
      .get('/authorization/example/global')
      .expect(404);
    await request(app.getHttpServer())
      .get(
        '/authorization/example/empresa?empresaId=11111111-1111-4111-8111-111111111111',
      )
      .expect(404);
    await request(app.getHttpServer())
      .get(
        '/authorization/example/filial?filialId=22222222-2222-4222-8222-222222222222',
      )
      .expect(404);
  });

  it('mantém a confirmação de conversão ausente da aplicação até B06', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await request(app.getHttpServer())
      .post(`/empresas/${id}/filiais/${id}/orcamentos/${id}/converter`)
      .send({ confirmado: true })
      .expect(404);
  });

  afterEach(async () => {
    await app.close();
  });
});
