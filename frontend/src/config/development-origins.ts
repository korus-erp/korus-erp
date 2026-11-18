export function developmentHostnames(origins: string | undefined): string[] {
  const hosts = (origins ?? "").split(",").flatMap(value => {
    try {
      const url = new URL(value.trim());
      if (!["http:", "https:"].includes(url.protocol) || url.hostname.includes("*") || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return [];
      return [url.hostname];
    } catch {
      return [];
    }
  });
  return [...new Set(hosts)];
}
