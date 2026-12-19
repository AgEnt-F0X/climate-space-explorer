/**
 * Deterministic column-header translator.
 *
 * It is the instant label source in the browser (zero lag before Gemini answers) and the offline
 * fallback on the server when no key is configured or the model's answer fails validation.
 * Dependency-free: imported by both the React app and the serverless `/api/explain` bundle.
 */

export interface JargonLabel {
  /** Plain English, a few words at most. */
  label: string;
  /** Measurement unit, set only when the header itself makes it certain. */
  unit?: string;
}

/** Whole-header matches win. Keys are lower-case. */
const EXACT: Record<string, JargonLabel> = {
  // Climate / reanalysis variable names
  t2m: { label: 'Temperature at 2 m', unit: '°C' },
  t2m_max: { label: 'Max temperature at 2 m', unit: '°C' },
  t2m_min: { label: 'Min temperature at 2 m', unit: '°C' },
  t2m_mean: { label: 'Mean temperature at 2 m', unit: '°C' },
  tas: { label: 'Near-surface air temperature', unit: '°C' },
  tasmax: { label: 'Max near-surface air temperature', unit: '°C' },
  tasmin: { label: 'Min near-surface air temperature', unit: '°C' },
  tmax: { label: 'Max temperature', unit: '°C' },
  tmin: { label: 'Min temperature', unit: '°C' },
  tavg: { label: 'Average temperature', unit: '°C' },
  tmean: { label: 'Mean temperature', unit: '°C' },
  temp: { label: 'Temperature', unit: '°C' },
  anom: { label: 'Anomaly' },
  anomaly: { label: 'Anomaly' },
  co2: { label: 'CO₂', unit: 'ppm' },
  co2_ppm: { label: 'CO₂', unit: 'ppm' },
  ch4: { label: 'Methane', unit: 'ppb' },
  n2o: { label: 'Nitrous oxide', unit: 'ppb' },
  prcp: { label: 'Precipitation' },
  pr: { label: 'Precipitation' },
  precip: { label: 'Precipitation' },
  tp: { label: 'Total precipitation' },
  snow: { label: 'Snowfall' },
  snwd: { label: 'Snow depth' },
  rh: { label: 'Relative humidity', unit: '%' },
  hurs: { label: 'Relative humidity', unit: '%' },
  sp: { label: 'Surface pressure', unit: 'hPa' },
  slp: { label: 'Sea-level pressure', unit: 'hPa' },
  mslp: { label: 'Sea-level pressure', unit: 'hPa' },
  ps: { label: 'Surface pressure', unit: 'hPa' },
  ws10m: { label: 'Wind speed at 10 m' },
  ws: { label: 'Wind speed' },
  wspd: { label: 'Wind speed' },
  wd: { label: 'Wind direction', unit: '°' },
  wdir: { label: 'Wind direction', unit: '°' },
  sst: { label: 'Sea surface temperature', unit: '°C' },
  gmsl: { label: 'Global mean sea level', unit: 'mm' },
  sie: { label: 'Sea-ice extent' },
  oni: { label: 'Oceanic Niño Index' },
  nino34: { label: 'Niño 3.4 index' },
  tsi: { label: 'Total solar irradiance', unit: 'W/m²' },
  sunspots: { label: 'Sunspot number' },
  sn: { label: 'Sunspot number' },
  era5: { label: 'ERA5 reanalysis' },
  obs_year: { label: 'Observation year' },
  obs_year_raw: { label: 'Observation year' },

  // NASA Exoplanet Archive composite column names
  pl_orbper: { label: 'Planet orbital period', unit: 'days' },
  pl_orbsmax: { label: 'Planet semi-major axis', unit: 'AU' },
  pl_orbecc: { label: 'Planet orbital eccentricity' },
  pl_orbincl: { label: 'Planet orbital inclination', unit: '°' },
  pl_rade: { label: 'Planet radius', unit: 'Earth radii' },
  pl_radj: { label: 'Planet radius', unit: 'Jupiter radii' },
  pl_bmasse: { label: 'Planet mass', unit: 'Earth masses' },
  pl_bmassj: { label: 'Planet mass', unit: 'Jupiter masses' },
  pl_bmassprov: { label: 'Planet mass provenance' },
  pl_dens: { label: 'Planet density', unit: 'g/cm³' },
  pl_eqt: { label: 'Planet equilibrium temperature', unit: 'K' },
  pl_insol: { label: 'Planet insolation flux', unit: 'Earth flux' },
  pl_trandur: { label: 'Transit duration', unit: 'hours' },
  pl_trandep: { label: 'Transit depth', unit: '%' },
  pl_tranmid: { label: 'Transit midpoint', unit: 'days' },
  pl_imppar: { label: 'Transit impact parameter' },
  pl_name: { label: 'Planet name' },
  pl_discmethod: { label: 'Discovery method' },
  pl_pubdate: { label: 'Publication date' },
  st_teff: { label: 'Star temperature', unit: 'K' },
  st_rad: { label: 'Star radius', unit: 'Solar radii' },
  st_mass: { label: 'Star mass', unit: 'Solar masses' },
  st_met: { label: 'Star metallicity', unit: 'dex' },
  st_logg: { label: 'Star surface gravity' },
  st_spectype: { label: 'Star spectral type' },
  st_age: { label: 'Star age', unit: 'Gyr' },
  sy_dist: { label: 'Distance from Earth', unit: 'pc' },
  sy_vmag: { label: 'Star visual magnitude', unit: 'mag' },
  sy_plx: { label: 'Parallax', unit: 'mas' },
  hostname: { label: 'Host star name' },
  disc_year: { label: 'Discovery year' },
  discyear: { label: 'Discovery year' },
  disc_facility: { label: 'Discovery facility' },
};

/** Token glossary for composing headers that have no exact entry (`sea_ice_extent` → "Sea Ice Extent"). */
const TOKENS: Record<string, string> = {
  pl: 'Planet',
  planet: 'Planet',
  st: 'Star',
  star: 'Star',
  sy: 'System',
  system: 'System',
  earth: 'Earth',
  obs: 'Observation',
  observed: 'Observed',
  year: 'Year',
  yr: 'Year',
  annual: 'Annual',
  monthly: 'Monthly',
  date: 'Date',
  time: 'Time',
  day: 'Day',
  month: 'Month',
  hour: 'Hour',
  hr: 'Hour',
  temp: 'Temperature',
  temperature: 'Temperature',
  tas: 'Temperature',
  tmean: 'Mean temperature',
  tavg: 'Average temperature',
  tmin: 'Min temperature',
  tmax: 'Max temperature',
  t2m: 'Temperature at 2 m',
  max: 'Max',
  maximum: 'Maximum',
  min: 'Min',
  minimum: 'Minimum',
  mean: 'Mean',
  avg: 'Average',
  average: 'Average',
  anom: 'Anomaly',
  anomaly: 'Anomaly',
  co2: 'CO₂',
  ch4: 'CH₄',
  n2o: 'N₂O',
  no2: 'NO₂',
  o3: 'O₃',
  pm25: 'PM2.5',
  pm10: 'PM10',
  so2: 'SO₂',
  sst: 'Sea surface temperature',
  sea: 'Sea',
  ice: 'Ice',
  extent: 'Extent',
  level: 'Level',
  global: 'Global',
  land: 'Land',
  ocean: 'Ocean',
  nh: 'Northern Hemisphere',
  sh: 'Southern Hemisphere',
  precip: 'Precipitation',
  prcp: 'Precipitation',
  pr: 'Precipitation',
  rain: 'Rain',
  rainfall: 'Rainfall',
  snow: 'Snow',
  snowfall: 'Snowfall',
  rh: 'Relative humidity',
  humidity: 'Humidity',
  wind: 'Wind',
  wspd: 'Wind speed',
  ws: 'Wind speed',
  speed: 'Speed',
  wdir: 'Wind direction',
  wd: 'Wind direction',
  direction: 'Direction',
  press: 'Pressure',
  pressure: 'Pressure',
  slp: 'Sea-level pressure',
  lat: 'Latitude',
  latitude: 'Latitude',
  lon: 'Longitude',
  lng: 'Longitude',
  long: 'Longitude',
  longitude: 'Longitude',
  alt: 'Altitude',
  elevation: 'Elevation',
  height: 'Height',
  depth: 'Depth',
  orbper: 'Orbital period',
  period: 'Period',
  orbecc: 'Orbital eccentricity',
  orbincl: 'Orbital inclination',
  orbsmax: 'Semi-major axis',
  rade: 'Radius (Earth radii)',
  radj: 'Radius (Jupiter radii)',
  rad: 'Radius',
  radius: 'Radius',
  bmasse: 'Mass (Earth masses)',
  bmassj: 'Mass (Jupiter masses)',
  mass: 'Mass',
  teff: 'Effective temperature',
  eqt: 'Equilibrium temperature',
  dens: 'Density',
  dist: 'Distance',
  distance: 'Distance',
  met: 'Metallicity',
  age: 'Age',
  disc: 'Discovery',
  discyear: 'Discovery year',
  method: 'Method',
  facility: 'Facility',
  flux: 'Flux',
  insol: 'Insolation flux',
  tranmid: 'Transit midpoint',
  trandur: 'Transit duration',
  trandep: 'Transit depth',
  vmag: 'Visual magnitude',
  sunspot: 'Sunspot',
  sunspots: 'Sunspot number',
  count: 'Count',
  total: 'Total',
  value: 'Value',
  val: 'Value',
  index: 'Index',
  name: 'Name',
  id: 'ID',
  code: 'Code',
  region: 'Region',
  country: 'Country',
  city: 'City',
  station: 'Station',
  source: 'Source',
  scenario: 'Scenario',
  model: 'Model',
  enso: 'ENSO',
  oni: 'Oceanic Niño Index',
  gmsl: 'Global mean sea level',
  era5: 'ERA5',
  nasa: 'NASA',
  noaa: 'NOAA',
  ipcc: 'IPCC',
  cmip: 'CMIP',
  ghg: 'Greenhouse gas',
  fossil: 'Fossil',
  fuel: 'Fuel',
  emissions: 'Emissions',
  energy: 'Energy',
  usage: 'Usage',
  population: 'Population',
  gdp: 'GDP',
};

/** Trailing tokens that pin down a unit; the token itself is dropped from the label (`temp_c` → "Temperature", °C). */
const UNIT_SUFFIX: Record<string, string> = {
  c: '°C',
  celsius: '°C',
  f: '°F',
  fahrenheit: '°F',
  k: 'K',
  kelvin: 'K',
  mm: 'mm',
  cm: 'cm',
  km: 'km',
  m: 'm',
  kg: 'kg',
  g: 'g',
  mg: 'mg',
  ms: 'ms',
  s: 's',
  sec: 's',
  h: 'h',
  hr: 'h',
  hrs: 'h',
  hours: 'h',
  days: 'days',
  day: 'days',
  pct: '%',
  percent: '%',
  pctg: '%',
  ppm: 'ppm',
  ppb: 'ppb',
  hpa: 'hPa',
  mb: 'hPa',
  pa: 'Pa',
  deg: '°',
  degrees: '°',
  kmh: 'km/h',
  mph: 'mph',
  au: 'AU',
  usd: 'USD',
};

/** Splits on `_`, `-`, spaces and dots, and at camelCase boundaries. Original casing is kept. */
export function splitHeaderTokens(header: string): string[] {
  return header
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9²³]+/)
    .filter((token) => token.length > 0);
}

const isAcronym = (token: string): boolean => /^[A-Z][A-Z0-9]{1,5}$/.test(token);

function tokenLabel(token: string): string {
  const known = TOKENS[token.toLowerCase()];
  if (known) return known;
  if (isAcronym(token)) return token;
  const lower = token.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Translates one cryptic header; unknown headers degrade to Title Case (`foo_bar` → "Foo Bar"). */
export function translateHeader(header: string): JargonLabel {
  const trimmed = header.trim();
  if (trimmed === '') return { label: 'Column' };

  const exact = EXACT[trimmed.toLowerCase()];
  if (exact) return exact;

  const tokens = splitHeaderTokens(trimmed);
  if (tokens.length === 0) return { label: trimmed };

  const last = tokens[tokens.length - 1].toLowerCase();
  const unit = tokens.length >= 2 ? UNIT_SUFFIX[last] : undefined;
  const words = (unit ? tokens.slice(0, -1) : tokens).map(tokenLabel);
  return unit ? { label: words.join(' '), unit } : { label: words.join(' ') };
}

/** Translates every header once, keyed by the original header. */
export function translateHeaders(headers: readonly string[]): Record<string, JargonLabel> {
  const labels: Record<string, JargonLabel> = {};
  for (const header of headers) {
    if (!(header in labels)) labels[header] = translateHeader(header);
  }
  return labels;
}
