export function assertDevelopmentPreview(
  nodeEnvironment: string | undefined,
  unavailable: () => never,
): void {
  if (nodeEnvironment !== "development") unavailable();
}
