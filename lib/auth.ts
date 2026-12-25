export type CurrentUser = {
  id: number;
  tenantId: number;
};

export async function getCurrentUser(): Promise<CurrentUser> {
  return {
    id: 1,
    tenantId: 1,
  };
}
