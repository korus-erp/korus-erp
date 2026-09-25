import { criarHashDeSenha, verificarSenha } from './senha.js';

describe('hash de senha', () => {
  it('usa salt diferente e verifica somente a senha correta', async () => {
    const primeira = await criarHashDeSenha('senha-segura');
    const segunda = await criarHashDeSenha('senha-segura');

    expect(primeira).not.toBe(segunda);
    await expect(verificarSenha('senha-segura', primeira)).resolves.toBe(true);
    await expect(verificarSenha('senha-incorreta', primeira)).resolves.toBe(false);
  });

  it('rejeita senha vazia', async () => {
    await expect(criarHashDeSenha('')).rejects.toThrow(/senha.*vazia/i);
  });
});
