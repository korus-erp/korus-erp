import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { ApplicationError } from '../common/errors/application-error.js';

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(network, prefix, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
blocked.addSubnet('2001::', 23, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');
blocked.addSubnet('3fff::', 20, 'ipv6');

export function isPublicSmtpAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  return family === 6 && publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

/** Retorna IP validado para fixar a conexão e impedir uma segunda resolução DNS. */
export async function resolveSmtpDestination(host: string, port: number): Promise<string> {
  if (process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1', '::1'].includes(host)) {
    return host === 'localhost' ? '127.0.0.1' : host;
  }
  try {
    if (![25, 465, 587, 2525].includes(port)) throw new Error();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const records = isIP(host) ? [{ address: host }] : await Promise.race([
      lookup(host, { all: true }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('DNS indisponível.')), 5_000);
        timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
    if (!records.length || records.some(({ address }) => !isPublicSmtpAddress(address))) throw new Error();
    return records[0].address;
  } catch {
    throw new ApplicationError('VALIDATION', 'Destino SMTP inválido ou indisponível.');
  }
}
