export class BootstrapSuperAdminConfigurationError extends Error {
  constructor(
    message = 'A configuração administrativa do bootstrap é inválida.',
  ) {
    super(message);
    this.name = 'BootstrapSuperAdminConfigurationError';
  }
}

export class BootstrapSuperAdminValidationError extends Error {
  constructor() {
    super('Nome, e-mail e senha devem ser informados.');
    this.name = 'BootstrapSuperAdminValidationError';
  }
}

export class BootstrapSuperAdminEmailConflictError extends Error {
  constructor() {
    super('O e-mail informado já pertence a outra identidade.');
    this.name = 'BootstrapSuperAdminEmailConflictError';
  }
}
