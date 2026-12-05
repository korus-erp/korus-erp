import { ServiceUnavailableException } from '@nestjs/common';

export const STORAGE_UNAVAILABLE_MESSAGE =
  'Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes.';

export class StorageUnavailableException extends ServiceUnavailableException {
  constructor() {
    super(STORAGE_UNAVAILABLE_MESSAGE);
  }
}
