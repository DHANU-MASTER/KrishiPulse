export const INDIAN_STATES_DISTRICTS = {
  Karnataka: [
    'Mandya',
    'Mysuru',
    'Bengaluru Rural',
    'Belagavi',
    'Dharwad',
    'Raichur',
    'Shivamogga',
    'Tumakuru',
    'Hassan',
    'Davanagere',
    'Kalaburagi',
    'Kolar',
    'Bagalkote',
    'Ballari',
    'Bengaluru Urban',
    'Bidar',
    'Chamarajanagar',
    'Chikkaballapura',
    'Chikkamagaluru',
    'Chitradurga',
    'Dakshina Kannada',
    'Gadag',
    'Haveri',
    'Kodagu',
    'Koppal',
    'Ramanagara',
    'Udupi',
    'Uttara Kannada',
    'Vijayanagara',
    'Vijayapura',
    'Yadgir',
  ],
  'Tamil Nadu': [
    'Thanjavur',
    'Coimbatore',
    'Madurai',
    'Erode',
    'Salem',
    'Tiruchirappalli',
    'Villupuram',
    'Tirunelveli',
    'Vellore',
    'Dindigul',
    'Cuddalore',
    'Kanchipuram',
    'Krishnagiri',
    'Namakkal',
    'Pudukkottai',
    'Tiruppur',
    'Tiruvannamalai',
    'Virudhunagar',
  ],
  'Uttar Pradesh': [
    'Lucknow',
    'Meerut',
    'Varanasi',
    'Agra',
    'Aligarh',
    'Prayagraj',
    'Bareilly',
    'Gorakhpur',
    'Jhansi',
    'Kanpur Nagar',
    'Moradabad',
    'Muzaffarnagar',
    'Saharanpur',
    'Sitapur',
  ],
  'Madhya Pradesh': [
    'Indore',
    'Sehore',
    'Bhopal',
    'Jabalpur',
    'Ujjain',
    'Gwalior',
    'Sagar',
    'Dewas',
    'Narmadapuram',
    'Rewa',
    'Satna',
    'Vidisha',
  ],
  Bihar: [
    'Patna',
    'Gaya',
    'Bhagalpur',
    'Muzaffarpur',
    'Darbhanga',
    'Purnia',
    'Begusarai',
    'Nalanda',
    'Rohtas',
    'Samastipur',
  ],
  Rajasthan: [
    'Jaipur',
    'Kota',
    'Alwar',
    'Bikaner',
    'Jodhpur',
    'Sri Ganganagar',
    'Udaipur',
    'Sikar',
    'Nagaur',
    'Bharatpur',
  ],
  Haryana: [
    'Karnal',
    'Hisar',
    'Kurukshetra',
    'Sirsa',
    'Ambala',
    'Rohtak',
    'Sonipat',
    'Panipat',
    'Bhiwani',
    'Jind',
  ],
  Punjab: [
    'Ludhiana',
    'Amritsar',
    'Jalandhar',
    'Patiala',
    'Bathinda',
    'Sangrur',
    'Moga',
    'Hoshiarpur',
    'Ferozepur',
    'Gurdaspur',
  ],
  Maharashtra: [
    'Nashik',
    'Pune',
    'Nagpur',
    'Ahmednagar',
    'Kolhapur',
    'Satara',
    'Sangli',
    'Solapur',
    'Jalgaon',
    'Amravati',
    'Chhatrapati Sambhajinagar',
    'Latur',
  ],
};

export const ALL_STATES = Object.keys(INDIAN_STATES_DISTRICTS);

const HINDI_PRIORITY_STATES = [
  'Uttar Pradesh',
  'Madhya Pradesh',
  'Bihar',
  'Rajasthan',
  'Haryana',
  'Punjab',
  'Maharashtra',
  'Karnataka',
  'Tamil Nadu',
];

export function getStatesForLanguage(languageCode) {
  if (languageCode === 'kn') {
    return ['Karnataka', ...ALL_STATES.filter((s) => s !== 'Karnataka')];
  }
  if (languageCode === 'ta') {
    return ['Tamil Nadu', ...ALL_STATES.filter((s) => s !== 'Tamil Nadu')];
  }
  if (languageCode === 'hi') {
    return HINDI_PRIORITY_STATES;
  }
  return ALL_STATES;
}

export function getDefaultStateForLanguage(languageCode) {
  if (languageCode === 'kn') return 'Karnataka';
  if (languageCode === 'ta') return 'Tamil Nadu';
  if (languageCode === 'hi') return 'Uttar Pradesh';
  return '';
}

export function getDistrictsForState(stateName) {
  if (!stateName) return [];
  return INDIAN_STATES_DISTRICTS[stateName] || [];
}

export function matchStateAndDistrict(rawState, rawDistrict) {
  let matchedState = '';
  if (rawState) {
    const cleanS = rawState.trim().toLowerCase();
    matchedState =
      ALL_STATES.find((s) => s.toLowerCase() === cleanS) ||
      ALL_STATES.find((s) => s.toLowerCase().includes(cleanS) || cleanS.includes(s.toLowerCase())) ||
      '';
  }

  let matchedDistrict = '';
  if (rawDistrict) {
    const cleanD = rawDistrict.trim().toLowerCase();
    const searchStates = matchedState ? [matchedState] : ALL_STATES;
    for (const st of searchStates) {
      const districts = INDIAN_STATES_DISTRICTS[st] || [];
      const found =
        districts.find((d) => d.toLowerCase() === cleanD) ||
        districts.find((d) => d.toLowerCase().includes(cleanD) || cleanD.includes(d.toLowerCase()));
      if (found) {
        matchedDistrict = found;
        if (!matchedState) matchedState = st;
        break;
      }
    }
  }

  return { state: matchedState, district: matchedDistrict };
}

export const SOIL_TYPE_OPTIONS = [
  'Red Loamy',
  'Black Cotton',
  'Alluvial',
  'Laterite',
  'Sandy Loam',
];

export const IRRIGATION_TYPE_OPTIONS = [
  'Rainfed',
  'Drip Irrigation',
  'Sprinkler',
  'Borewell / Tubewell',
  'Canal / River',
  'Open Well',
  'Mixed',
];

export const LAND_UNITS = ['acres', 'guntas', 'hectares'];

export function convertLandToAcres(landSize, landUnit = 'acres') {
  const numeric = Number(landSize);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  if (landUnit === 'guntas') return Number((numeric / 40).toFixed(4));
  if (landUnit === 'hectares') return Number((numeric * 2.471).toFixed(4));
  return Number(numeric.toFixed(4));
}

export function sanitizeDecimalInput(rawValue) {
  const cleaned = String(rawValue ?? '').replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}
