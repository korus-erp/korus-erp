import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { httpErrorResponse } from './http-error-response.js';
import { ApplicationError } from './application-error.js';
import {
  LoginLimitedException,
  LoginUnavailableException,
} from './login-error.js';

export function unexpectedDiagnostic(error: Error) {
  const exceptionType = [
    'Error',
    'TypeError',
    'RangeError',
    'ReferenceError',
    'SyntaxError',
    'URIError',
    'EvalError',
    'AggregateError',
  ].includes(error.name)
    ? error.name
    : 'Error';
  // Remove the WHOLE message, including multiline ORM diagnostics. Retain
  // only frame locations, never function names, queries or arbitrary text.
  const header = error.message ? `${error.name}: ${error.message}` : error.name;
  const stack = error.stack;
  const frames = stack?.startsWith(header)
    ? stack
        .slice(header.length)
        .split('\n')
        .flatMap((line) => {
          const location =
            /^\s+at (?:.* \()?((?:file:\/\/\/|[A-Za-z]:[\\/]|\/|node:)(?:[A-Za-z0-9_./\\:@+ -]|%20)+:\d+:\d+)\)?$/.exec(
              line,
            )?.[1];
          return location ? [`    at ${location}`] : [];
        })
    : [];
  return {
    exceptionType,
    trace: frames.length ? `${exceptionType}\n${frames.join('\n')}` : undefined,
  };
}

@Catch()
export class ApplicationExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApplicationExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const requestId = /^[a-zA-Z0-9-]{1,100}$/.test(request.id)
      ? request.id
      : randomUUID();
    const response = httpErrorResponse(error, requestId);
    const pathname = request.url.split('?')[0] ?? '';
    if (pathname === '/auth/login')
      reply.header('Cache-Control', 'no-store');
    if (
      error instanceof LoginLimitedException ||
      error instanceof LoginUnavailableException
    ) {
      reply.header('Retry-After', String(error.retryAfter));
      reply.header('Cache-Control', 'no-store');
    }
    if (
      (request.method === 'GET' &&
        /^\/empresas\/[^/]+\/(?:filiais\/[^/]+\/)?ordens-servico(?:\/[^/]+)?$/.test(
          pathname,
        )) ||
      /^\/empresas\/[^/]+\/(?:filiais\/[^/]+\/)?vendas(?:\/.*)?$/.test(pathname) ||
      /^\/empresas\/[^/]+\/(?:filiais\/[^/]+\/)?clientes(?:\/.*)?$/.test(pathname)
    ) {
      reply.header('Cache-Control', 'no-store');
    }
    if (response.code === 'INTERNAL') {
      const diagnostic =
        error instanceof Error &&
        !(error instanceof ApplicationError) &&
        !(error instanceof HttpException)
          ? unexpectedDiagnostic(error)
          : undefined;
      // The diagnostic trace is a separate server-only Logger argument.
      // Never serialize the exception, causes or request data into either log
      // metadata or the public response.
      this.logger.error(
        {
          event: 'http_request_failed',
          requestId,
          operation: request.routeOptions.url ?? 'unmatched',
          method: request.method,
          statusCode: response.statusCode,
          result: 'INTERNAL',
          ...(diagnostic ? { exceptionType: diagnostic.exceptionType } : {}),
        },
        diagnostic?.trace,
      );
    }
    reply.status(response.statusCode).send(response);
  }
}
