export function canDeleteAnnouncement(account) {
  if (!account || account.is_active === false || !['member', 'super_admin'].includes(account.role)) return false;
  return account.role === 'super_admin' || ['Admin', 'President', 'Secretary'].includes(account.designation);
}
