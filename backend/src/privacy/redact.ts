const PHONE = /(?<![\d০-৯A-Za-z-])(?:\+?(?:88|৮৮)[\s-]?)?[0০][1১][\d০-৯Xx]{3}[\s-]?[\d০-৯]{3}[\s-]?[\d০-৯]{3}(?![\d০-৯])/g;

/** Hides phone numbers, in Bangla or English digits, before anything is stored, logged or sent to an AI. */
export function redactPhones<T>(value: T): T {
  if (typeof value === 'string') return value.replace(PHONE, '[phone hidden]') as T;
  if (Array.isArray(value)) return value.map(redactPhones) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactPhones(item)])) as T;
  }
  return value;
}
