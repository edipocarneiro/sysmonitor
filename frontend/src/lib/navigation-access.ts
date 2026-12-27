export type NavigationOrganization = {
  slug: string;
  role: "ADMIN" | "OPERATOR" | "VIEWER";
};

export function hasConsolidatedView(organizations: NavigationOrganization[]) {
  return organizations.length > 1;
}

export function hasAdministrationAccess(platformAdmin: boolean, organizations: NavigationOrganization[]) {
  return platformAdmin || organizations.some(organization => organization.role === "ADMIN");
}

export function preferredHome(organizations: NavigationOrganization[], platformAdmin: boolean) {
  if (organizations.length > 1) return "/dashboard";
  if (organizations.length === 1) return `/org/${organizations[0].slug}`;
  return platformAdmin ? "/platform" : "/dashboard";
}
