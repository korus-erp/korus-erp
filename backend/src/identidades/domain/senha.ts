import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const algoritmo = 'scrypt';
const tamanhoSalt = 16;
const tamanhoHash = 64;

export function senhaAtendePolitica(senha: unknown): senha is string {
  return (
    typeof senha === 'string' &&
    senha.length >= 8 &&
    senha.length <= 36 &&
    /\p{L}/u.test(senha) &&
    /[0-9]/.test(senha)
  );
}

export async function criarHashDeSenha(senha: string): Promise<string> {
  if (!senha) throw new Error('A senha não pode ser vazia.');

  const salt = randomBytes(tamanhoSalt);
  const derivado = (await scrypt(senha, salt, tamanhoHash)) as Buffer;
  return `${algoritmo}$${salt.toString('hex')}$${derivado.toString('hex')}`;
}

export async function verificarSenha(
  senha: string,
  valorPersistido: string,
): Promise<boolean> {
  const [algoritmoPersistido, saltHex, hashHex] = valorPersistido.split('$');
  if (
    algoritmoPersistido !== algoritmo ||
    !saltHex ||
    !hashHex ||
    hashHex.length !== tamanhoHash * 2
  ) {
    return false;
  }

  const esperado = Buffer.from(hashHex, 'hex');
  const atual = (await scrypt(
    senha,
    Buffer.from(saltHex, 'hex'),
    tamanhoHash,
  )) as Buffer;
  return esperado.length === atual.length && timingSafeEqual(esperado, atual);
}
