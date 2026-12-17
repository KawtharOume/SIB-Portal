/**
 * Phone numbers by country, for the portal's lead form.
 *
 * Each country has its dialling code and the length of its numbers without
 * that code (the "national significant number"). A number is accepted as
 * either the national number (e.g. Mauritius 57574356) or the international
 * one (+23057574356), with spaces, dashes, dots or brackets allowed, and is
 * saved in the international form NetSuite already uses (+23057574356).
 * Countries that dial a trunk prefix at home (France 06..., UK 07...) accept
 * it too. Countries without exact lengths here take E.164's limits.
 *
 * The same table goes to the page in the portal's start-up data
 * (SIB_BOOTSTRAP.phoneCountries), so the page and the server agree.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define([], () => {

  // [ISO code, name, dialling code, shortest, longest national number, trunk prefix]
  const TABLE = [
    ['AF', 'Afghanistan', '93', 9, 9, '0'], ['AL', 'Albania', '355', 8, 9, '0'], ['DZ', 'Algeria', '213', 8, 9, '0'],
    ['AS', 'American Samoa', '1', 10, 10, '1'], ['AD', 'Andorra', '376', 6, 9, ''], ['AO', 'Angola', '244', 9, 9, ''],
    ['AI', 'Anguilla', '1', 10, 10, '1'], ['AG', 'Antigua and Barbuda', '1', 10, 10, '1'], ['AR', 'Argentina', '54', 10, 11, '0'],
    ['AM', 'Armenia', '374', 8, 8, '0'], ['AW', 'Aruba', '297', 7, 7, ''], ['AU', 'Australia', '61', 9, 9, '0'],
    ['AT', 'Austria', '43', 4, 13, '0'], ['AZ', 'Azerbaijan', '994', 9, 9, '0'], ['BS', 'Bahamas', '1', 10, 10, '1'],
    ['BH', 'Bahrain', '973', 8, 8, ''], ['BD', 'Bangladesh', '880', 10, 10, '0'], ['BB', 'Barbados', '1', 10, 10, '1'],
    ['BY', 'Belarus', '375', 9, 9, '8'], ['BE', 'Belgium', '32', 8, 9, '0'], ['BZ', 'Belize', '501', 7, 7, ''],
    ['BJ', 'Benin', '229', 8, 10, ''], ['BM', 'Bermuda', '1', 10, 10, '1'], ['BT', 'Bhutan', '975', 7, 8, ''],
    ['BO', 'Bolivia', '591', 8, 8, ''], ['BA', 'Bosnia and Herzegovina', '387', 8, 9, '0'], ['BW', 'Botswana', '267', 7, 8, ''],
    ['BR', 'Brazil', '55', 10, 11, '0'], ['BN', 'Brunei', '673', 7, 7, ''], ['BG', 'Bulgaria', '359', 8, 9, '0'],
    ['BF', 'Burkina Faso', '226', 8, 8, ''], ['BI', 'Burundi', '257', 8, 8, ''], ['KH', 'Cambodia', '855', 8, 9, '0'],
    ['CM', 'Cameroon', '237', 9, 9, ''], ['CA', 'Canada', '1', 10, 10, '1'], ['CV', 'Cape Verde', '238', 7, 7, ''],
    ['KY', 'Cayman Islands', '1', 10, 10, '1'], ['CF', 'Central African Republic', '236', 8, 8, ''], ['TD', 'Chad', '235', 8, 8, ''],
    ['CL', 'Chile', '56', 9, 9, ''], ['CN', 'China', '86', 10, 11, '0'], ['CO', 'Colombia', '57', 10, 10, ''],
    ['KM', 'Comoros', '269', 7, 7, ''], ['CG', 'Congo', '242', 9, 9, ''], ['CD', 'Congo (DRC)', '243', 9, 9, '0'],
    ['CR', 'Costa Rica', '506', 8, 8, ''], ['CI', "Côte d'Ivoire", '225', 10, 10, ''], ['HR', 'Croatia', '385', 8, 9, '0'],
    ['CU', 'Cuba', '53', 8, 8, '0'], ['CW', 'Curaçao', '599', 7, 8, ''], ['CY', 'Cyprus', '357', 8, 8, ''],
    ['CZ', 'Czech Republic', '420', 9, 9, ''], ['DK', 'Denmark', '45', 8, 8, ''], ['DJ', 'Djibouti', '253', 8, 8, ''],
    ['DM', 'Dominica', '1', 10, 10, '1'], ['DO', 'Dominican Republic', '1', 10, 10, '1'], ['EC', 'Ecuador', '593', 8, 9, '0'],
    ['EG', 'Egypt', '20', 9, 10, '0'], ['SV', 'El Salvador', '503', 8, 8, ''], ['GQ', 'Equatorial Guinea', '240', 9, 9, ''],
    ['ER', 'Eritrea', '291', 7, 7, '0'], ['EE', 'Estonia', '372', 7, 8, ''], ['SZ', 'Eswatini', '268', 8, 8, ''],
    ['ET', 'Ethiopia', '251', 9, 9, '0'], ['FJ', 'Fiji', '679', 7, 7, ''], ['FI', 'Finland', '358', 6, 10, '0'],
    ['FR', 'France', '33', 9, 9, '0'], ['GF', 'French Guiana', '594', 9, 9, '0'], ['PF', 'French Polynesia', '689', 8, 8, ''],
    ['GA', 'Gabon', '241', 7, 8, ''], ['GM', 'Gambia', '220', 7, 7, ''], ['GE', 'Georgia', '995', 9, 9, '0'],
    ['DE', 'Germany', '49', 6, 11, '0'], ['GH', 'Ghana', '233', 9, 9, '0'], ['GI', 'Gibraltar', '350', 8, 8, ''],
    ['GR', 'Greece', '30', 10, 10, ''], ['GD', 'Grenada', '1', 10, 10, '1'], ['GP', 'Guadeloupe', '590', 9, 9, '0'],
    ['GU', 'Guam', '1', 10, 10, '1'], ['GT', 'Guatemala', '502', 8, 8, ''], ['GN', 'Guinea', '224', 9, 9, ''],
    ['GW', 'Guinea-Bissau', '245', 7, 9, ''], ['GY', 'Guyana', '592', 7, 7, ''], ['HT', 'Haiti', '509', 8, 8, ''],
    ['HN', 'Honduras', '504', 8, 8, ''], ['HK', 'Hong Kong', '852', 8, 8, ''], ['HU', 'Hungary', '36', 8, 9, '06'],
    ['IS', 'Iceland', '354', 7, 7, ''], ['IN', 'India', '91', 10, 10, '0'], ['ID', 'Indonesia', '62', 9, 12, '0'],
    ['IR', 'Iran', '98', 10, 10, '0'], ['IQ', 'Iraq', '964', 8, 10, '0'], ['IE', 'Ireland', '353', 7, 9, '0'],
    ['IL', 'Israel', '972', 8, 9, '0'], ['IT', 'Italy', '39', 6, 11, ''], ['JM', 'Jamaica', '1', 10, 10, '1'],
    ['JP', 'Japan', '81', 9, 10, '0'], ['JO', 'Jordan', '962', 8, 9, '0'], ['KZ', 'Kazakhstan', '7', 10, 10, '8'],
    ['KE', 'Kenya', '254', 9, 9, '0'], ['XK', 'Kosovo', '383', 8, 8, '0'], ['KW', 'Kuwait', '965', 8, 8, ''],
    ['KG', 'Kyrgyzstan', '996', 9, 9, '0'], ['LA', 'Laos', '856', 8, 10, '0'], ['LV', 'Latvia', '371', 8, 8, ''],
    ['LB', 'Lebanon', '961', 7, 8, '0'], ['LS', 'Lesotho', '266', 8, 8, ''], ['LR', 'Liberia', '231', 7, 9, '0'],
    ['LY', 'Libya', '218', 9, 9, '0'], ['LI', 'Liechtenstein', '423', 7, 7, ''], ['LT', 'Lithuania', '370', 8, 8, '8'],
    ['LU', 'Luxembourg', '352', 6, 11, ''], ['MO', 'Macao', '853', 8, 8, ''], ['MG', 'Madagascar', '261', 9, 9, '0'],
    ['MW', 'Malawi', '265', 7, 9, '0'], ['MY', 'Malaysia', '60', 9, 10, '0'], ['MV', 'Maldives', '960', 7, 7, ''],
    ['ML', 'Mali', '223', 8, 8, ''], ['MT', 'Malta', '356', 8, 8, ''], ['MQ', 'Martinique', '596', 9, 9, '0'],
    ['MR', 'Mauritania', '222', 8, 8, ''], ['MU', 'Mauritius', '230', 7, 8, ''], ['YT', 'Mayotte', '262', 9, 9, '0'],
    ['MX', 'Mexico', '52', 10, 10, ''], ['MD', 'Moldova', '373', 8, 8, '0'], ['MC', 'Monaco', '377', 8, 9, ''],
    ['MN', 'Mongolia', '976', 8, 8, ''], ['ME', 'Montenegro', '382', 8, 8, '0'], ['MA', 'Morocco', '212', 9, 9, '0'],
    ['MZ', 'Mozambique', '258', 8, 9, ''], ['MM', 'Myanmar', '95', 7, 10, '0'], ['NA', 'Namibia', '264', 8, 9, '0'],
    ['NP', 'Nepal', '977', 8, 10, '0'], ['NL', 'Netherlands', '31', 9, 9, '0'], ['NC', 'New Caledonia', '687', 6, 6, ''],
    ['NZ', 'New Zealand', '64', 8, 10, '0'], ['NI', 'Nicaragua', '505', 8, 8, ''], ['NE', 'Niger', '227', 8, 8, ''],
    ['NG', 'Nigeria', '234', 8, 10, '0'], ['MK', 'North Macedonia', '389', 8, 8, '0'], ['NO', 'Norway', '47', 8, 8, ''],
    ['OM', 'Oman', '968', 8, 8, ''], ['PK', 'Pakistan', '92', 9, 10, '0'], ['PS', 'Palestine', '970', 8, 9, '0'],
    ['PA', 'Panama', '507', 7, 8, ''], ['PG', 'Papua New Guinea', '675', 7, 8, ''], ['PY', 'Paraguay', '595', 9, 9, '0'],
    ['PE', 'Peru', '51', 8, 9, '0'], ['PH', 'Philippines', '63', 9, 10, '0'], ['PL', 'Poland', '48', 9, 9, ''],
    ['PT', 'Portugal', '351', 9, 9, ''], ['PR', 'Puerto Rico', '1', 10, 10, '1'], ['QA', 'Qatar', '974', 8, 8, ''],
    ['RE', 'Réunion', '262', 9, 9, '0'], ['RO', 'Romania', '40', 9, 9, '0'], ['RU', 'Russia', '7', 10, 10, '8'],
    ['RW', 'Rwanda', '250', 9, 9, '0'], ['KN', 'Saint Kitts and Nevis', '1', 10, 10, '1'], ['LC', 'Saint Lucia', '1', 10, 10, '1'],
    ['VC', 'Saint Vincent and the Grenadines', '1', 10, 10, '1'], ['WS', 'Samoa', '685', 5, 7, ''], ['SM', 'San Marino', '378', 6, 10, ''],
    ['ST', 'São Tomé and Príncipe', '239', 7, 7, ''], ['SA', 'Saudi Arabia', '966', 9, 9, '0'], ['SN', 'Senegal', '221', 9, 9, ''],
    ['RS', 'Serbia', '381', 8, 9, '0'], ['SC', 'Seychelles', '248', 7, 7, ''], ['SL', 'Sierra Leone', '232', 8, 8, '0'],
    ['SG', 'Singapore', '65', 8, 8, ''], ['SK', 'Slovakia', '421', 9, 9, '0'], ['SI', 'Slovenia', '386', 8, 8, '0'],
    ['SB', 'Solomon Islands', '677', 5, 7, ''], ['SO', 'Somalia', '252', 7, 9, '0'], ['ZA', 'South Africa', '27', 9, 9, '0'],
    ['KR', 'South Korea', '82', 9, 10, '0'], ['SS', 'South Sudan', '211', 9, 9, '0'], ['ES', 'Spain', '34', 9, 9, ''],
    ['LK', 'Sri Lanka', '94', 9, 9, '0'], ['SD', 'Sudan', '249', 9, 9, '0'], ['SR', 'Suriname', '597', 6, 7, ''],
    ['SE', 'Sweden', '46', 7, 9, '0'], ['CH', 'Switzerland', '41', 9, 9, '0'], ['SY', 'Syria', '963', 8, 9, '0'],
    ['TW', 'Taiwan', '886', 8, 9, '0'], ['TJ', 'Tajikistan', '992', 9, 9, ''], ['TZ', 'Tanzania', '255', 9, 9, '0'],
    ['TH', 'Thailand', '66', 8, 9, '0'], ['TL', 'Timor-Leste', '670', 7, 8, ''], ['TG', 'Togo', '228', 8, 8, ''],
    ['TO', 'Tonga', '676', 5, 7, ''], ['TT', 'Trinidad and Tobago', '1', 10, 10, '1'], ['TN', 'Tunisia', '216', 8, 8, ''],
    ['TR', 'Turkey', '90', 10, 10, '0'], ['TM', 'Turkmenistan', '993', 8, 8, '8'], ['UG', 'Uganda', '256', 9, 9, '0'],
    ['UA', 'Ukraine', '380', 9, 9, '0'], ['AE', 'United Arab Emirates', '971', 8, 9, '0'], ['GB', 'United Kingdom', '44', 9, 10, '0'],
    ['US', 'United States', '1', 10, 10, '1'], ['UY', 'Uruguay', '598', 8, 8, '0'], ['UZ', 'Uzbekistan', '998', 9, 9, ''],
    ['VU', 'Vanuatu', '678', 5, 7, ''], ['VE', 'Venezuela', '58', 10, 10, '0'], ['VN', 'Vietnam', '84', 9, 10, '0'],
    ['YE', 'Yemen', '967', 7, 9, '0'], ['ZM', 'Zambia', '260', 9, 9, '0'], ['ZW', 'Zimbabwe', '263', 9, 9, '0']
  ];

  const LIST = TABLE.map(([iso, name, dial, min, max, trunk]) => ({ iso, name, dial, min, max, trunk }));
  const BY_ISO = {};
  LIST.forEach(c => { BY_ISO[c.iso] = c; });
  const HOME = 'MU';

  /** Every country, for the page: [{iso, name, dial, min, max, trunk}]. */
  function countries() { return LIST; }

  /** "Mauritius" or "MU" -> "MU"; anything else (e.g. "Other") -> "". */
  function isoFor(nameOrIso) {
    const s = String(nameOrIso || '').trim();
    if (!s) return '';
    if (BY_ISO[s.toUpperCase()]) return s.toUpperCase();
    const hit = LIST.filter(c => c.name.toLowerCase() === s.toLowerCase())[0];
    return hit ? hit.iso : '';
  }

  /** "MU" -> "Mauritius" ("" for a code not in the table). */
  function nameFor(iso) { const c = BY_ISO[String(iso || '').toUpperCase()]; return c ? c.name : ''; }

  /**
   * Checks a phone number against a country.
   * @param {string} raw what was typed
   * @param {string} iso the country's code (Mauritius when unknown)
   * @returns {{ok: boolean, value?: string, error?: string}} value is +<code><number>, '' when empty
   */
  function check(raw, iso) {
    const c = BY_ISO[String(iso || '').toUpperCase()] || BY_ISO[HOME];
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!s) return { ok: true, value: '' };
    const sample = c.iso === 'MU' ? '57574356 or +23057574356' : '+' + c.dial + ' followed by the number';
    const bad = { ok: false, error: 'enter a ' + c.name + ' number, e.g. ' + sample };
    if (!/^\+?[\d\s().\-/]+$/.test(s)) return bad;
    let digits = s.replace(/\D/g, '');
    const fits = n => n.length >= c.min && n.length <= c.max;
    const dropTrunk = n => (c.trunk && n.indexOf(c.trunk) === 0 && fits(n.slice(c.trunk.length)) ? n.slice(c.trunk.length) : n);
    let national = '';
    if (s.charAt(0) === '+' || digits.indexOf('00') === 0) {
      if (s.charAt(0) !== '+') digits = digits.slice(2);
      if (digits.indexOf(c.dial) !== 0) return bad;
      national = dropTrunk(digits.slice(c.dial.length));
    } else if (c.trunk && digits.indexOf(c.trunk) === 0 && fits(digits.slice(c.trunk.length))) {
      national = digits.slice(c.trunk.length);
    } else if (fits(digits)) {
      national = digits;
    } else if (digits.indexOf(c.dial) === 0) {
      national = dropTrunk(digits.slice(c.dial.length));
    } else {
      return bad;
    }
    if (!fits(national)) return bad;
    return { ok: true, value: '+' + c.dial + national };
  }

  return { countries, isoFor, nameFor, check, HOME };
});
