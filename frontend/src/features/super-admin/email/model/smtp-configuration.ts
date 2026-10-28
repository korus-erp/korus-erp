export type SmtpConfiguration = {
  SMTP_HOST: string;
  SMTP_PORT: string;
  SMTP_SECURE: boolean;
  SMTP_USER: string;
  SMTP_FROM: string;
  senhaConfigurada: boolean;
  versao: number;
  origem: "AMBIENTE" | "BANCO";
};

export type SmtpUpdate = Omit<SmtpConfiguration, "senhaConfigurada" | "origem"> & { SMTP_PASSWORD?: string };

export function isSmtpConfiguration(value: unknown): value is SmtpConfiguration {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_FROM"].every((key) => typeof item[key] === "string") &&
    typeof item.SMTP_SECURE === "boolean" && typeof item.senhaConfigurada === "boolean" &&
    Number.isSafeInteger(item.versao) && Number(item.versao) >= 0 &&
    (item.origem === "AMBIENTE" || item.origem === "BANCO");
}

export function projectSmtpConfiguration(value: SmtpConfiguration): SmtpConfiguration {
  return { SMTP_HOST: value.SMTP_HOST, SMTP_PORT: value.SMTP_PORT, SMTP_SECURE: value.SMTP_SECURE,
    SMTP_USER: value.SMTP_USER, SMTP_FROM: value.SMTP_FROM, senhaConfigurada: value.senhaConfigurada,
    versao: value.versao, origem: value.origem };
}
