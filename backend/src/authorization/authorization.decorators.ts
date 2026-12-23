import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import type { IdentidadeAutenticada } from '../auth/auth.repository.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ConsolidatedReadGuard } from './consolidated-read.guard.js';
import { EmpresaGuard } from './empresa.guard.js';
import { FilialGuard } from './filial.guard.js';
import { GlobalContextGuard } from './global-context.guard.js';
import { ProfileGuard } from './profile.guard.js';
import {
  EMPRESA_PARAM,
  CONSOLIDATED_READ_POST,
  FILIAL_PARAM,
  REQUIRED_PROFILES,
} from './authorization.metadata.js';

export function RequireProfiles(
  ...profiles: IdentidadeAutenticada['perfil'][]
) {
  return SetMetadata(REQUIRED_PROFILES, profiles);
}

export function RequireGlobalAccess() {
  return applyDecorators(
    RequireProfiles('SUPER_ADMIN'),
    UseGuards(SessionGuard, ProfileGuard, GlobalContextGuard),
  );
}

export function RequireFilialAccess(
  empresaParam = 'empresaId',
  filialParam = 'filialId',
) {
  return applyDecorators(
    RequireProfiles('ADMINISTRADOR', 'OPERACIONAL'),
    SetMetadata(EMPRESA_PARAM, empresaParam),
    SetMetadata(FILIAL_PARAM, filialParam),
    UseGuards(SessionGuard, ProfileGuard, EmpresaGuard, FilialGuard),
  );
}

export function RequireConsolidatedRead(empresaParam = 'empresaId', options?: { consultaPost?: boolean }) {
  return applyDecorators(
    RequireProfiles('ADMINISTRADOR'),
    SetMetadata(CONSOLIDATED_READ_POST, options?.consultaPost === true),
    SetMetadata(EMPRESA_PARAM, empresaParam),
    UseGuards(SessionGuard, ProfileGuard, EmpresaGuard, ConsolidatedReadGuard),
  );
}
