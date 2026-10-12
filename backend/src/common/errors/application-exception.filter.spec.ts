import { unexpectedDiagnostic } from './application-exception.filter.js';

function errorWithStack(stack: string): Error {
  const error = new Error('sensitive message');
  error.stack = stack;
  return error;
}

describe('unexpectedDiagnostic', () => {
  it.each([
    'C:/Users/test/project/src/file.ts:10:20',
    String.raw`C:\Users\test\project\src\file.ts:10:20`,
    '/file/project/src/file.ts:10:20',
    'file:///C:/Users/test/project/src/file.ts:10:20',
    'C:/Users/Test User/project/src/file.ts:10:20',
    'file:///C:/Users/Test%20User/project/src/file.ts:10:20',
  ])('preserva a localização segura %s', (location) => {
    const diagnostic = unexpectedDiagnostic(
      errorWithStack(`Error: sensitive message\n    at handler (${location})`),
    );

    expect(diagnostic).toEqual({
      exceptionType: 'Error',
      trace: `Error\n    at ${location}`,
    });
  });

  it('remove mensagens, nomes de função e linhas arbitrárias', () => {
    const diagnostic = unexpectedDiagnostic(
      errorWithStack(
        [
          'Error: sensitive message',
          '    at SELECT token=secret',
          '    at unsafe (C:/project/src/file.ts?token=secret:10:20)',
          '    at unsafe (file:///project/src/file.ts%3Ftoken%3Dsecret:10:20)',
          '    at usefulHandler (C:/project/src/file.ts:10:20)',
        ].join('\n'),
      ),
    );

    expect(diagnostic).toEqual({
      exceptionType: 'Error',
      trace: 'Error\n    at C:/project/src/file.ts:10:20',
    });
    expect(JSON.stringify(diagnostic)).not.toContain('sensitive');
    expect(JSON.stringify(diagnostic)).not.toContain('token');
    expect(JSON.stringify(diagnostic)).not.toContain('usefulHandler');
  });
});
