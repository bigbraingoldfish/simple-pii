// Fixed example values for the About screen's "What it finds" tables.
// The seven catalog types whose default treatment is mask. Pure data: no
// imports, no DOM, no storage, so Playwright specs can import it in Node.
export const ABOUT_EXAMPLES = {
  GIFT_CARD: '1234 5678 9012 3456',
  CARD_NUMBER: '4111 1111 1111 1111',
  IBAN: 'GB82WEST12345698765432',
  BANK_ACCOUNT: '000123456789',
  BANK_CODE: '021000021',
  POSTCODE: '62704-1234',
  DOB: '1985-03-12',
};
