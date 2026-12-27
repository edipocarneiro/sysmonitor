export function formatCount(value: number, singular: string, plural: string) {
  const label = value === 1 ? singular : plural;
  return `${value.toLocaleString("pt-BR")} ${label}`;
}
