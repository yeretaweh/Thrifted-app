/** Ghanaian mobile numbers: 0XX XXX XXXX or +233 XX XXX XXXX (MTN, Telecel, AT). */
export const GH_PHONE = /^(?:\+233|0)[235]\d{8}$/;
/** Ghana Post GPS digital address, e.g. GA-000-0000. */
export const GH_GPS = /^[A-Z]{2}-\d{3,4}-\d{4}$/;
/** At least 8 characters with a letter and a number (matches the storefront rule). */
export const PASSWORD = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
export const PASSWORD_MESSAGE = 'Password must be 8–128 characters and include a letter and a number.';

export const normalisePhone = (v: unknown) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : v);

export const GHANA_REGIONS = [
  'Greater Accra', 'Ashanti', 'Central', 'Eastern', 'Western', 'Western North', 'Volta', 'Oti',
  'Northern', 'Savannah', 'North East', 'Upper East', 'Upper West', 'Bono', 'Bono East', 'Ahafo',
] as const;
