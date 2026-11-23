// Shared by the RFQ page and Material Request (so a request maps 1:1 onto an RFQ line).
export const RFQ_UNITS = ['No', 'Nos', 'Set', 'Meter', 'Roll', 'Kg', 'Ltr', 'Box', 'Pair', 'Lot', 'Pkt'];
export const RFQ_CATEGORIES = ['Electrical', 'Instrumentation', 'Automation / PLC', 'Motor & Drives', 'Cable & Accessories', 'Lighting', 'Switchgear', 'Sensors', 'Pneumatic', 'Consumables', 'Tools', 'Safety', 'IT / Network', 'Mechanical'];
export const RFQ_DEFAULT_FROM     = 'Glass Technology FZ-LLC';
export const RFQ_DEFAULT_EMAIL    = 'rabin.sivaraj@glasstechnology.ae';
export const RFQ_DEFAULT_PHONE    = '(+37154582 9302)';
export const RFQ_DEFAULT_DEADLINE = 'All quotations must be submitted by one week from receipt of mail.';
// Older material requests used these short units
export const toRfqUnit = (u: string) => ({ Mtr: 'Meter', mtr: 'Meter', Pcs: 'Nos' } as Record<string, string>)[u] || u || 'Nos';
