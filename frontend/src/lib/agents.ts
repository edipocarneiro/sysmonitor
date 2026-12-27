export type AgentPlatform = "linux" | "windows";

export function inferAgentPlatform(operatingSystem?: string): AgentPlatform | null {
  const normalized = operatingSystem?.trim().toLocaleLowerCase("pt-BR") ?? "";
  if (!normalized) return null;
  if (/windows|microsoft/.test(normalized)) return "windows";
  if (/linux|ubuntu|debian|fedora|centos|red hat|rhel|rocky|almalinux|suse|arch/.test(normalized)) return "linux";
  return null;
}
