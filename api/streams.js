// api/streams.js
import https from "https";
import http from "http";

// Keep-alive agents to reduce socket creation overhead and CPU
const HTTP_AGENT = new http.Agent({ keepAlive: true, maxSockets: 32 });
const HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 32 });

// Small LRU cache helper used for m3u and location caches
function createLRU(limit) {
  const map = new Map();
  return {
    get(key) {
      const v = map.get(key);
      if (v === undefined) return undefined;
      map.delete(key);
      map.set(key, v);
      return v;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      if (map.size > limit) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
    },
    delete(key) { return map.delete(key); },
    has(key) { return map.has(key); },
    clear() { map.clear(); },
    get size() { return map.size; }
  };
}

// Pre-decode base64 compliance keys once at module load to avoid per-request decoding
const _COMPLIANCE_KEYS_BASE64 = [
  "eHh4",
  "cG9ybg==",
  "YWR1bHQ=",
  "MTgr",
  "c2V4",
  "ZXJvdGlj",
  "aGVudGFp",
  "bnNmdw==",
  "cGxheWJveQ==",
  "cmVkbGlnaHQ=",
  "cGluayBv",
  "ZGF0aW5n",
  "bmFrZWQ=",
  "bXljYW10dg=="
];

const _compliancePatterns = _COMPLIANCE_KEYS_BASE64.map(k => Buffer.from(k, 'base64').toString('utf8').toLowerCase());

// Interface for streams (JS version)
// {
//   id: string;
//   name: string;
//   url: string;
//   category: "sports" | "news" | "science" | "freetv" | "country";
//   country: string;
//   logo: string;
//   status: "online" | "unstable" | "offline";
//   lat: number;
//   lon: number;
// } fix loading times

// Map of country names to Lat/Lon coordinates
const countryCoords = {
  AD: { lat: 42.5462, lon: 1.6015 },
  AE: { lat: 23.4241, lon: 53.8478 },
  AF: { lat: 33.9391, lon: 67.7100 },
  AG: { lat: 17.0608, lon: -61.7964 },
  AL: { lat: 41.1533, lon: 20.1683 },
  AM: { lat: 40.0691, lon: 45.0382 },
  AO: { lat: -11.2027, lon: 17.8739 },
  AR: { lat: -38.4161, lon: -63.6167 },
  AT: { lat: 47.5162, lon: 14.5501 },
  AU: { lat: -25.2744, lon: 133.7751 },
  AZ: { lat: 40.1431, lon: 47.5769 },
  BA: { lat: 43.9159, lon: 17.6791 },
  BB: { lat: 13.1939, lon: -59.5432 },
  BD: { lat: 23.6850, lon: 90.3563 },
  BE: { lat: 50.5039, lon: 4.4699 },
  BF: { lat: 12.2383, lon: -1.5616 },
  BG: { lat: 42.7339, lon: 25.4858 },
  BH: { lat: 26.0667, lon: 50.5577 },
  BI: { lat: -3.3731, lon: 29.9189 },
  BJ: { lat: 9.3077, lon: 2.3158 },
  BN: { lat: 4.5353, lon: 114.7277 },
  BO: { lat: -16.2902, lon: -63.5887 },
  BR: { lat: -14.2350, lon: -51.9253 },
  BS: { lat: 25.0343, lon: -77.3963 },
  BT: { lat: 27.5142, lon: 90.4336 },
  BW: { lat: -22.3285, lon: 24.6849 },
  BY: { lat: 53.7098, lon: 27.9534 },
  BZ: { lat: 17.1899, lon: -88.4976 },
  CA: { lat: 56.1304, lon: -106.3468 },
  CD: { lat: -4.0383, lon: 21.7587 },
  CF: { lat: 6.6111, lon: 20.9394 },
  CG: { lat: -0.2280, lon: 15.8277 },
  CH: { lat: 46.8182, lon: 8.2275 },
  CI: { lat: 7.5400, lon: -5.5471 },
  CL: { lat: -35.6751, lon: -71.5430 },
  CM: { lat: 7.3697, lon: 12.3547 },
  CN: { lat: 35.8617, lon: 104.1954 },
  CO: { lat: 4.5709, lon: -74.2973 },
  CR: { lat: 9.7489, lon: -83.7534 },
  CU: { lat: 21.5218, lon: -77.7812 },
  CV: { lat: 16.5388, lon: -23.0418 },
  CY: { lat: 35.1264, lon: 33.4299 },
  CZ: { lat: 49.8175, lon: 15.4730 },
  DE: { lat: 51.1657, lon: 10.4515 },
  DJ: { lat: 11.8251, lon: 42.5903 },
  DK: { lat: 56.2639, lon: 9.5018 },
  DM: { lat: 15.4150, lon: -61.3710 },
  DO: { lat: 18.7357, lon: -70.1627 },
  DZ: { lat: 28.0339, lon: 1.6596 },
  EC: { lat: -1.8312, lon: -78.1834 },
  EE: { lat: 58.5953, lon: 25.0136 },
  EG: { lat: 26.8206, lon: 30.8025 },
  ER: { lat: 15.1794, lon: 39.7823 },
  ES: { lat: 40.4637, lon: -3.7492 },
  ET: { lat: 9.1450, lon: 40.4897 },
  FI: { lat: 61.9241, lon: 25.7482 },
  FJ: { lat: -17.7134, lon: 178.0650 },
  FM: { lat: 7.4256, lon: 150.5508 },
  FR: { lat: 46.2276, lon: 2.2137 },
  GA: { lat: -0.8037, lon: 11.6094 },
  GD: { lat: 12.1165, lon: -61.6790 },
  GE: { lat: 42.3154, lon: 43.3569 },
  GH: { lat: 7.9465, lon: -1.0232 },
  GM: { lat: 13.4432, lon: -15.3101 },
  GN: { lat: 9.9456, lon: -9.6966 },
  GQ: { lat: 1.6508, lon: 10.2679 },
  GR: { lat: 39.0742, lon: 21.8243 },
  GT: { lat: 15.7835, lon: -90.2308 },
  GW: { lat: 11.8037, lon: -15.1804 },
  GY: { lat: 4.8604, lon: -58.9302 },
  HN: { lat: 15.2000, lon: -86.2419 },
  HR: { lat: 45.1000, lon: 15.2000 },
  HT: { lat: 18.9712, lon: -72.2852 },
  HU: { lat: 47.1625, lon: 19.5033 },
  ID: { lat: -0.7893, lon: 113.9213 },
  IE: { lat: 53.1424, lon: -7.6921 },
  IL: { lat: 31.0461, lon: 34.8516 },
  IN: { lat: 20.5937, lon: 78.9629 },
  IQ: { lat: 33.2232, lon: 43.6793 },
  IR: { lat: 32.4279, lon: 53.6880 },
  IS: { lat: 64.9631, lon: -19.0208 },
  IT: { lat: 41.8719, lon: 12.5674 },
  JM: { lat: 18.1096, lon: -77.2975 },
  JO: { lat: 31.2400, lon: 36.5100 },
  JP: { lat: 36.2048, lon: 138.2529 },
  KE: { lat: -0.0236, lon: 37.9062 },
  KG: { lat: 41.2044, lon: 74.7661 },
  KH: { lat: 12.5657, lon: 104.9910 },
  KI: { lat: -3.3704, lon: -168.7340 },
  KM: { lat: -11.8750, lon: 43.8722 },
  KN: { lat: 17.3578, lon: -62.7830 },
  KP: { lat: 40.3399, lon: 127.5101 },
  KR: { lat: 35.9078, lon: 127.7669 },
  KW: { lat: 29.3117, lon: 47.4818 },
  KZ: { lat: 48.0196, lon: 66.9237 },
  LA: { lat: 19.8563, lon: 102.4955 },
  LB: { lat: 33.8547, lon: 35.8623 },
  LC: { lat: 13.9094, lon: -60.9789 },
  LI: { lat: 47.1660, lon: 9.5554 },
  LK: { lat: 7.8731, lon: 80.7718 },
  LR: { lat: 6.4281, lon: -9.4295 },
  LS: { lat: -29.6100, lon: 28.2336 },
  LT: { lat: 55.1694, lon: 23.8813 },
  LU: { lat: 49.8153, lon: 6.1296 },
  LV: { lat: 56.8796, lon: 24.6032 },
  LY: { lat: 26.3351, lon: 17.2283 },
  MA: { lat: 31.7917, lon: -7.0926 },
  MC: { lat: 43.7384, lon: 7.4246 },
  MD: { lat: 47.4116, lon: 28.3699 },
  ME: { lat: 42.7087, lon: 19.3744 },
  MG: { lat: -18.7669, lon: 46.8691 },
  MH: { lat: 7.1315, lon: 171.1845 },
  MK: { lat: 41.6086, lon: 21.7453 },
  ML: { lat: 17.5707, lon: -3.9962 },
  MM: { lat: 21.9162, lon: 95.9560 },
  MN: { lat: 46.8625, lon: 103.8467 },
  MR: { lat: 21.0079, lon: -10.9408 },
  MT: { lat: 35.9375, lon: 14.3754 },
  MU: { lat: -20.3484, lon: 57.5522 },
  MV: { lat: 3.2028, lon: 73.2207 },
  MW: { lat: -13.2543, lon: 34.3015 },
  MX: { lat: 23.6345, lon: -102.5528 },
  MY: { lat: 4.2105, lon: 101.9758 },
  MZ: { lat: -18.6657, lon: 35.5296 },
  NA: { lat: -22.9576, lon: 18.4904 },
  NE: { lat: 17.6078, lon: 8.0817 },
  NG: { lat: 9.0820, lon: 8.6753 },
  NI: { lat: 12.8654, lon: -85.2072 },
  NL: { lat: 52.1326, lon: 5.2913 },
  NO: { lat: 60.4720, lon: 8.4689 },
  NP: { lat: 28.3949, lon: 84.1240 },
  NR: { lat: -0.5228, lon: 166.9315 },
  NZ: { lat: -40.9006, lon: 174.8860 },
  OM: { lat: 21.5126, lon: 55.9233 },
  PA: { lat: 8.5380, lon: -80.7821 },
  PE: { lat: -9.1900, lon: -75.0152 },
  PG: { lat: -6.3149, lon: 143.9555 },
  PH: { lat: 12.8797, lon: 121.7740 },
  PK: { lat: 30.3753, lon: 69.3451 },
  PL: { lat: 51.9194, lon: 19.1451 },
  PT: { lat: 39.3999, lon: -8.2245 },
  PW: { lat: 7.5150, lon: 134.5825 },
  PY: { lat: -23.4425, lon: -58.4438 },
  QA: { lat: 25.3548, lon: 51.1839 },
  RO: { lat: 45.9432, lon: 24.9668 },
  RS: { lat: 44.0165, lon: 21.0059 },
  RU: { lat: 61.5240, lon: 105.3188 },
  RW: { lat: -1.9403, lon: 29.8739 },
  SA: { lat: 23.8859, lon: 45.0792 },
  SB: { lat: -9.6457, lon: 160.1562 },
  SC: { lat: -4.6796, lon: 55.4920 },
  SD: { lat: 12.8628, lon: 30.2176 },
  SE: { lat: 60.1282, lon: 18.6435 },
  SG: { lat: 1.3521, lon: 103.8198 },
  SI: { lat: 46.1512, lon: 14.9955 },
  SK: { lat: 48.6690, lon: 19.6990 },
  SL: { lat: 8.4606, lon: -11.7799 },
  SM: { lat: 43.9424, lon: 12.4578 },
  SN: { lat: 14.4974, lon: -14.4524 },
  SO: { lat: 5.1521, lon: 46.1996 },
  SR: { lat: 3.9193, lon: -56.0278 },
  SS: { lat: 6.8770, lon: 31.3070 },
  ST: { lat: 0.1864, lon: 6.6131 },
  SV: { lat: 13.7942, lon: -88.8965 },
  SY: { lat: 34.8021, lon: 38.9968 },
  SZ: { lat: -26.5225, lon: 31.4659 },
  TD: { lat: 15.4542, lon: 18.7322 },
  TG: { lat: 8.6195, lon: 0.8248 },
  TH: { lat: 15.8700, lon: 100.9925 },
  TJ: { lat: 38.8610, lon: 71.2761 },
  TL: { lat: -8.8742, lon: 125.7275 },
  TM: { lat: 38.9697, lon: 59.5563 },
  TN: { lat: 33.8869, lon: 9.5375 },
  TO: { lat: -21.1790, lon: -175.1982 },
  TR: { lat: 38.9637, lon: 35.2433 },
  TT: { lat: 10.6918, lon: -61.2225 },
  TV: { lat: -7.1095, lon: 177.6493 },
  TW: { lat: 23.6978, lon: 120.9605 },
  TZ: { lat: -6.3690, lon: 34.8888 },
  UA: { lat: 48.3794, lon: 31.1656 },
  UG: { lat: 1.3733, lon: 32.2903 },
  UK: { lat: 55.3781, lon: -3.4360 },
  US: { lat: 37.0902, lon: -95.7129 },
  UY: { lat: -32.5228, lon: -55.7658 },
  UZ: { lat: 41.3775, lon: 64.5853 },
  VA: { lat: 41.9025, lon: 12.4533},
  VC: { lat: 12.9843, lon: -61.2872 },
  VE: { lat: 6.4238, lon: -66.5897 },
  VN: { lat: 14.0583, lon: 108.2772 },
  VU: { lat: -15.3767, lon: 166.9592 },
  WS: { lat: -13.7590, lon: -172.1046 },
  YE: { lat: 15.5527, lon: 48.5164 },
  ZA: { lat: -30.5595, lon: 22.9375 },
  ZM: { lat: -13.1339, lon: 27.8493 },
  ZW: { lat: -19.0154, lon: 29.1549 },
  Global: { lat: 39.8283, lon: -98.5795 }
};

// Regional Cities for location resolution
const regionalCities = [
    // --- UNITED STATES (Regional & National) ---
    { keys: ["sacramento"], lat: 38.5816, lon: -121.4944, country: "US" },
    { keys: ["american", "america", "us news", "usa", "usa ", "fox news", "cnn america", "msnbc", "fox sports", "fox sports 2", "fox sports 1", "nhra tv"], lat: 37.0902, lon: -95.7129, country: "US" },
    { keys: ["los angeles", "la tv", "kcbs", "ktla", "kcal", "kabc", "knbc"], lat: 34.0522, lon: -118.2437, country: "US" },
    { keys: ["san francisco", "kpix", "kqed", "kgo", "bay area"], lat: 37.7749, lon: -122.4194, country: "US" },
    { keys: ["new york", "nyc", "wabc", "wnyw", "wcbs", "wnbc", "pix11", "overtime", "big civic"], lat: 40.7128, lon: -74.0060, country: "US" },
    { keys: ["chicago", "wls", "wgn", "wttw"], lat: 41.8781, lon: -87.6298, country: "US" },
    { keys: ["houston", "ktrk", "khou", "kprc"], lat: 29.7604, lon: -95.3698, country: "US" },
    { keys: ["dallas", "wfaa", "kdfw", "kxas"], lat: 32.7767, lon: -96.7970, country: "US" },
    { keys: ["miami", "wfor", "wplg", "wsvn"], lat: 25.7617, lon: -80.1918, country: "US" },
    { keys: ["boston", "wbz", "wcvb", "whdh"], lat: 42.3601, lon: -71.0589, country: "US" },
    { keys: ["seattle", "king 5", "kiro", "komo"], lat: 47.6062, lon: -122.3321, country: "US" },
    { keys: ["atlanta", "waga", "wsb", "wxia"], lat: 33.7490, lon: -84.3880, country: "US" },
    { keys: ["phoenix", "kpho", "knxv"], lat: 33.4484, lon: -112.0740, country: "US" },
    { keys: ["denver", "kusa", "kdvr"], lat: 39.7392, lon: -104.9903, country: "US" },
    { keys: ["detroit", "wdiv", "wjbk"], lat: 42.3314, lon: -83.0458, country: "US" },
    { keys: ["minneapolis", "wcco", "kare"], lat: 44.9778, lon: -93.2650, country: "US" },
    { keys: ["philadelphia", "kyw", "wpsu"], lat: 39.9526, lon: -75.1652, country: "US" },
    { keys: ["pittsburgh", "kdka", "wpxi"], lat: 40.4406, lon: -79.9959, country: "US" },
    { keys: ["washington", "wrc", "wusa", "dc news"], lat: 38.9072, lon: -77.0369, country: "US" },
    { keys: ["san diego", "kfmb", "kogo"], lat: 32.7157, lon: -117.1611, country: "US" },
    { keys: ["orlando", "wftv", "wesh"], lat: 28.5383, lon: -81.3792, country: "US" },
    { keys: ["tampa", "wfla", "wtvt"], lat: 27.9506, lon: -82.4572, country: "US" },
    { keys: ["las vegas", "klas", "ktnv", "brian tv"], lat: 36.1716, lon: -115.1398, country: "US" },
    { keys: ["portland", "kgw", "koin"], lat: 45.5152, lon: -122.6784, country: "US" },
    { keys: ["salt lake", "ksl", "kutv"], lat: 40.7608, lon: -111.8910, country: "US" },
    { keys: ["charlotte", "wbtv", "wsoctv"], lat: 35.2271, lon: -80.8431, country: "US" },
    { keys: ["nashville", "wsmv", "wtvf"], lat: 36.1627, lon: -86.7816, country: "US" },
    { keys: ["indianapolis", "wthr", "wish"], lat: 39.7684, lon: -86.1581, country: "US" },
    { keys: ["cleveland", "wkyc", "wews"], lat: 41.4993, lon: -81.6944, country: "US" },
    { keys: ["st. louis", "st louis", "ksdk"], lat: 38.6270, lon: -90.1994, country: "US" },
    { keys: ["kansas city", "wdaf"], lat: 39.0997, lon: -94.5786, country: "US" },
    { keys: ["new orleans", "wwl", "wvue"], lat: 29.9511, lon: -90.0715, country: "US" },
    { keys: ["california", "ca "], lat: 36.7783, lon: -119.4179, country: "US" },
    { keys: ["texas", "tx ", "horse tv"], lat: 31.9686, lon: -99.9018, country: "US" },
    { keys: ["florida", "fl "], lat: 27.6648, lon: -81.5158, country: "US" },

    { keys: ["united states", "usa", "us", "america", "new york", "los angeles", "chicago", "cnn", "fox news", "msnbc", "abc news", "cbs news", "nbc news", "espn", "hbo"], lat: 37.0902, lon: -95.7129, country: "US" },
    { keys: ["canada", "toronto", "vancouver", "montreal", "cbc", "ctv", "global news canada", "tsn", "sportsnet", "omni", "rds", "noovo"], lat: 56.1304, lon: -106.3468, country: "CA" },
    { keys: ["mexico", "mexico city", "televisa", "tv azteca", "canal 5", "las estrellas", "tudn", "imagen tv", "adn40", "multimedios"], lat: 23.6345, lon: -102.5528, country: "MX" },
    { keys: ["antigua and barbuda", "antigua", "barbuda", "st johns", "abs tv"], lat: 17.0608, lon: -61.7964, country: "AG" },
    { keys: ["argentina", "buenos aires", "telefe", "eltrece", "tyc sports", "tv publica", "canal 9", "america tv", "c5n", "tn argentina"], lat: -38.4161, lon: -63.6167, country: "AR" },
    { keys: ["bahamas", "nassau", "zns tv"], lat: 25.0343, lon: -77.3963, country: "BS" },
    { keys: ["barbados", "bridgetown", "cbc tv8"], lat: 13.1939, lon: -59.5432, country: "BB" },
    { keys: ["belize", "belmopan", "belize city", "great belize television", "channel 5 belize", "tropical vision channel 7"], lat: 17.1899, lon: -88.4976, country: "BZ" },
    { keys: ["bolivia", "la paz", "sucre", "unitel", "red uno", "bolivision", "bolivia tv", "atb"], lat: -16.2902, lon: -63.5887, country: "BO" },
    { keys: ["brazil", "brasil", "brasilia", "sao paulo", "rio", "globo", "sbt", "record news", "bandeirantes", "sportv", "tv brasil", "rede tv"], lat: -14.2350, lon: -51.9253, country: "BR" },
    { keys: ["chile", "santiago", "tvn chile", "mega", "canal 13 chile", "chilevision", "tnt sports chile", "24 horas"], lat: -35.6751, lon: -71.5430, country: "CL" },
    { keys: ["colombia", "bogota", "caracol tv", "rcn tv", "canal 1", "win sports", "senel colombia", "citytv"], lat: 4.5709, lon: -74.2973, country: "CO" },
    { keys: ["costa rica", "san jose", "teletica", "repretel", "multimedios cr", "canal 13 cr"], lat: 9.7489, lon: -83.7534, country: "CR" },
    { keys: ["cuba", "havana", "habana", "cubavision", "tele rebelde", "canal caribe"], lat: 21.5218, lon: -77.7812, country: "CU" },
    { keys: ["dominica", "roseau", "dtv", "marpin 2k4"], lat: 15.4150, lon: -61.3710, country: "DM" },
    { keys: ["dominican republic", "santo domingo", "telemicro", "color vision", "cdn 37", "telesistema", "coraasan"], lat: 18.7357, lon: -70.1627, country: "DO" },
    { keys: ["ecuador", "quito", "guayaquil", "ecuavisa", "teleamazonas", "tc television", "gamavision", "rtu"], lat: -1.8312, lon: -78.1834, country: "EC" },
    { keys: ["el salvador", "san salvador", "tcs", "canal 4 el salvador", "canal 6", "canal 12", "canal 21"], lat: 13.7942, lon: -88.8965, country: "SV" },
    { keys: ["grenada", "st georges", "gbn", "grenada broadcast"], lat: 12.1165, lon: -61.6790, country: "GD" },
    { keys: ["guatemala", "guatemala city", "canal 3 guatemala", "telediario", "trece", "tn23", "guatevision"], lat: 15.7835, lon: -90.2308, country: "GT" },
    { keys: ["guyana", "georgetown", "ncn guyana", "hjtv"], lat: 4.8604, lon: -58.9302, country: "GY" },
    { keys: ["haiti", "port-au-prince", "rnh", "tele guinen", "tele ginen", "tele national d haiti", "rtvh"], lat: 18.9712, lon: -72.2852, country: "HT" },
    { keys: ["honduras", "tegucigalpa", "televicentro", "vtv honduras", "hch", "canal 11 honduras"], lat: 15.2000, lon: -86.2419, country: "HN" },
    { keys: ["jamaica", "kingston", "tvj", "television jamaica", "cvm tv", "pbcj"], lat: 18.1096, lon: -77.2975, country: "JM" },
    { keys: ["nicaragua", "managua", "canal 2 nicaragua", "canal 10 nicaragua", "viva nicaragua", "tn8"], lat: 12.8654, lon: -85.2072, country: "NI" },
    { keys: ["panama", "panama city", "tvn panama", "telemetro", "rpctv", "snser"], lat: 8.5380, lon: -80.7821, country: "PA" },
    { keys: ["paraguay", "asuncion", "snt", "telefuturo", "trece paraguay", "c9n"], lat: -23.4425, lon: -58.4438, country: "PY" },
    { keys: ["peru", "lima", "america tv peru", "latina tv", "panamericana", "atv peru", "golperu", "tv perú"], lat: -9.1900, lon: -75.0152, country: "PE" },
    { keys: ["saint kitts and nevis", "st kitts", "nevis", "basseterre", "ziz tv"], lat: 17.3578, lon: -62.7830, country: "KN" },
    { keys: ["saint lucia", "st lucia", "castries", "st lucia network", "hts st lucia", "dauragon tv"], lat: 13.9094, lon: -60.9789, country: "LC" },
    { keys: ["saint vincent and the grenadines", "st vincent", "kingstown", "svgtv"], lat: 12.9843, lon: -61.2872, country: "VC" },
    { keys: ["suriname", "paramaribo", "stvs suriname", "atv suriname"], lat: 3.9193, lon: -56.0278, country: "SR" },
    { keys: ["trinidad and tobago", "trinidad", "tobago", "port of spain", "cnc3", "tv6 trinidad", "ttt"], lat: 10.6918, lon: -61.2225, country: "TT" },
    { keys: ["uruguay", "montevideo", "teledoce", "canal 10 uruguay", "canal 4 uruguay", "tv ciudad", "vtv uruguay", "dsports uruguay"], lat: -32.5228, lon: -55.7658, country: "UY" },
    { keys: ["venezuela", "caracas", "venevision", "televen", "vtv venezuela", "globovision", "meridiano tv"], lat: 6.4238, lon: -66.5897, country: "VE" },

    // ==========================================
    // EUROPE
    // ==========================================
    { keys: ["united kingdom", "uk", "london", "england", "scotland", "wales", "bbc", "itv", "sky news", "channel 4", "channel 5", "tnt sports", "sky sports uk"], lat: 55.3781, lon: -3.4360, country: "UK" },
    { keys: ["albania", "tirana", "top channel", "tv klan", "rtsh", "report tv"], lat: 41.1533, lon: 20.1683, country: "AL" },
    { keys: ["andorra", "andorra la vella", "rtva"], lat: 42.5063, lon: 1.5218, country: "AD" },
    { keys: ["austria", "vienna", "orf", "servustv", "atv austria", "puls 4"], lat: 47.5162, lon: 14.5501, country: "AT" },
    { keys: ["belarus", "minsk", "tvr belarus", "ont", "ctv belarus", "belarus 24"], lat: 53.7098, lon: 27.9534, country: "BY" },
    { keys: ["belgium", "brussels", "vrt", "rtbf", "vtm", "rtv belgium", "sporza"], lat: 50.5039, lon: 4.4699, country: "BE" },
    { keys: ["bosnia and herzegovina", "bosnia", "sarajevo", "bhrt", "ftv bosnia", "rtrs", "hayat tv"], lat: 43.9159, lon: 17.6791, country: "BA" },
    { keys: ["bulgaria", "sofia", "bnt", "bTV bulgaria", "nova bg", "ring bg"], lat: 42.7339, lon: 25.4858, country: "BG" },
    { keys: ["croatia", "zagreb", "hrt", "rtl hrvatska", "nova tv croatia"], lat: 45.1000, lon: 15.2000, country: "HR" },
    { keys: ["cyprus", "nicosia", "cybc", "rik1", "sigma tv cyprus", "omega tv"], lat: 35.1264, lon: 33.4299, country: "CY" },
    { keys: ["czech republic", "czechia", "prague", "ct1", "ct sport", "nova cz", "prima tv cz"], lat: 49.8175, lon: 15.4730, country: "CZ" },
    { keys: ["denmark", "copenhagen", "dr1", "dr2", "tv2 denmark", "viaplay denmark"], lat: 56.2639, lon: 9.5018, country: "DK" },
    { keys: ["estonia", "tallinn", "err", "etv estonia", "kanal 2 estonia", "tv3 estonia"], lat: 58.5953, lon: 25.0136, country: "EE" },
    { keys: ["finland", "helsinki", "yle", "mtv3", "nelonen", "viaplay finland"], lat: 61.9241, lon: 25.7482, country: "FI" },
    { keys: ["france", "paris", "bfmtv", "france 24", "france 2", "france 3", "tf1", "canal+", "arte french", "gulli", "l'equipe"], lat: 46.2276, lon: 2.2137, country: "FR" },
    { keys: ["germany", "berlin", "ard", "zdf", "rtl germany", "dw", "deutsche welle", "prosieben", "sat.1", "welt", "n-tv germany"], lat: 51.1657, lon: 10.4515, country: "DE" },
    { keys: ["greece", "athens", "ert", "mega tv greece", "skai", "alpha tv", "antenna greece", "open tv greece", "novasports"], lat: 39.0742, lon: 21.8243, country: "GR" },
    { keys: ["hungary", "budapest", "mtva", "m1 hungary", "rtl klub hungary", "tv2 hungary", "spiler tv"], lat: 47.1625, lon: 19.5033, country: "HU" },
    { keys: ["iceland", "reykjavik", "ruv", "stod 2"], lat: 64.9631, lon: -19.0208, country: "IS" },
    { keys: ["ireland", "dublin", "rte", "rte one", "rte 2", "virgin media ireland", "tg4"], lat: 53.1424, lon: -7.6921, country: "IE" },
    { keys: ["italy", "rome", "milan", "rai", "rai 1", "mediaset", "canale 5", "italia 1", "la7", "sky tg24"], lat: 41.8719, lon: 12.5674, country: "IT" },
    { keys: ["latvia", "riga", "ltv latvia", "tv3 latvia", "tv24 latvia"], lat: 56.8796, lon: 24.6032, country: "LV" },
    { keys: ["liechtenstein", "vaduz", "1fltv"], lat: 47.1660, lon: 9.5554, country: "LI" },
    { keys: ["lithuania", "vilnius", "lrt", "tv3 lithuania", "lnk lithuania"], lat: 55.1694, lon: 23.8813, country: "LT" },
    { keys: ["luxembourg", "rtl luxembourg", "den apent kanal"], lat: 49.8153, lon: 6.1296, country: "LU" },
    { keys: ["malta", "valletta", "tvm malta", "one tv malta", "net tv malta"], lat: 35.9375, lon: 14.3754, country: "MT" },
    { keys: ["moldova", "chisinau", "trm", "moldova 1", "jurnal tv", "tv8 moldova"], lat: 47.4116, lon: 28.3699, country: "MD" },
    { keys: ["monaco", "monte carlo", "tvmonaco", "tmc monaco"], lat: 43.7384, lon: 7.4246, country: "MC" },
    { keys: ["montenegro", "podgorica", "rtcg", "vijesti tv", "prva cg"], lat: 42.7087, lon: 19.3744, country: "ME" },
    { keys: ["netherlands", "dutch", "amsterdam", "npo", "npo 1", "rtl nederland", "sbs6", "ziggo sport", "espn nl"], lat: 52.1326, lon: 5.2913, country: "NL" },
    { keys: ["north macedonia", "macedonia", "skopje", "mrt", "sitel tv", "kanal 5 macedonia", "telma tv"], lat: 41.6086, lon: 21.7453, country: "MK" },
    { keys: ["norway", "oslo", "nrk", "tv2 norway", "vg tv", "viaplay norway"], lat: 60.4720, lon: 8.4689, country: "NO" },
    { keys: ["poland", "warsaw", "tvp", "tvp info", "polsat", "tvn poland", "canal+ polska", "eleven sports poland"], lat: 51.9194, lon: 19.1451, country: "PL" },
    { keys: ["portugal", "lisbon", "rtp", "sic portugal", "tvi portugal", "sport tv portugal"], lat: 39.3999, lon: -8.2245, country: "PT" },
    { keys: ["romania", "bucharest", "protv romania", "antena 1 romania", "digi24", "tvr", "digi sport romania"], lat: 45.9432, lon: 24.9668, country: "RO" },
    { keys: ["russia", "moscow", "rt doc", "rt news", "rt eng", "channel one russia", "russia 1", "ntv russia", "match tv"], lat: 61.5240, lon: 105.3188, country: "RU" },
    { keys: ["san marino", "san marino rtv"], lat: 43.9424, lon: 12.4578, country: "SM" },
    { keys: ["serbia", "belgrade", "rts serbia", "prva tv", "pink rs", "arena sport 1 premium", "happy tv"], lat: 44.0165, lon: 21.0059, country: "RS" },
    { keys: ["slovakia", "bratislava", "stv slovakia", "rtvs", "markiza", "joj tv"], lat: 48.6690, lon: 19.6990, country: "SK" },
    { keys: ["slovenia", "ljubljana", "rtv slovenija", "pop tv slovenia", "kanal a slovenia"], lat: 46.1512, lon: 14.9955, country: "SI" },
    { keys: ["spain", "madrid", "rtve", "la 1", "antena 3", "telecinco", "la sexta", "movistar tv", "tv3 catalunya"], lat: 40.4637, lon: -3.7492, country: "ES" },
    { keys: ["sweden", "stockholm", "svt", "tv4 sweden", "viaplay sweden"], lat: 60.1282, lon: 18.6435, country: "SE" },
    { keys: ["switzerland", "zurich", "geneva", "srf", "rts ch", "rsi switzerland", "blue sport"], lat: 46.8182, lon: 8.2275, country: "CH" },
    { keys: ["ukraine", "kyiv", "1+1 marafon", "inter ukraine", "ictv", "stb ukraine", "suspilne"], lat: 48.3794, lon: 31.1656, country: "UA" },
    { keys: ["vatican city", "vatican", "vatican media", "telepace"], lat: 41.9029, lon: 12.4534, country: "VA" },

    // ==========================================
    // ASIA & PACIFIC (INC. TAIWAN, HK, MARSHALL IS.)
    // ==========================================
    { keys: ["afghanistan", "kabul", "tolo news", "afghanistan international", "aria tv", "khurshid tv", "rta afghanistan"], lat: 33.9391, lon: 67.7100, country: "AF" },
    { keys: ["australia", "sydney", "melbourne", "7news", "9news", "abc australia", "sbs australia", "fox footy", "kayo sports", "sky racing"], lat: -25.2744, lon: 133.7751, country: "AU" },
    { keys: ["azerbaijan", "baku", "aztv", "itv azerbaijan", "space tv", "xazar tv"], lat: 40.1431, lon: 47.5769, country: "AZ" },
    { keys: ["bahrain", "manama", "bahrain tv", "bahrain sports", "bahrain international"], lat: 26.0667, lon: 50.5577, country: "BH" },
    { keys: ["bangladesh", "dhaka", "somoy tv", "ekattor tv", "jamuna tv", "channel i bd", "ntv bd", "btv", "t sports bd"], lat: 23.6850, lon: 90.3563, country: "BD" },
    { keys: ["bhutan", "thimphu", "bbs bhutan"], lat: 27.5142, lon: 90.4336, country: "BT" },
    { keys: ["brunei", "bandar seri begawan", "rtb brunei"], lat: 4.5353, lon: 114.7277, country: "BN" },
    { keys: ["cambodia", "phnom penh", "ctn cambodia", "bayon tv", "hang meas", "tvk cambodia"], lat: 12.5657, lon: 104.9910, country: "KH" },
    { keys: ["china", "beijing", "cctv", "cgtn", "dragon tv", "hunan tv", "zhejiang tv", "jiangsu tv"], lat: 35.8617, lon: 104.1954, country: "CN" },
    { keys: ["fiji", "suva", "fiji one", "fbc tv"], lat: -17.7134, lon: 178.0650, country: "FJ" },
    { keys: ["hong kong", "hk", "tvb", "tvb jade", "viutv", "now tv hk", "rthk", "phoenix tv"], lat: 22.3193, lon: 114.1694, country: "HK" },
    { keys: ["india", "delhi", "mumbai", "aaj tak", "ndtv", "zee news", "republic bharat", "abp news", "star sports india", "sony ten", "dd national"], lat: 20.5937, lon: 78.9629, country: "IN" },
    { keys: ["indonesia", "jakarta", "rcti", "sctv indonesia", "indosiar", "tvone", "trans7", "kompas tv", "metrotv"], lat: -0.7893, lon: 113.9213, country: "ID" },
    { keys: ["iran", "tehran", "irib", "presstv", "irinn", "ifilm", "varzesh tv"], lat: 32.4279, lon: 53.6880, country: "IR" },
    { keys: ["iraq", "baghdad", "erbil", "al iraqiya", "rudaw", "kurdistan24", "alsumaria", "al sharqiya"], lat: 33.2232, lon: 43.6793, country: "IQ" },
    { keys: ["israel", "tel aviv", "jerusalem", "kan 11", "channel 12 israel", "channel 13 israel", "i24news", "sport 5 israel"], lat: 31.0461, lon: 34.8516, country: "IL" },
    { keys: ["japan", "tokyo", "nhk", "nhk general", "fuji tv", "tv asahi", "tbs japan", "tokyo mx", "nippon tv", "weathernews japan", "j sports"], lat: 36.2048, lon: 138.2529, country: "JP" },
    { keys: ["jordan", "amman", "jordan tv", "ro'ya tv", "al mahlaka"], lat: 30.5852, lon: 36.2384, country: "JO" },
    { keys: ["kazakhstan", "astana", "almaty", "qazaqstan tv", "khabar", "24 kz"], lat: 48.0196, lon: 66.9237, country: "KZ" },
    { keys: ["kiribati", "tarawa", "kiribati tv"], lat: -3.3704, lon: -168.7340, country: "KI" },
    { keys: ["north korea", "pyongyang", "kctv", "dprk tv"], lat: 40.3399, lon: 127.5101, country: "KP" },
    { keys: ["south korea", "korea", "seoul", "kbs world", "sbs korea", "mbc korea", "arirang tv", "jtbc", "tvn korea", "mbn", "ytn"], lat: 35.9078, lon: 127.7669, country: "KR" },
    { keys: ["kuwait", "kuwait city", "ktv", "kuwait tv", "kuwait sports"], lat: 29.3117, lon: 47.4818, country: "KW" },
    { keys: ["kyrgyzstan", "bishkek", "utrk kyrgyzstan", "ala-too 24"], lat: 41.2044, lon: 74.7661, country: "KG" },
    { keys: ["laos", "vientiane", "lnTV laos"], lat: 19.8563, lon: 102.4955, country: "LA" },
    { keys: ["lebanon", "beirut", "lbc", "lbcig", "al jadeed", "mtv lebanon", "tele liban"], lat: 33.8547, lon: 35.8623, country: "LB" },
    { keys: ["malaysia", "kuala lumpur", "astro awani", "tv3 malaysia", "rtm", "tv1 malaysia", "bernamatv"], lat: 4.2105, lon: 101.9758, country: "MY" },
    { keys: ["maldives", "male", "psm maldives", "television maldives"], lat: 3.2028, lon: 73.2207, country: "MV" },
    { keys: ["marshall islands", "majuro", "v7ab", "v7aa broadcasting", "marshall islands tv"], lat: 7.1315, lon: 171.1845, country: "MH" },
    { keys: ["mongolia", "ulaanbaatar", "mnb mongolia", "ubs tv", "eagle news mongolia"], lat: 46.8625, lon: 103.8467, country: "MN" },
    { keys: ["myanmar", "burma", "yangon", "mrtv", "mwd tv", "channel 7 myanmar"], lat: 21.9162, lon: 95.9560, country: "MM" },
    { keys: ["nauru", "yaren", "nauru media"], lat: -0.5228, lon: 166.9315, country: "NR" },
    { keys: ["nepal", "kathmandu", "nepal television", "kantipur tv", "avenues tv"], lat: 28.3949, lon: 84.1240, country: "NP" },
    { keys: ["new zealand", "auckland", "tvnz", "three nz", "skysport nz", "whakaata maori"], lat: -40.9006, lon: 174.8860, country: "NZ" },
    { keys: ["oman", "muscat", "oman tv", "oman sports"], lat: 21.5126, lon: 55.9232, country: "OM" },
    { keys: ["pakistan", "islamabad", "karachi", "geo news", "ary news", "ptv home", "ptv news", "samaa tv", "dunya news", "ten sports pk"], lat: 30.3753, lon: 69.3451, country: "PK" },
    { keys: ["palau", "koror", "ngerel belau", "otv palau"], lat: 7.5150, lon: 134.5825, country: "PW" },
    { keys: ["palestine", "ramallah", "gaza", "palestine tv", "al aqsa tv"], lat: 31.9522, lon: 35.2332, country: "PS" },
    { keys: ["papua new guinea", "port moresby", "emtv png", "nbc png"], lat: -6.3149, lon: 143.9555, country: "PG" },
    { keys: ["philippines", "manila", "gma network", "abs-cbn", "tv5 philippines", "ptv 4", "pba rush"], lat: 12.8797, lon: 121.7740, country: "PH" },
    { keys: ["qatar", "doha", "al jazeera", "al jazeera english", "beinsports", "bein sports", "alkass"], lat: 25.3548, lon: 51.1839, country: "QA" },
    { keys: ["samoa", "apia", "tv1 samoa", "samoa quality broadcasting"], lat: -13.7590, lon: -172.1046, country: "WS" },
    { keys: ["saudi arabia", "saudi", "riyadh", "al arabiya", "al hadath", "ksa sports", "ssc sports", "saudi tv 1"], lat: 23.8859, lon: 45.0792, country: "SA" },
    { keys: ["singapore", "channel newsasia", "cna", "mediacorp", "suria", "vasantham", "ch 5 singapore"], lat: 1.3521, lon: 103.8198, country: "SG" },
    { keys: ["solomon islands", "honiara", "sici tv"], lat: -9.6457, lon: 160.1562, country: "SB" },
    { keys: ["sri lanka", "colombo", "rupavahini", "hiru tv", "derana tv", "sirasa tv", "channel eye"], lat: 7.8731, lon: 80.7718, country: "LK" },
    { keys: ["syria", "damascus", "syrian tv", "al ikhbaria"], lat: 34.8021, lon: 38.9968, country: "SY" },
    { keys: ["taiwan", "taipei", "pts taiwan", "set news", "ftv taiwan", "tvbs news", "cti news", "ebc news"], lat: 23.6978, lon: 120.9605, country: "TW" },
    { keys: ["tajikistan", "dushanbe", "tv safina", "shabakah1", "varzish tv"], lat: 38.8610, lon: 71.2761, country: "TJ" },
    { keys: ["thailand", "bangkok", "thairath tv", "ch3 thailand", "ch7 hd", "workpoint tv", "mono29", "truevisions"], lat: 15.8700, lon: 100.9925, country: "TH" },
    { keys: ["timor-leste", "east timor", "dili", "rttl"], lat: -8.8742, lon: 125.7275, country: "TL" },
    { keys: ["tonga", "nuku'alofa", "tonga tv", "television tonga"], lat: -21.1789, lon: -175.1982, country: "TO" },
    { keys: ["turkey", "turkiye", "istanbul", "ankara", "trt", "trt haber", "haberturk", "atv turkey", "kanal d", "show tv", "beinsports tr"], lat: 38.9637, lon: 35.2433, country: "TR" },
    { keys: ["turkmenistan", "ashgabat", "turkmenistan tv", "yashlyk"], lat: 38.9697, lon: 59.5563, country: "TM" },
    { keys: ["tuvalu", "funafuti", "tuvalu media"], lat: -7.1095, lon: 177.6493, country: "TV" },
    { keys: ["united arab emirates", "uae", "dubai", "abu dhabi", "sharjah", "al ghad tv", "ad sports", "dubai sports", "dubai one"], lat: 23.4241, lon: 53.8478, country: "AE" },
    { keys: ["uzbekistan", "tashkent", "mtrk uzbekistan", "yoshlar", "sport uzbekistan"], lat: 41.3775, lon: 64.5853, country: "UZ" },
    { keys: ["vanuatu", "port vila", "vbtc vanuatu"], lat: -15.3767, lon: 166.9592, country: "VU" },
    { keys: ["vietnam", "hanoi", "ho chi minh", "vtv", "vtv1", "vtv3", "htv vietnam", "vtc news"], lat: 14.0583, lon: 108.2772, country: "VN" },
    { keys: ["yemen", "sanaa", "yemen tv", "al masirah"], lat: 15.5527, lon: 48.5164, country: "YE" },

    // ==========================================
    // AFRICA
    // ==========================================
    { keys: ["algeria", "algiers", "entv", "echourouk tv", "ennahar tv"], lat: 28.0339, lon: 1.6596, country: "DZ" },
    { keys: ["angola", "luanda", "tpa angola", "tv zimbo"], lat: -11.2027, lon: 17.8739, country: "AO" },
    { keys: ["benin", "cotonou", "ortb benin"], lat: 9.3077, lon: 2.3158, country: "BJ" },
    { keys: ["botswana", "gaborone", "btv botswana"], lat: -22.3285, lon: 24.6849, country: "BW" },
    { keys: ["burkina faso", "ouagadougou", "rtb burkina"], lat: 12.2383, lon: -1.5616, country: "BF" },
    { keys: ["burundi", "bujumbura", "rtnb burundi"], lat: -3.3731, lon: 29.9189, country: "BI" },
    { keys: ["cabo verde", "cape verde", "praia", "tvcabo verde", "tcv"], lat: 16.0022, lon: -24.0131, country: "CV" },
    { keys: ["cameroon", "yaounde", "crtv cameroon", "canal 2 international"], lat: 7.3697, lon: 12.3547, country: "CM" },
    { keys: ["central african republic", "bangui", "rtca"], lat: 6.6111, lon: 20.9394, country: "CF" },
    { keys: ["chad", "ndjamena", "tele tchad"], lat: 15.4542, lon: 18.7322, country: "TD" },
    { keys: ["comoros", "moroni", "ortc comoros"], lat: -11.8750, lon: 43.8722, country: "KM" },
    { keys: ["republic of the congo", "congo brazzaville", "tele congo"], lat: -0.2280, lon: 15.8277, country: "CG" },
    { keys: ["democratic republic of the congo", "dr congo", "kinshasa", "rtnc"], lat: -4.0383, lon: 21.7587, country: "CD" },
    { keys: ["djibouti", "rtd djibouti"], lat: 11.8251, lon: 42.5903, country: "DJ" },
    { keys: ["egypt", "cairo", "nile tv", "dmc egypt", "cbc egypt", "on e egypt", "al ahly tv", "zamalek tv"], lat: 26.8206, lon: 30.8025, country: "EG" },
    { keys: ["equatorial guinea", "malabo", "tvge"], lat: 1.6508, lon: 10.2679, country: "GQ" },
    { keys: ["eritrea", "asmara", "eri-tv"], lat: 15.1794, lon: 39.7823, country: "ER" },
    { keys: ["eswatini", "swaziland", "mbabane", "swazi tv"], lat: -26.5225, lon: 31.4659, country: "SZ" },
    { keys: ["ethiopia", "addis ababa", "etv ethiopia", "fana tv", "ebc ethiopia"], lat: 9.1450, lon: 40.4897, country: "ET" },
    { keys: ["gabon", "libreville", "gabon 1ere"], lat: -0.8037, lon: 11.6094, country: "GA" },
    { keys: ["gambia", "banjul", "grts gambia"], lat: 13.4432, lon: -15.3101, country: "GM" },
    { keys: ["ghana", "accra", "gtv ghana", "ghone tv", "adom tv", "utv ghana", "joy news ghana"], lat: 7.9465, lon: -1.0232, country: "GH" },
    { keys: ["guinea", "conakry", "rtg guinea"], lat: 9.9456, lon: -9.6966, country: "GN" },
    { keys: ["guinea-bissau", "bissau", "rtgb"], lat: 11.8037, lon: -15.1804, country: "GW" },
    { keys: ["ivory coast", "cote d'ivoire", "abidjan", "rti 1", "rti 2"], lat: 7.5400, lon: -5.5471, country: "CI" },
    { keys: ["kenya", "nairobi", "citizen tv kenya", "ktn news", "ntv kenya", "kbc kenya"], lat: -0.0236, lon: 37.9062, country: "KE" },
    { keys: ["lesotho", "maseru", "lnbs lesotho"], lat: -29.6100, lon: 28.2336, country: "LS" },
    { keys: ["liberia", "monrovia", "lnTV liberia"], lat: 6.4281, lon: -9.4295, country: "LR" },
    { keys: ["libya", "tripoli", "libya tv", "libya al ahrar"], lat: 26.3351, lon: 17.2283, country: "LY" },
    { keys: ["madagascar", "antananarivo", "trm madagascar"], lat: -18.7669, lon: 46.8691, country: "MG" },
    { keys: ["malawi", "lilongwe", "mbc malawi"], lat: -13.2543, lon: 34.3015, country: "MW" },
    { keys: ["mali", "bamako", "ortm mali"], lat: 17.5707, lon: -3.9962, country: "ML" },
    { keys: ["mauritania", "nouakchott", "tvm mauritania"], lat: 21.0079, lon: -10.9408, country: "MR" },
    { keys: ["mauritius", "port louis", "mbc mauritius"], lat: -20.3484, lon: 57.5522, country: "MU" },
    { keys: ["morocco", "rabat", "casablanca", "al aoula", "2m tv", "arryadia"], lat: 31.7917, lon: -7.0926, country: "MA" },
    { keys: ["mozambique", "maputo", "tvm mozambique", "stv mozambique"], lat: -18.6657, lon: 35.5296, country: "MZ" },
    { keys: ["namibia", "windhoek", "nbc namibia"], lat: -22.9576, lon: 18.4904, country: "NA" },
    { keys: ["niger", "niamey", "tele sahel"], lat: 17.6078, lon: 8.0817, country: "NE" },
    { keys: ["nigeria", "lagos", "abuja", "channels tv", "tvc news", "ait nigeria", "nta nigeria"], lat: 9.0820, lon: 8.6753, country: "NG" },
    { keys: ["rwanda", "kigali", "rba rwanda", "tv1 rwanda"], lat: -1.9403, lon: 29.8739, country: "RW" },
    { keys: ["sao tome and principe", "sao tome", "tvs sao tome"], lat: 0.1864, lon: 6.6131, country: "ST" },
    { keys: ["senegal", "dakar", "rts 1 senegal", "2sTV", "tfm senegal"], lat: 14.4974, lon: -14.4524, country: "SN" },
    { keys: ["seychelles", "victoria", "sbc seychelles"], lat: -4.6796, lon: 55.4920, country: "SC" },
    { keys: ["sierra leone", "freetown", "slbc sierra leone"], lat: 8.4606, lon: -11.7799, country: "SL" },
    { keys: ["somalia", "mogadishu", "sntv somalia", "horn cable tv"], lat: 5.1521, lon: 46.1996, country: "SO" },
    { keys: ["south africa", "johannesburg", "cape town", "sabc", "sabc 1", "sabc 2", "sabc 3", "eNCA", "supersport", "dstv"], lat: -30.5595, lon: 22.9375, country: "ZA" },
    { keys: ["south sudan", "juba", "ssbc south sudan"], lat: 6.8770, lon: 31.3070, country: "SS" },
    { keys: ["sudan", "khartoum", "sudan tv"], lat: 12.8628, lon: 30.2176, country: "SD" },
    { keys: ["tanzania", "dodoma", "dar es salaam", "tbc1", "itrack tv", "cloudstv tanzania"], lat: -6.3690, lon: 34.8888, country: "TZ" },
    { keys: ["togo", "lome", "tvt togo"], lat: 8.6195, lon: 0.8248, country: "TG" },
    { keys: ["tunisia", "tunis", "wataniya 1", "wataniya 2", "nessma tv"], lat: 33.8869, lon: 9.5375, country: "TN" },
    { keys: ["uganda", "kampala", "ubc uganda", "ntv uganda", "nbs uganda"], lat: 1.3733, lon: 32.2903, country: "UG" },
    { keys: ["zambia", "lusaka", "znbc"], lat: -13.1339, lon: 27.8493, country: "ZM" },
    { keys: ["zimbabwe", "harare", "zbc zimbabwe"], lat: -19.0154, lon: 29.1549, country: "ZW" },

    // ==========================================
    // GLOBAL & CATCH-ALL
    // ==========================================
    { keys: ["global", "world", "international", "planet", "earth", "netflix", "prime video", "hbo", "movies", "24/7"], lat: 39.8283, lon: -98.5795, country: "Global" }
];

const landCentroids = [
    { country: "AD", lat: 42.5462, lon: 1.6015 },
    { country: "AE", lat: 23.4241, lon: 53.8478 },
    { country: "AF", lat: 33.9391, lon: 67.7100 },
    { country: "AG", lat: 17.0608, lon: -61.7964 },
    { country: "AL", lat: 41.1533, lon: 20.1683 },
    { country: "AM", lat: 40.0691, lon: 45.0382 },
    { country: "AO", lat: -11.2027, lon: 17.8739 },
    { country: "AR", lat: -38.4161, lon: -63.6167 },
    { country: "AT", lat: 47.5162, lon: 14.5501 },
    { country: "AU", lat: -25.2744, lon: 133.7751 },
    { country: "AZ", lat: 40.1431, lon: 47.5769 },
    { country: "BA", lat: 43.9159, lon: 17.6791 },
    { country: "BB", lat: 13.1939, lon: -59.5432 },
    { country: "BD", lat: 23.6850, lon: 90.3563 },
    { country: "BE", lat: 50.5039, lon: 4.4699 },
    { country: "BF", lat: 12.2383, lon: -1.5616 },
    { country: "BG", lat: 42.7339, lon: 25.4858 },
    { country: "BH", lat: 26.0667, lon: 50.5577 },
    { country: "BI", lat: -3.3731, lon: 29.9189 },
    { country: "BJ", lat: 9.3077, lon: 2.3158 },
    { country: "BN", lat: 4.5353, lon: 114.7277 },
    { country: "BO", lat: -16.2902, lon: -63.5887 },
    { country: "BR", lat: -14.2350, lon: -51.9253 },
    { country: "BS", lat: 25.0343, lon: -77.3963 },
    { country: "BT", lat: 27.5142, lon: 90.4336 },
    { country: "BW", lat: -22.3285, lon: 24.6849 },
    { country: "BY", lat: 53.7098, lon: 27.9534 },
    { country: "BZ", lat: 17.1899, lon: -88.4976 },
    { country: "CA", lat: 56.1304, lon: -106.3468 },
    { country: "CD", lat: -4.0383, lon: 21.7587 },
    { country: "CF", lat: 6.6111, lon: 20.9394 },
    { country: "CG", lat: -0.2280, lon: 15.8277 },
    { country: "CH", lat: 46.8182, lon: 8.2275 },
    { country: "CI", lat: 7.5400, lon: -5.5471 },
    { country: "CL", lat: -35.6751, lon: -71.5430 },
    { country: "CM", lat: 7.3697, lon: 12.3547 },
    { country: "CN", lat: 35.8617, lon: 104.1954 },
    { country: "CO", lat: 4.5709, lon: -74.2973 },
    { country: "CR", lat: 9.7489, lon: -83.7534 },
    { country: "CU", lat: 21.5218, lon: -77.7812 },
    { country: "CV", lat: 16.5388, lon: -23.0418 },
    { country: "CY", lat: 35.1264, lon: 33.4299 },
    { country: "CZ", lat: 49.8175, lon: 15.4730 },
    { country: "DE", lat: 51.1657, lon: 10.4515 },
    { country: "DJ", lat: 11.8251, lon: 42.5903 },
    { country: "DK", lat: 56.2639, lon: 9.5018 },
    { country: "DM", lat: 15.4150, lon: -61.3710 },
    { country: "DO", lat: 18.7357, lon: -70.1627 },
    { country: "DZ", lat: 28.0339, lon: 1.6596 },
    { country: "EC", lat: -1.8312, lon: -78.1834 },
    { country: "EE", lat: 58.5953, lon: 25.0136 },
    { country: "EG", lat: 26.8206, lon: 30.8025 },
    { country: "ER", lat: 15.1794, lon: 39.7823 },
    { country: "ES", lat: 40.4637, lon: -3.7492 },
    { country: "ET", lat: 9.1450, lon: 40.4897 },
    { country: "FI", lat: 61.9241, lon: 25.7482 },
    { country: "FJ", lat: -17.7134, lon: 178.0650 },
    { country: "FM", lat: 7.4256, lon: 150.5508 },
    { country: "FR", lat: 46.2276, lon: 2.2137 },
    { country: "GA", lat: -0.8037, lon: 11.6094 },
    { country: "GD", lat: 12.1165, lon: -61.6790 },
    { country: "GE", lat: 42.3154, lon: 43.3569 },
    { country: "GH", lat: 7.9465, lon: -1.0232 },
    { country: "GM", lat: 13.4432, lon: -15.3101 },
    { country: "GN", lat: 9.9456, lon: -9.6966 },
    { country: "GQ", lat: 1.6508, lon: 10.2679 },
    { country: "GR", lat: 39.0742, lon: 21.8243 },
    { country: "GT", lat: 15.7835, lon: -90.2308 },
    { country: "GW", lat: 11.8037, lon: -15.1804 },
    { country: "GY", lat: 4.8604, lon: -58.9302 },
    { country: "HN", lat: 15.2000, lon: -86.2419 },
    { country: "HR", lat: 45.1000, lon: 15.2000 },
    { country: "HT", lat: 18.9712, lon: -72.2852 },
    { country: "HU", lat: 47.1625, lon: 19.5033 },
    { country: "ID", lat: -0.7893, lon: 113.9213 },
    { country: "IE", lat: 53.1424, lon: -7.6921 },
    { country: "IL", lat: 31.0461, lon: 34.8516 },
    { country: "IN", lat: 20.5937, lon: 78.9629 },
    { country: "IQ", lat: 33.2232, lon: 43.6793 },
    { country: "IR", lat: 32.4279, lon: 53.6880 },
    { country: "IS", lat: 64.9631, lon: -19.0208 },
    { country: "IT", lat: 41.8719, lon: 12.5674 },
    { country: "JM", lat: 18.1096, lon: -77.2975 },
    { country: "JO", lat: 31.2400, lon: 36.5100 },
    { country: "JP", lat: 36.2048, lon: 138.2529 },
    { country: "KE", lat: -0.0236, lon: 37.9062 },
    { country: "KG", lat: 41.2044, lon: 74.7661 },
    { country: "KH", lat: 12.5657, lon: 104.9910 },
    { country: "KI", lat: -3.3704, lon: -168.7340 },
    { country: "KM", lat: -11.8750, lon: 43.8722 },
    { country: "KN", lat: 17.3578, lon: -62.7830 },
    { country: "KP", lat: 40.3399, lon: 127.5101 },
    { country: "KR", lat: 35.9078, lon: 127.7669 },
    { country: "KW", lat: 29.3117, lon: 47.4818 },
    { country: "KZ", lat: 48.0196, lon: 66.9237 },
    { country: "LA", lat: 19.8563, lon: 102.4955 },
    { country: "LB", lat: 33.8547, lon: 35.8623 },
    { country: "LC", lat: 13.9094, lon: -60.9789 },
    { country: "LI", lat: 47.1660, lon: 9.5554 },
    { country: "LK", lat: 7.8731, lon: 80.7718 },
    { country: "LR", lat: 6.4281, lon: -9.4295 },
    { country: "LS", lat: -29.6100, lon: 28.2336 },
    { country: "LT", lat: 55.1694, lon: 23.8813 },
    { country: "LU", lat: 49.8153, lon: 6.1296 },
    { country: "LV", lat: 56.8796, lon: 24.6032 },
    { country: "LY", lat: 26.3351, lon: 17.2283 },
    { country: "MA", lat: 31.7917, lon: -7.0926 },
    { country: "MC", lat: 43.7384, lon: 7.4246 },
    { country: "MD", lat: 47.4116, lon: 28.3699 },
    { country: "ME", lat: 42.7087, lon: 19.3744 },
    { country: "MG", lat: -18.7669, lon: 46.8691 },
    { country: "MH", lat: 7.1315, lon: 171.1845 },
    { country: "MK", lat: 41.6086, lon: 21.7453 },
    { country: "ML", lat: 17.5707, lon: -3.9962 },
    { country: "MM", lat: 21.9162, lon: 95.9560 },
    { country: "MN", lat: 46.8625, lon: 103.8467 },
    { country: "MR", lat: 21.0079, lon: -10.9408 },
    { country: "MT", lat: 35.9375, lon: 14.3754 },
    { country: "MU", lat: -20.3484, lon: 57.5522 },
    { country: "MV", lat: 3.2028, lon: 73.2207 },
    { country: "MW", lat: -13.2543, lon: 34.3015 },
    { country: "MX", lat: 23.6345, lon: -102.5528 },
    { country: "MY", lat: 4.2105, lon: 101.9758 },
    { country: "MZ", lat: -18.6657, lon: 35.5296 },
    { country: "NA", lat: -22.9576, lon: 18.4904 },
    { country: "NE", lat: 17.6078, lon: 8.0817 },
    { country: "NG", lat: 9.0820, lon: 8.6753 },
    { country: "NI", lat: 12.8654, lon: -85.2072 },
    { country: "NL", lat: 52.1326, lon: 5.2913 },
    { country: "NO", lat: 60.4720, lon: 8.4689 },
    { country: "NP", lat: 28.3949, lon: 84.1240 },
    { country: "NR", lat: -0.5228, lon: 166.9315 },
    { country: "NZ", lat: -40.9006, lon: 174.8860 },
    { country: "OM", lat: 21.5126, lon: 55.9233 },
    { country: "PA", lat: 8.5380, lon: -80.7821 },
    { country: "PE", lat: -9.1900, lon: -75.0152 },
    { country: "PG", lat: -6.3149, lon: 143.9555 },
    { country: "PH", lat: 12.8797, lon: 121.7740 },
    { country: "PK", lat: 30.3753, lon: 69.3451 },
    { country: "PL", lat: 51.9194, lon: 19.1451 },
    { country: "PT", lat: 39.3999, lon: -8.2245 },
    { country: "PW", lat: 7.5150, lon: 134.5825 },
    { country: "PY", lat: -23.4425, lon: -58.4438 },
    { country: "QA", lat: 25.3548, lon: 51.1839 },
    { country: "RO", lat: 45.9432, lon: 24.9668 },
    { country: "RS", lat: 44.0165, lon: 21.0059 },
    { country: "RU", lat: 61.5240, lon: 105.3188 },
    { country: "RW", lat: -1.9403, lon: 29.8739 },
    { country: "SA", lat: 23.8859, lon: 45.0792 },
    { country: "SB", lat: -9.6457, lon: 160.1562 },
    { country: "SC", lat: -4.6796, lon: 55.4920 },
    { country: "SD", lat: 12.8628, lon: 30.2176 },
    { country: "SE", lat: 60.1282, lon: 18.6435 },
    { country: "SG", lat: 1.3521, lon: 103.8198 },
    { country: "SI", lat: 46.1512, lon: 14.9955 },
    { country: "SK", lat: 48.6690, lon: 19.6990 },
    { country: "SL", lat: 8.4606, lon: -11.7799 },
    { country: "SM", lat: 43.9424, lon: 12.4578 },
    { country: "SN", lat: 14.4974, lon: -14.4524 },
    { country: "SO", lat: 5.1521, lon: 46.1996 },
    { country: "SR", lat: 3.9193, lon: -56.0278 },
    { country: "SS", lat: 6.8770, lon: 31.3070 },
    { country: "ST", lat: 0.1864, lon: 6.6131 },
    { country: "SV", lat: 13.7942, lon: -88.8965 },
    { country: "SY", lat: 34.8021, lon: 38.9968 },
    { country: "SZ", lat: -26.5225, lon: 31.4659 },
    { country: "TD", lat: 15.4542, lon: 18.7322 },
    { country: "TG", lat: 8.6195, lon: 0.8248 },
    { country: "TH", lat: 15.8700, lon: 100.9925 },
    { country: "TJ", lat: 38.8610, lon: 71.2761 },
    { country: "TL", lat: -8.8742, lon: 125.7275 },
    { country: "TM", lat: 38.9697, lon: 59.5563 },
    { country: "TN", lat: 33.8869, lon: 9.5375 },
    { country: "TO", lat: -21.1790, lon: -175.1982 },
    { country: "TR", lat: 38.9637, lon: 35.2433 },
    { country: "TT", lat: 10.6918, lon: -61.2225 },
    { country: "TV", lat: -7.1095, lon: 177.6493 },
    { country: "TW", lat: 23.6978, lon: 120.9605 },
    { country: "TZ", lat: -6.3690, lon: 34.8888 },
    { country: "UA", lat: 48.3794, lon: 31.1656 },
    { country: "UG", lat: 1.3733, lon: 32.2903 },
    { country: "UK", lat: 55.3781, lon: -3.4360 },
    { country: "US", lat: 37.0902, lon: -95.7129 },
    { country: "UY", lat: -32.5228, lon: -55.7658 },
    { country: "UZ", lat: 41.3775, lon: 64.5853 },
    { country: "VA", lat: 41.9025, lon: 12.4533},
    { country: "VC", lat: 12.9843, lon: -61.2872 },
    { country: "VE", lat: 6.4238, lon: -66.5897 },
    { country: "VN", lat: 14.0583, lon: 108.2772 },
    { country: "VU", lat: -15.3767, lon: 166.9592 },
    { country: "WS", lat: -13.7590, lon: -172.1046 },
    { country: "YE", lat: 15.5527, lon: 48.5164 },
    { country: "ZA", lat: -30.5595, lon: 22.9375 },
    { country: "ZM", lat: -13.1339, lon: 27.8493 },
    { country: "ZW", lat: -19.0154, lon: 29.1549 },
    { country: "Global", lat: 39.8283, lon: -98.5795 }
  ];

const LOCATION_CACHE_LIMIT = 50000;
const channelLocationCache = createLRU(LOCATION_CACHE_LIMIT);

function resolveChannelLocation(channelName, m3uCountry) {
  const safeName = String(channelName || "");
  const safeCountry = String(m3uCountry || "").toUpperCase() || "GLOBAL";
  const cacheKey = `${safeName}|${safeCountry}`;

  const cached = channelLocationCache.get(cacheKey);
  if (cached) return cached;

  const nameLower = safeName.toLowerCase();
  const uppercaseCountry = safeCountry || "GLOBAL";

  let hash = 0;
  for (let i = 0; i < safeName.length; i++) {
    hash = (hash << 5) - hash + safeName.charCodeAt(i);
    hash |= 0;
  }
  const jitterLat = ((Math.abs(hash) % 100) / 100 - 0.5) * 0.1;
  const jitterLon = (((Math.abs(hash) >> 8) % 100) / 100 - 0.5) * 0.1;

  for (const city of regionalCities) {
    if (city.keys.some(k => nameLower.includes(k))) {
      const result = { lat: city.lat + jitterLat, lon: city.lon + jitterLon, country: city.country };
      channelLocationCache.set(cacheKey, result);
      return result;
    }
  }

  if (uppercaseCountry !== "GLOBAL" && uppercaseCountry !== "UN" && countryCoords[uppercaseCountry]) {
    const coords = countryCoords[uppercaseCountry];
    const result = { lat: coords.lat + jitterLat, lon: coords.lon + jitterLon, country: uppercaseCountry };
    channelLocationCache.set(cacheKey, result);
    return result;
  }

  const index = Math.abs(hash) % landCentroids.length;
  const chosenCentroid = landCentroids[index];
  const result = {
    lat: chosenCentroid.lat + jitterLat,
    lon: chosenCentroid.lon + jitterLon,
    country: uppercaseCountry === "GLOBAL" ? chosenCentroid.country : uppercaseCountry
  };
  channelLocationCache.set(cacheKey, result);
  return result;
}

const STREAM_CACHE_TTL = Number(process.env.STREAM_CACHE_TTL_MS) || 30 * 60 * 1000; // 30 minutes default
const M3U_CACHE_TTL = Number(process.env.M3U_CACHE_TTL_MS) || 6 * 60 * 60 * 1000; // 6 hours default (lists change infrequently)
let streamCache = null;
let streamCacheExpires = 0;
let streamBuildPromise = null;

// Per-URL M3U fetch cache and failure/backoff tracking (LRU to bound memory)
const m3uFetchCache = createLRU(1000); // store recent 1000 source responses
const m3uFetchInProgress = new Map();
const sourceFailureCounts = new Map(); // url -> failure count
const sourceFailedUntil = new Map(); // url -> timestamp (ms) until which we skip attempts

async function mapWithConcurrency(items, limit, worker) {
  const output = new Array(items.length);
  let next = 0;

  async function run() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      output[index] = await worker(items[index]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      run
    )
  );

  return output;
}


// Network fetcher that downloads an M3U and updates caches. Returns data string.
function fetchAndCacheM3U(urlStr) {
  return new Promise((resolve) => {
    try {
      const client = urlStr.startsWith("https") ? https : http;
      const agent = urlStr.startsWith("https") ? HTTPS_AGENT : HTTP_AGENT;

      const MAX_BYTES = 200 * 1024; // 200KB cap per M3U to avoid huge downloads
      const TIMEOUT_MS = 6000;
      let bytes = 0;

      const req = client.get(urlStr, {
        headers: { "User-Agent": "Mozilla/5.0 Satellite-Router/1.0" },
        timeout: TIMEOUT_MS,
        agent
      }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          const failures = (sourceFailureCounts.get(urlStr) || 0) + 1;
          sourceFailureCounts.set(urlStr, failures);
          sourceFailedUntil.set(urlStr, Date.now() + Math.min(60_000 * failures, 15 * 60 * 1000));
          return resolve("");
        }

        let data = "";
        res.setEncoding("utf8");

        res.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) {
            try { req.destroy(); } catch (e) {}
            return resolve("");
          }
          data += chunk;
        });

        res.on("end", () => {
          // success: clear failure counters and cache result
          sourceFailureCounts.delete(urlStr);
          sourceFailedUntil.delete(urlStr);

          const expiresAt = Date.now() + M3U_CACHE_TTL;
          try { m3uFetchCache.set(urlStr, { data, expiresAt }); } catch (e) {}
          resolve(data);
        });

        res.on("error", () => {
          const failures = (sourceFailureCounts.get(urlStr) || 0) + 1;
          sourceFailureCounts.set(urlStr, failures);
          sourceFailedUntil.set(urlStr, Date.now() + Math.min(60_000 * failures, 15 * 60 * 1000));
          resolve("");
        });
      });

      req.setTimeout(TIMEOUT_MS, () => {
        try { req.destroy(); } catch (e) {}
        const failures = (sourceFailureCounts.get(urlStr) || 0) + 1;
        sourceFailureCounts.set(urlStr, failures);
        sourceFailedUntil.set(urlStr, Date.now() + Math.min(60_000 * failures, 15 * 60 * 1000));
        resolve("");
      });

      req.on("error", () => {
        const failures = (sourceFailureCounts.get(urlStr) || 0) + 1;
        sourceFailureCounts.set(urlStr, failures);
        sourceFailedUntil.set(urlStr, Date.now() + Math.min(60_000 * failures, 15 * 60 * 1000));
        resolve("");
      });
    } catch (e) {
      resolve("");
    }
  });
}

function downloadM3U(urlStr) {
  return new Promise((resolve) => {
    try {
      const now = Date.now();
      // return cached data if still valid
      const cached = m3uFetchCache.get(urlStr);
      if (cached && cached.expiresAt > now) return resolve(cached.data);

      // If we have an expired cached value, serve stale immediately and refresh in background
      if (cached && cached.expiresAt <= now) {
        if (!m3uFetchInProgress.has(urlStr)) {
          const p = fetchAndCacheM3U(urlStr).finally(() => m3uFetchInProgress.delete(urlStr));
          m3uFetchInProgress.set(urlStr, p);
        }
        return resolve(cached.data);
      }

      // if source recently failed, skip attempts until backoff expires
      const failedUntil = sourceFailedUntil.get(urlStr);
      if (failedUntil && failedUntil > now) return resolve("");

      // no cached data - fetch now (dedupe with in-progress map)
      if (m3uFetchInProgress.has(urlStr)) {
        m3uFetchInProgress.get(urlStr).then((d) => resolve(d));
        return;
      }

      const fetchPromise = fetchAndCacheM3U(urlStr);
      m3uFetchInProgress.set(urlStr, fetchPromise);
      fetchPromise.finally(() => m3uFetchInProgress.delete(urlStr)).then((data) => resolve(data));
    } catch (e) {
      resolve("");
    }
  });
}

// Precompiled regexes and a small, fast FNV-1a 32-bit hasher used to create short stable ids
const _m3uLogoRegex = /tvg-logo="([^"]+)"/;
const _m3uCountryRegex = /tvg-country="([^"]+)"/;
const _extVlcOptRegex = /#EXTVLCOPT:http-(user-agent|referrer)=(.*)/i;
const _urlLineRegex = /^https?:\/\//i;

function _fnv1a32hex(str) {
  // FNV-1a 32-bit
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function parseM3U(data, category) {
  const list = [];
  if (!data) return list;

  const lines = data.split('\n');
  let currentName = null;
  let currentLogo = '';
  let currentCountry = '';
  let currentHeaders = null;
  let count = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      currentName = '';
      currentLogo = '';
      currentCountry = '';
      currentHeaders = null;

      const commaIndex = line.lastIndexOf(',');
      if (commaIndex !== -1) currentName = line.substring(commaIndex + 1).trim();

      const logoMatch = _m3uLogoRegex.exec(line);
      if (logoMatch) currentLogo = logoMatch[1];

      const countryMatch = _m3uCountryRegex.exec(line);
      if (countryMatch) currentCountry = countryMatch[1].toUpperCase();

    } else if (line.startsWith('#EXTVLCOPT:')) {
      if (currentName) {
        const optMatch = _extVlcOptRegex.exec(line);
        if (optMatch) {
          const key = optMatch[1].toLowerCase();
          const value = optMatch[2].trim();
          if (!currentHeaders) currentHeaders = {};
          if (key === 'user-agent') currentHeaders['User-Agent'] = value;
          else if (key === 'referrer') currentHeaders['Referer'] = value;
        }
      }

    } else if (_urlLineRegex.test(line) && currentName) {
      if (line.includes('.m3u8')) {
        const resolved = resolveChannelLocation(currentName, currentCountry);
        const id = `v-dyn-${category}-${count++}-${_fnv1a32hex(line).substring(0, 8)}`;

        const channelObj = {
          id,
          name: currentName,
          url: line,
          category: category,
          country: resolved.country,
          logo: currentLogo || "https://images.unsplash.com/photo-1585829365294-fa8c63327f31?auto=format&fit=crop&w=120&h=120&q=80",
          status: 'online',
          lat: resolved.lat,
          lon: resolved.lon
        };

        if (currentHeaders && Object.keys(currentHeaders).length) channelObj.headers = currentHeaders;
        list.push(channelObj);
      }

      // reset
      currentName = null;
      currentLogo = '';
      currentCountry = '';
      currentHeaders = null;
    }
  }

  return list;
}


// Full static list from server.ts (High-priority stable streams)
const staticStreams = [
  // --- SPORTS (Category: sports, Country: Global/Specific) ---
    {
    id: "sports-fussball-tv",
    name: "Fussball.TV (Germany)",
    url: "https://cp11.adabmedia.com/hls2/sport.m3u8?nocache=1782057214460",
    category: "sports",
    category: "world cup",
    country: "DE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/6/61/Sportdigital_Fu%C3%9Fball_stacked.svg/revision/latest?cb=20240715195802",
    status: "online",
    lat: 48.1351, // Munich, Germany
    lon: 11.5820,
  },
  {
    id: "country-us-crunchyroll",
    name: "Crunchyroll US",
    url: "https://aka-live1050.delivery.roku.com/cdd53068-81e9-4898-999d-7f4f6d0b28ad/t2-origin/out/v1/live.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/08/Crunchyroll_Logo.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-animexhidive",
    name: "Anime X Hidive",
    url: "https://wurlrainbowmedia.global.transmit.live/hls/68c497de18e2a74e37774fb3/v1/amc_anime_x_hidive_1/lg_us/latest/main/hls/playlist.m3u8",
    category: "country",
    country: "US",
    logo: "https://cdn.cookielaw.org/logos/9ba987d0-417d-4455-ab02-764b3dc7f03e/01905b7a-3996-73c3-a7b6-1b4cedb97d6d/f62c8641-1f86-4368-b917-1f6693841a1b/HIDIVELogoPNG.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  { 
    id: "sports-caze-tv", 
    name: "Caze TV (Brazil Streaming)", 
    url: "https://dfr80qz435crc.cloudfront.net/MNOP/Amagi/Caze/Caze_TV_BR/Caze_TV.m3u8", 
    isEmbed: false,
    category: "sports", 
    category: "world cup",
    country: "BR", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/e9/CazeTV2022.svg/revision/latest?cb=20250319222352", 
    status: "online", 
    lat: -14.2350,
    lon: -51.9253,
  },
  {
    id: "country-us-disneyjr",
    name: "Disney Jr. US",
    url: "https://s2.bufaloweb.com/bufalo21/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/48/DisneyJr3Dver.png/revision/latest?cb=20240601030018",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "sports-us-telemundo2",
    name: "Telemundo Sports",
    url: "https://nbculocallive.akamaized.net/hls/live/2037499/puertorico/stream1/master.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-bein-fr",
    name: "Bein Sports 1 France",
    url: "https://ua102.online24.pm:8443/1101/video.m3u8?token=350B326FB34F4B8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-antenasport",
    name: "Antena Sport",
    url: "https://stream1.antenaplay.ro/as/asrolive1/playlist.m3u8",
    category: "sports",
    category: "world cup",
    country: "IT",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/35/Antena_2022.svg/revision/latest?cb=20230131220040",
    status: "online",
    lat: 41.8719, // Rome, Italy
    lon: 12.5674,
  },
  {
    id: "news-kctv",
    name: "KCTV North Korea",
    url: "https://live.koryocdn.org/kctv/index.m3u8",
    category: "news",
    country: "KP",
    logo: "https://upload.wikimedia.org/wikipedia/commons/2/26/Logo_of_the_Korean_Central_Television.svg?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=original",
    status: "online",
    lat: 39.019,
    lon: 125.738,
  },
  {
    id: "sports-tyc-sports",
    name: "TYC Sports (Argentina)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/8631.m3u8",
    category: "sports",
    category: "world cup",
    country: "AR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcScKJf0nmlb78uuc6GWqRj2GARu9CxqRKvksb5q9VuA9Q&s",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id: "sports-toffee-tv",
    name: "Toffee TV (Bangladesh)",
    url: "https://s2.bufaloweb.com/bufalo9/tracks-v4a1/mono.ts.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://play-lh.googleusercontent.com/UqkSOn7d1WntmCHXSTJcpOr2b_cnR27YGoYB36JOwDgn-TQv5fzteiPZfDmTQHTWOOg4B2YB1DMSTCH80O_KXdM",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "sports-dsports-2",
    name: "DSports 2 HD (Argentina)",
    url: "https://s2.bufaloweb.com/bufalo9/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "AR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/8/83/DSports2.png?_=20221114223109",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id: "sports-us-telemundo1",
    name: "Telemundo EN VIVO HD",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/144.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo2",
    name: "Telemundo EN VIVO HD (Server 2)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/143.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo3",
    name: "Telemundo EN VIVO HD (Server 3)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/27.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo4",
    name: "Telemundo EN VIVO HD (Server 4)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/77.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo5",
    name: "Telemundo EN VIVO HD (Server 5)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/74.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo6",
    name: "Telemundo EN VIVO HD (Server 6)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/70.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-us-telemundo7",
    name: "Telemundo EN VIVO HD (Server 7)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/41.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-uzbekistan-sport",
    name: "Sport Uzbekistan",
    url: "https://stream9.itv.uz/t/EbO9UWuxHhEUHe_q9Bj_0Q/e/1759836672/1004/tracks-v1a1/timeshift_rel-74.m3u8",
    category: "sports",
    category: "world cup",
    country: "UZ",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/O%27zbekistan-sport.png/500px-O%27zbekistan-sport.png",
    status: "online",
    lat: 41.2646, // Tashkent, Uzbekistan
    lon: 69.2150,
  },
  {
    id: "sports-fussball-tv2",
    name: "Fussball.TV 2 (Germany)",
    url: "https://ayassport.776740.ir.cdn.ir/hls2/rasf1.m3u8",
    category: "sports",
    category: "world cup",
    country: "DE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/6/61/Sportdigital_Fu%C3%9Fball_stacked.svg/revision/latest?cb=20240715195802",
    status: "online",
    lat: 48.1351, // Munich, Germany
    lon: 11.5820,
  },
  {
    id: "sports-fussball-tv3",
    name: "Fussball.TV 3 (Germany)",
    url: "https://edge22.776740.ir.cdn.ir/hls2/rasf1.m3u8",
    category: "sports",
    category: "world cup",
    country: "DE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/6/61/Sportdigital_Fu%C3%9Fball_stacked.svg/revision/latest?cb=20240715195802",
    status: "online",
    lat: 48.1351, // Munich, Germany
    lon: 11.5820,
  },
  {
    id: "sports-winsport-plus",
    name: "Winsport Plus (Colombia)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/126.m3u8",
    category: "sports",
    category: "world cup",
    country: "CO",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Win_Sports%2B_logo.svg/3840px-Win_Sports%2B_logo.svg.png",
    status: "online",
    lat: 4.5709, // Colombia
    lon: -74.2973, 
  },
  { 
    id: "newss-sabc-tv", 
    name: "SABC News (South Africa Streaming)", 
    url: "https://sabconetanw.cdn.mangomolo.com/news/smil:news.stream.smil/chunklist_b250000_t64MjQwcA==.m3u8", 
    isEmbed: false, // Set to false since this is a direct .mpd stream manifest link, not an iframe embed page
    category: "news", 
    country: "ZA", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/2d/Snapshot_314.PNG/revision/latest?cb=20230710211237", 
    status: "online", 
    lat: -30.5595,
    lon: 22.9375,
  },
  {
    id:"sports-fubotv-sports",
    name: "Fubo Sports Network",
    url: "https://live-manifest.production-public.tubi.io/live/d8c035df-1076-4aa6-8628-da2ec80781f9/playlist.m3u8", // High quality, stable Fubo Sports Network stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1e/2023-fubotv-new-logo-design-2-520x321.png/revision/latest?cb=20230519120710",
    status: "online",
    lat: 40.7128, // New York City, US (FuboTV HQ)
    lon: -74.0060,
  },
  {
    id:"sports-fubotv-backup",
    name: "Fubo Sports Network",
    url: "https://ad993ce7.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEdfRnVib1Nwb3J0c05ldHdvcmtfSExT/playlist.m3u8", // High quality, stable Fubo Sports Network stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1e/2023-fubotv-new-logo-design-2-520x321.png/revision/latest?cb=20230519120710",
    status: "online",
    lat: 40.7128, // New York City, US (FuboTV HQ)
    lon: -74.0060,
  },
  {
    id: "sports-winsport-1",
    name: "Winsport 1 (Colombia)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/125.m3u8",
    category: "sports",
    category: "world cup",
    country: "CO",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Win_Sports%2B_logo.svg/3840px-Win_Sports%2B_logo.svg.png",
    status: "online",
    lat: 4.5709, // Colombia
    lon: -74.2973, 
  },
  {
    id: "sports-claro-sports",
    name: "Claro Sports (Argentina)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/103.m3u8",
    category: "sports",
    category: "world cup",
    country: "AR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/3/30/Claro_Sports_logo.svg",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id: "sports-bein-2fr",
    name: "Bein Sports 2 France",
    url: "https://ua102.online24.pm:8443/1102/video.m3u8?token=350B326FB34F4B8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-bein-3fr",
    name: "Bein Sports 3 France",
    url: "https://ua102.online24.pm:8443/1103/video.m3u8?token=350B326FB34F4B8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-bein-3fr2",
    name: "Bein Sports 3 France (Server 2)",
    url: "https://andro.226503.xyz/checklist/androstreamlivebs3.m3u8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id:"sports-idman-sports",
    name: "IDMAN TV Sports (TR)",
    url: "https://str2.yodacdn.net/idman_300_to_small/tracks-v1a1/mono.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://yt3.googleusercontent.com/jPsNob9LaIKnHFKFIbdZg2lhBYSmMFZedjVfsrdebkny2a_nLuqYFlhHBAUtWttUBKhXSthDJQ=s900-c-k-c0x00ffffff-no-rj",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id:"sports-mashun-sports",
    name: "Mashun Sports",
    url: "https://andro.226503.xyz/checklist/androstreamlivebs1.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT67eUWpdx84zCtzVQJQ4XlpJDZZYIco3gAgRn8ye0L1A&s",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id:"sports-mashun-sports2",
    name: "Mashun Sports (Server 2)",
    url: "https://andro.evrenesoglu57.click/checklist/receptestt.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT67eUWpdx84zCtzVQJQ4XlpJDZZYIco3gAgRn8ye0L1A&s",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id:"sports-mashun-sports3",
    name: "Mashun Sports (Server 3)",
    url: "https://andro.226503.xyz/checklist/androstreamlivebiraz1.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT67eUWpdx84zCtzVQJQ4XlpJDZZYIco3gAgRn8ye0L1A&s",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "sports-univision-deportes",
    name: "Univision Deportes (Mexico)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/156.m3u8",
    category: "sports",
    category: "world cup",
    country: "MX",
    logo: "https://upload.wikimedia.org/wikipedia/commons/a/af/Logo_Univision_2019.svg",
    status: "online",
    lat: 19.4326, // Mexico City, Mexico
    lon: -99.1332,
  },
  {
    id: "sports-tivibu-sport",
    name: "Tivibu Sport (Turkey)",
    url: "https://andro.226503.xyz/checklist/androstreamlivets.m3u8",
    category: "sports",
    country: "TR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSoiHI0OubO9qYKteWxTm1Tjs9V0hiEJjSN4PL9ngFvIQ&s",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-tivibu-sport1",
    name: "Tivibu Sport 1 (Turkey)",
    url: "https://andro.226503.xyz/checklist/androstreamlivets1.m3u8",
    category: "sports",
    country: "TR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSoiHI0OubO9qYKteWxTm1Tjs9V0hiEJjSN4PL9ngFvIQ&s",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-tivibu-sport2",
    name: "Tivibu Sport 2 (Turkey)",
    url: "https://andro.226503.xyz/checklist/androstreamlivets2.m3u8",
    category: "sports",
    country: "TR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSoiHI0OubO9qYKteWxTm1Tjs9V0hiEJjSN4PL9ngFvIQ&s",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-smart-sport1",
    name: "Smart Sport 1 (Turkey)",
    url: "https://andro.226503.xyz/checklist/androstreamlivesm1.m3u8",
    category: "sports",
    country: "TR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRXbOrKM6rU1xQCzGe_ZfaJ_WWstdJR5Y7nYBgU0JGSew&s",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-smart-sport2",
    name: "Smart Sport 2 (Turkey)",
    url: "https://andro.226503.xyz/checklist/androstreamlivesm2.m3u8",
    category: "sports",
    country: "TR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRXbOrKM6rU1xQCzGe_ZfaJ_WWstdJR5Y7nYBgU0JGSew&s",
    status: "online",
    lat: 39.9334, // Ankara, Turkeye
    lon: 32.8597,
  },
  {
    id: "sports-eurosport-1-hd",
    name: "EuroSport 1 HD (France)",
    url: "https://andro.226503.xyz/checklist/androstreamlivees1.m3u8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://cdn.broadbandtvnews.com/wp-content/uploads/2015/11/14120518/Eurosport-1-HD.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-eurosport-2-hd",
    name: "EuroSport 2 HD (France)",
    url: "https://andro.226503.xyz/checklist/androstreamlivees2.m3u8",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://cdn.broadbandtvnews.com/wp-content/uploads/2015/11/14120518/Eurosport-1-HD.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-persiana-sports1",
    name: "Persiana Sports Iran",
    url: "https://edge22.776740.ir.cdn.ir/hls2/persiana.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQGKhHOZXco9N2WZOzCDhYfwOjZ8bjF3j255oe8SaCAxGHEDUgFRGzglC-4&s=10",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-persiana-sports2",
    name: "Persiana Sports Iran (Server 2)",
    url: "https://cp11.adabmedia.com/hls2/persiana.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQGKhHOZXco9N2WZOzCDhYfwOjZ8bjF3j255oe8SaCAxGHEDUgFRGzglC-4&s=10",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-persiana-sports3",
    name: "Persiana Sports Iran (Server 3)",
    url: "https://ayassport.776740.ir.cdn.ir/hls2/persiana.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQGKhHOZXco9N2WZOzCDhYfwOjZ8bjF3j255oe8SaCAxGHEDUgFRGzglC-4&s=10",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-syria",
    name: "Syria Sports",
    url: "https://pub-f2987c4fc9d2450191dfee2ee8dc9f51.r2.dev/en/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "SY",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSYUuBEtXlnSF3eSj9ampkYe5NwYPz6w0aly9BO8XxPAcYLsh1bas_YjWE&s=10",
    status: "online",
    lat: 34.8021, // Syria Location
    lon: 38.9968,
  },
  {
    id: "sports-bein-iran",
    name: "Bein Sports Iran",
    url: "https://edge22.776740.ir.cdn.ir/hls2/sport.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-bein-iranbackup2",
    name: "Bein Sports Iran Server 2",
    url: "https://edge22.776740.ir.cdn.ir/hls2/bein1.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-bein-iran3",
    name: "Bein Sports Iran Server 3",
    url: "https://cp11.adabmedia.com/hls2/sport.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-bein-iran4",
    name: "Bein Sports Iran Server 4",
    url: "https://cp11.adabmedia.com/hls2/bein1.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-bein-iran5",
    name: "Bein Sports Iran Server 5",
    url: "https://biostartvworld.pages.dev/api/bein-sports-fifa.m3u8?key=aHR0cHM6Ly9jcDExLmFkYWJtZWRpYS5jb20vaGxzMi9zcG9ydC5tM3U4P25vY2FjaGU9MTc4MjA1NzIxNDQ2MA",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-bein-turkey",
    name: "Bein Sports Turkey",
    url: "https://ua.online24.pm/play/1103/350B326FB34F4B8/video.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-bein-serbia",
    name: "Bein Sports Serbia",
    url: "https://ua.online24.pm/play/1101/350B326FB34F4B8/video.m3u8",
    category: "sports",
    category: "world cup",
    country: "RS",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 44.0000,
    lon: 21.0000,
  },
  {
    id: "sports-somoy-tv",
    name: "Somoy TV (Bangladesh)",
    url: "https://live.thebosstv.com:30443/dwlive/Somoy-TV/chunks.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://upload.wikimedia.org/wikipedia/en/thumb/c/c4/SOMOY_TV_Logo.svg/500px-SOMOY_TV_Logo.svg.png",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "sports-somoy-tv2",
    name: "Somoy TV 2 (Bangladesh)",
    url: "https://live.thebosstv.com:30443/dwlive/Somoy-TV/playlist.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://upload.wikimedia.org/wikipedia/en/thumb/c/c4/SOMOY_TV_Logo.svg/500px-SOMOY_TV_Logo.svg.png",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "country-us-disneyjr2",
    name: "Disney Jr. US (Server 2)",
    url: "https://s2.bufaloweb.com/bufalo19/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/48/DisneyJr3Dver.png/revision/latest?cb=20240601030018",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-disneychannel",
    name: "Disney Channel US",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/96.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/48/DisneyJr3Dver.png/revision/latest?cb=20240601030018",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-disneychannel2",
    name: "Disney Channel (Server 2) US",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/96.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/48/DisneyJr3Dver.png/revision/latest?cb=20240601030018",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-doraemon-tv",
    name: "Doraemon TV (JP)",
    url: "https://live20.bozztv.com/giatvplayout7/giatv-209902/tracks-v1a1/mono.ts.m3u8",
    category: "country",
    country: "JP",
    logo: "https://static.wikia.nocookie.net/doraemon/images/a/a8/25th_Anniversary_TV_Doraemon.png/revision/latest/scale-to-width-down/250?cb=20250426060044&path-prefix=en",
    status: "online",
    lat: 35.6762, // Tokyo, Japan
    lon: 139.6503,
  },
  {
    id: "country-tomjerry-tv",
    name: "Tom & Jerry TV (US)",
    url: "https://live20.bozztv.com/giatvplayout7/giatv-208314/tracks-v1a1/mono.ts.m3u8",
    category: "country",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTgxjLjye0xMLHTl1tkQPUeINHl25uXulelOhsI8a98pQ&s",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-cartoon-network",
    name: "Cartoon Network (US)",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=cartoon_network_hd&e=.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/1280px-Cartoon_Network_2010_logo.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-cartoon-network2",
    name: "Cartoon Network 2 (US)",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=cartoon_network_sd&e=.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/1280px-Cartoon_Network_2010_logo.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-natgeo",
    name: "Nat Geo (US)",
    url: "https://s2.bufaloweb.com/bufalo29/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://www.greyboxcreative.com/wp-content/uploads/2020/01/National-Geographic-logo.jpg",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-nickelodeon",
    name: "Nickelodeon (US)",
    url: "https://s2.bufaloweb.com/bufalo20/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nickelodeon_2023_logo_%28outline%29.svg/1280px-Nickelodeon_2023_logo_%28outline%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-nickelodeonjr",
    name: "Nickelodeon JR (US)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/90.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nickelodeon_2023_logo_%28outline%29.svg/1280px-Nickelodeon_2023_logo_%28outline%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-hbofamily",
    name: "HBO Family (US)",
    url: "https://s2.bufaloweb.com/bufalo16/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/2f/HBO_Family_first_logo.svg/revision/latest?cb=20250815122740",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-discoverykids",
    name: "Discovery Kids (US)",
    url: "https://s2.bufaloweb.com/bufalo24/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSjvctsx0V1-vupQ4HYFdGRTkwt08cAhOKr5I0CthspRw&s",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-discoverykids2",
    name: "Discovery Kids 2 (US)",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=discovery_kids&e=.m3u8",
    category: "country",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSjvctsx0V1-vupQ4HYFdGRTkwt08cAhOKr5I0CthspRw&s",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-hbofamily",
    name: "HBO (US)",
    url: "https://s2.bufaloweb.com/bufalo15/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/2f/HBO_Family_first_logo.svg/revision/latest?cb=20250815122740",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-history",
    name: "History (US)",
    url: "https://s2.bufaloweb.com/bufalo26/index.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/f/f5/History_Logo.svg",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "sports-mono-max1",
    name: "MonoMax TV (Thailand)",
    url: "https://love.jco5sjujta.workers.dev:443/lx-origin/th-monomax01_720/chunks.m3u8",
    category: "sports",
    category: "world cup",
    country: "TH",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/35/MonomaxSportsTV-logo.png/revision/latest?cb=20260611164039",
    status: "unstable",
    lat: 15.8700, // Thailand
    lon: 100.9925,
  },
  {
    id: "sports-tsports",
    name: "T Sports (Bangladesh)",
    url: "https://biostartvworld.pages.dev/api/t-sports.m3u8?key=aHR0cHM6Ly90di5ocmR2eS5kcGRucy5vcmcvc3RyZWFtL2hscy9jaDAxLm0zdTg",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://tvassets.roarzone.net/images/102.png",
    status: "online",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "sports-turkmenistan",
    name: "Turkmenistan Sports",
    url: "https://alpha.tv.online.tm/legacyhls/ch004_720/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "TM",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/be/Turkmenistan_Sport.png/revision/latest?cb=20211225160814",
    status: "online",
    lat: 38.9697, // Ashgabat, Turkmenistan
    lon: 58.3794,
  },
  {
    id: "sports-turkmenistan-alt",
    name: "Turkmenistan Sports Backup",
    url: "https://alpha.tv.online.tm/hls/ch004.m3u8",
    category: "sports",
    category: "world cup",
    country: "TM",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/be/Turkmenistan_Sport.png/revision/latest?cb=20211225160814",
    status: "online",
    lat: 38.9697, // Ashgabat, Turkmenistan
    lon: 58.3794,
  },
  {
    id: "sports-mtv-backup",
    name: "MTV 3 (Finland Backup)",
    url: "https://live-fi.tvkaista.net/mtv3/live.m3u8",
    category: "sports",
    category: "world cup",
    country: "FI",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f6/MTV3_Logo_2022.svg/330px-MTV3_Logo_2022.svg.png",
    status: "online",
    lat: 60.1699, // Helsinki, Finland
    lon: 24.9384,
  },
  {
    id: "sports-bein-frbackup",
    name: "Bein Sports 1 France (Server 2)",
    url: "https://biostartvworld.pages.dev/api/bein-sports.m3u8?key=aHR0cHM6Ly8xbnlhbGVyLnN0cmVhbWhvc3RpbmdjZG4udG9wL3N0cmVhbS8yMy9pbmRleC5tM3U4",
    category: "sports",
    category: "world cup",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-wc-26",
    name: "WC 26 Caze TV High Quality",
    url: "https://biostartvworld.pages.dev/api/fifa-world-cup-2026.m3u8?key=aHR0cHM6Ly9kZnI4MHF6NDM1Y3JjLmNsb3VkZnJvbnQubmV0L01OT1AvQW1hZ2kvQ2F6ZS9DYXplX1RWX0JSLzEwODBwLXZ0dC9pbmRleC5tM3U4",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTyVpt98pKn91BVoSdP5DFhMnLDtVzeRIXOmgVOJ3obgw&s",
    status: "online",
    lat: 38.9072, // Washington, D.C., USA
    lon: -77.0369,
  },
  {
    id: "sports-mtv-3",
    name: "MTV 3 (Finland)",
    url: "https://www.tvkaista.org/mtv3/suora",
    category: "sports",
    category: "world cup",
    country: "FI",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f6/MTV3_Logo_2022.svg/330px-MTV3_Logo_2022.svg.png",
    status: "online",
    lat: 60.1699, // Helsinki, Finland
    lon: 24.9384,
  },
  {
    id: "sports-t-sport",
    name: "T Sports Server 2 (Bangladesh)",
    url: "https://live-aburayhan1106.telewebion.ir/ek/sport1/live/1080p/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "BD",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT67eUWpdx84zCtzVQJQ4XlpJDZZYIco3gAgRn8ye0L1A&s",
    status: "offline",
    lat: 23.6850, // Dhaka, Bangladesh
    lon: 90.3563,
  },
  {
    id: "sports-irib-tv3",
    name: "IRIB TV3 (Iran)",
    url: "https://edge22.776740.ir.cdn.ir/hls2/tv3.m3u8",
    category: "sports",
    category: "world cup",
    country: "IR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRYDGZgNFhDgD7Dnipqzol2nz_MIIb2m5wmNGEVOFV8zWOZF77Th7KszIbD&s=10",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "country-vn-colatv-alt",
    name: "Cola TV Vietnam (Server 1)",
    url: "https://live05.apusport.com/live/78905744.m3u8", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQRHAMUZmC4Pd8038CRvNN4rYlfCBNUW5HYpw&s",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "country-vn-colatv-alt2",
    name: "Cola TV Vietnam (Server 2)",
    url: "https://live05.koepgd.app/live/14830711.m3u8", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQRHAMUZmC4Pd8038CRvNN4rYlfCBNUW5HYpw&s",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "country-vn-colatv-alt3",
    name: "Cola TV Vietnam (Server 3)",
    url: "https://live05.meung.app/live/08552895.m3u8", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQRHAMUZmC4Pd8038CRvNN4rYlfCBNUW5HYpw&s",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "country-vn-colatv-alt4",
    name: "Cola TV Vietnam (Server 4)",
    url: "https://live05.meung.app/live/90865415.m3u8", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQRHAMUZmC4Pd8038CRvNN4rYlfCBNUW5HYpw&s",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "sports-bein-turkey2",
    name: "Bein Sports 2 Turkey",
    url: "https://andro.okan11gote12sokan.cfd/checklist/androstreamlivebs2.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-bein-turkey3",
    name: "Bein Sports 3 Turkey",
    url: "https://andro.okan11gote12sokan.cfd/checklist/androstreamlivebs3.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-bein-turkey4",
    name: "Bein Sports 4 Turkey",
    url: "https://andro.okan11gote12sokan.cfd/checklist/androstreamlivebs4.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-bein-turkey5",
    name: "Bein Sports 5 Turkey",
    url: "https://andro.226503.xyz/checklist/androstreamlivebs5.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id:"sports-itv-uk",
    name: "ITV UK",
    url: "https://andro.evrenesoglu57.click/checklist/androstreamliveexn4.m3u8",
    category: "sports",
    category: "world cup",
    country: "UK",
    logo: "https://upload.wikimedia.org/wikipedia/en/0/0b/ITV_plc_2025_logo.svg",
    status: "unstable",
    lat: 51.5074, // London, UK (EuroNews HQ)
    lon: -0.1278,
  },
  {
    id: "sports-qazaqstan",
    name: "Qazaqstan Sports",
    url: "https://stream.qaztv.kz/live/stream9/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "KZ",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQj_ccV6kSCrhDyj8C76j_feKig0a7wdC46zOKhg3c0WCrvaJVr0rGO_Xcp&s=10",
    status: "unstable",
    lat: 51.1605, // Astana, Kazakhstan
    lon: 71.4704,
  },
  {
    id: "sports-dazn-spain",
    name: "DAZN Spain",
    url: "https://pub-f2987c4fc9d2450191dfee2ee8dc9f51.r2.dev/sp/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "ES",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/09/DAZN_LOGO.png",
    status: "online",
    lat: 40.4637, // Spain
    lon: -3.7492,
  },
  {
    id: "sports-bein-4fr",
    name: "Bein Sports 4 France",
    url: "https://ua102.online24.pm:8443/1104/video.m3u8?token=350B326FB34F4B8",
    category: "sports",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/BeIN_Sports_logo_%28horizontal_version%29.svg/500px-BeIN_Sports_logo_%28horizontal_version%29.svg.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-tw-sport",
    name: "TW Sport (Saudi Arabia)",
    url: "https://live-aburayhan1106.telewebion.ir/ek/sport1/live/1080p/index.m3u8",
    category: "sports",
    category: "world cup",
    country: "SA",
    logo: "https://www.shutterstock.com/image-vector/alphabet-letters-initials-monogram-logo-260nw-2635956897.jpg",
    status: "offline",
    lat: 24.7136, // Riyadh, Saudi Arabia
    lon: 46.6753,
  },
  {
    id: "sports-zee-bangla",
    name: "Zee Bangla India",
    url: "https://d1g8wgjurz8via.cloudfront.net/bpk-tv/ColorsHD/default/Zeebanglahd.m3u8",
    category: "sports",
    category: "world cup",
    country: "IN",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/10/Z_Bangla_logo.jpg/250px-Z_Bangla_logo.jpg",
    status: "online",
    lat: 28.6139, // New Delhi, India
    lon: 77.2090,
  },
  { 
    id: "sports-tv-2",
    name: "TV2",
    url: "https://tv.cdn.xsg.ge/gpb-2tv/tracks-v1a1/mono.ts.m3u8",
    category: "sports",
    category: "world cup",
    country: "IN",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/10/Z_Bangla_logo.jpg/250px-Z_Bangla_logo.jpg",
    status: "online",
    lat: 28.6139, // New Delhi, India
    lon: 77.2090,
  },
  {
    id:"sports-telemundo-wc",
    name: "Telemundo Sports (Peurto Rico)",
    url: "https://nbculocallive.akamaized.net/hls/live/2037499/puertorico/stream1/master.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/Telemundo_logo_2018.svg/1920px-Telemundo_logo_2018.svg.png",
    status: "unstable",
    lat: 18.2208, // San Juan, Puerto Rico
    lon: -66.5901,
  },
  {
    id:"sports-telemundo-wcus",
    name: "Telemundo Sports (US)",
    url: "https://tda-nnaa-drct-pa6dy.fast.nbcuni.com/live/master_2.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/Telemundo_logo_2018.svg/1920px-Telemundo_logo_2018.svg.png",
    status: "unstable",
    lat: 34.0522, // Los Angeles, California, USA
    lon: -118.2437,
  },
  {
    id: "sports-tyc-sports2",
    name: "TYC Sports 2 (Argentina)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/380.m3u8",
    category: "sports",
    category: "world cup",
    country: "AR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcScKJf0nmlb78uuc6GWqRj2GARu9CxqRKvksb5q9VuA9Q&s",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  { 
    id: "sports-caze-1080", 
    name: "Caze TV 1080p (Brazil Streaming)", 
    url: "https://dfr80qz435crc.cloudfront.net/MNOP/Amagi/Caze/Caze_TV_BR/1080p-vtt/index.m3u8?ROGERIOTORRES", 
    isEmbed: false,
    category: "sports", 
    category: "world cup",
    country: "BR", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/e9/CazeTV2022.svg/revision/latest?cb=20250319222352", 
    status: "online", 
    lat: -14.2350,
    lon: -51.9253,
  },
  { 
    id: "sports-caze-backup", 
    name: "Caze TV Backup (Brazil Streaming)", 
    url: "https://dfr80qz435crc.cloudfront.net/IJKL/Amagi/Caras/CarasTV_BR/CarasTV.m3u8?wowzasessionid=@iprtlk", 
    isEmbed: false,
    category: "sports", 
    category: "world cup",
    country: "BR", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/e9/CazeTV2022.svg/revision/latest?cb=20250319222352", 
    status: "online", 
    lat: -14.2350,
    lon: -51.9253,
  },
  {
    id: "sports-socolive",
    name: "Socolive (Vietnam)",
    url: "https://pull.niues.live/live/stream-343500_lhd.m3u8?auth_key=1782978143-0-0-27b2fc9b491f1b06385322936d9acf1f", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRKjOxMwd4UoJlZSwEH-XKUnPLmbIIJ0TKn9pUmdYzu-7qEpyJ54r5XRTuo&s=10",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "sports-socolive-2",
    name: "Socolive Server 2 (Vietnam)",
    url: "https://pull.niues.live/live/stream-133277_lsd.m3u8?auth_key=1782978143-0-0-a84c97ad125b0dce3a8110eb2c2d7390", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRKjOxMwd4UoJlZSwEH-XKUnPLmbIIJ0TKn9pUmdYzu-7qEpyJ54r5XRTuo&s=10",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "sports-socolive-3",
    name: "Socolive Server 3 (Vietnam)",
    url: "https://biostartvworld.pages.dev/api/fifa-world-cup.m3u8?key=aHR0cHM6Ly9wdWxsLm5pdWVzLmxpdmUvbGl2ZS9zdHJlYW0tOTkxMjA5MV9sc2QubTN1OD9hdXRoX2tleT0xNzgzNDQyNzgzLTAtMC03MmViMmM5YjlmY2IzMjk4YWUzODZiNzllNWM4Yjk5Ng", // M3U8 Link
    category: "sports",
    category: "world cup",
    country: "VN",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRKjOxMwd4UoJlZSwEH-XKUnPLmbIIJ0TKn9pUmdYzu-7qEpyJ54r5XRTuo&s=10",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "sports-dsports-backup",
    name: "DSports 2 HD Backup (Argentina)",
    url: "https://futbol9865.ultratv13.workers.dev/deportivo111/95.m3u8",
    category: "sports",
    category: "world cup",
    country: "AR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/8/83/DSports2.png?_=20221114223109",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id:"sports-trt-1turkey",
    name: "TRT 1 Turkey",
    url: "https://andro.evrenesoglu57.click/checklist/androstreamlivetrt1.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/01/Ht-spor-buyuk.webp",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-nba-channel",
    name: "NBA Channel (US)",
    url: "https://amg00556-amg00556c3-firetv-us-6060.playouts.now.amagi.tv/playlist.m3u8", // M3U8 Link
    category: "sports",
    country: "US",
    logo: "https://cdn.mos.cms.futurecdn.net/96UrEmW9kMVR2AeK35apbG.jpg",
    status: "online",
    lat: 38.9072, // Washington, D.C.
    lon: -77.0369,
  },
  {
    id: "sports-nba-channel2",
    name: "NBA Channel Server 2 (US)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/402.m3u8", // M3U8 Link
    category: "sports",
    country: "US",
    logo: "https://cdn.mos.cms.futurecdn.net/96UrEmW9kMVR2AeK35apbG.jpg",
    status: "online",
    lat: 38.9072, // Washington, D.C.
    lon: -77.0369,
  },
  {
    id: "sports-nba-cola",
    name: "Cola Live NBA (Vietnam)",
    url: "https://live05.grita.app/live/19919577.m3u8", // M3U8 Link
    category: "sports",
    country: "VN",
    logo: "https://cdn.mos.cms.futurecdn.net/96UrEmW9kMVR2AeK35apbG.jpg",
    status: "online",
    lat: 10.8231, // Ho Chi Minh City
    lon: 106.6297,
  },
  {
    id: "sports-yle-tv2",
    name: "YLE TV2 (Finland)",
    url: "https://live-fi.tvkaista.net/yle-tv2/live.m3u8",
    category: "sports",
    category: "world cup",
    country: "FI",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f5/Yle-tv2-hd.png/revision/latest?cb=20140523095509",
    status: "online",
    lat: 60.1699, // Helsinki, Finland
    lon: 24.9384,
  },
  {
    id: "sports-yle-tvbackup",
    name: "YLE TV2 (Finland Backup)",
    url: "https://www.tvkaista.org/yle-tv2/suora",
    category: "sports",
    category: "world cup",
    country: "FI",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f5/Yle-tv2-hd.png/revision/latest?cb=20140523095509",
    status: "online",
    lat: 60.1699, // Helsinki, Finland
    lon: 24.9384,
  },
  {
    id: "sports-alkass-1",
    name: "Al Kass 1",
    url: "https://liveeu-gcp.alkassdigital.net/alkass1-p/main.m3u8",
    category: "sports",
    country: "QA",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg/500px-%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg.png",
    status: "online",
    lat: 25.2769, // Doha, Qatar
    lon: 51.5380,
  },
  {
    id: "sports-alkass-2",
    name: "Al Kass 2",
    url: "https://liveeu-gcp.alkassdigital.net/alkass2-p/main.m3u8",
    category: "sports",
    country: "QA",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg/500px-%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg.png",
    status: "online",
    lat: 25.2769, // Doha, Qatar
    lon: 51.5380,
  },
  {
    id: "sports-alkass-4",
    name: "Al Kass 4",
    url: "https://liveeu-gcp.alkassdigital.net/alkass2-p/main.m3u8",
    category: "sports",
    country: "QA",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg/500px-%D8%B4%D8%B9%D8%A7%D8%B1_%D9%82%D9%86%D9%88%D8%A7%D8%AA_%D8%A7%D9%84%D9%83%D8%A7%D8%B3_%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A9.svg.png",
    status: "online",
    lat: 25.2769, // Doha, Qatar
    lon: 51.5380,
  },
  {
    id: "sports-ge-tv",
    name: "GE TV (BR)",
    url: "https://amg00716-globo-amg00716c1-tcl-br-9495.playouts.now.amagi.tv/playlist.m3u8",
    category: "sports",
    category: "world cup",
    country: "BR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR3Em1m-J-Yf4g8RsjJ17FtoXQ_DNAmXxcR-N8QRw-9AxkvG3emckVkCtnpSShBQX49A_za&s",
    status: "online",
    lat: -23.5505, // São Paulo, Brazil
    lon: -46.6333,
  },
  {
    id: "sports-ge-tvbackup",
    name: "GE TV Backup (BR)",
    url: "https://dfr80qz435crc.cloudfront.net/EFGH/Amagi/Globo/GE_Fast_BR/GE_Fast.m3u8",
    category: "sports",
    category: "world cup",
    country: "BR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR3Em1m-J-Yf4g8RsjJ17FtoXQ_DNAmXxcR-N8QRw-9AxkvG3emckVkCtnpSShBQX49A_za&s",
    status: "online",
    lat: -23.5505, // São Paulo, Brazil
    lon: -46.6333,
  },
  {
    id:"sports-latino-fox",
    name: "Latino Fox Sports (US)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/113.m3u8",
    category: "sports",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Fox_Sports_logo.jpg/250px-Fox_Sports_logo.jpg",
    status: "offline",
    lat: 25.7617, // Miami, Florida
    lon: -80.1918,
  },
  {
    id: "sports-setanta-1",
    name: "Setanta Sports 1",
    url: "https://tbs01-edge11.itdc.ge/setanta_georgia/index.m3u8?token=_JVEmQ5eRIpXYSIDu8IEhkdFz1nCabXVmcDkNCQuRwDB0gq8G3xWwqbLdFdlQakHQdonx3lBdWtITWvwn07jDt0jp3IOlmQa1u56q-ZBVZSsQrBYnxuQtH-QRjhBlNoSGcbwK5Lc4mhsyUMou4VdsMaBrIvGO1uQVnXzpDKut3jrtC-yJwgJGTaur6NAg9xeQyHqAMejvLK9UDcguGN02l75qGtn03dw3P51t944XvtxTxOm5oR6tgpui8813DagKuni83j6cbNUp9UzXBN7wg**",
    category: "sports",
    category: "world cup",
    country: "GE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/ef/Setanta_Sports_2023.svg/revision/latest/scale-to-width-down/78?cb=20230804042115",
    status: "offline",
    lat: 41.7151, // Tbilisi, Georgia
    lon: 44.8271,
  },
  {
    id: "sports-dd-india",
    name: "DD Sports India",
    url: "https://d3qs3d2rkhfqrt.cloudfront.net/out/v1/b17adfe543354fdd8d189b110617cddd/index.m3u8",
    category: "sports",
    country: "IN",
    logo: "https://upload.wikimedia.org/wikipedia/en/thumb/1/16/DD_Sports_logo.svg/960px-DD_Sports_logo.svg.png",
    status: "online",
    lat: 28.6139, // New Delhi, India
    lon: 77.2090,
  },
  {
    id: "sports-setanta-2",
    name: "Setanta Sports Plus Backup",
    url: "https://tbs01-edge11.itdc.ge/setanta_sports_plus_georgia/index.m3u8?token=_JVEmQ5eRIpXYSIDu8IEhkdFz1nCabXVmcDkNCQuRwDB0gq8G3xWwqbLdFdlQakHQdonx3lBdWtITWvwn07jDt0jp3IOlmQa1u56q-ZBVZSsQrBYnxuQtH-QRjhBlNoSGcbwK5Lc4mhsyUMou4VdsMaBrIvGO1uQVnXzpDKut3jrtC-yJwgJGTaur6NAg9xeQyHqAMejvLK9UDcguGN02l75qGtn03dw3P51t944XvtxTxOm5oR6tgpui8813DagKuni83j6cbNUp9UzXBN7wg**",
    category: "sports",
    country: "GE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/ef/Setanta_Sports_2023.svg/revision/latest/scale-to-width-down/78?cb=20230804042115",
    status: "online",
    lat: 41.7151, // Tbilisi, Georgia
    lon: 44.8271,
  },
  {
    id: "sports-mono-sport",
    name: "MonoSport (Thailand)",
    url: "https://live-us1.thaimomo.com/live-as/chmono29-2/chunklist_w275341469.m3u8",
    category: "sports",
    category: "world cup",
    country: "TH",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/35/MonomaxSportsTV-logo.png/revision/latest?cb=20260611164039",
    status: "offline",
    lat: 15.8700, // Thailand
    lon: 100.9925,
  },
  {
    id:"news-telemundo-52",
    name: "Telemundo 52",
    url: "https://nbculocallive.akamaized.net/hls/live/2037084/losangeles/stream6/master.m3u8",
    category: "news",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/Telemundo_logo_2018.svg/1920px-Telemundo_logo_2018.svg.png",
    status: "online",
    lat: 34.0522, // Los Angeles, California, USA
    lon: -118.2437,
  },
  {
    id: "sports-telemundo-analysis",
    name: "Telemundo Sports Analysis",
    url: "https://d1rqgw5gocwo9i.cloudfront.net/10009/99951459/hls/master.m3u8?ads.xumo_channelId=99951459&ads.asnw=169843&ads.afid=442535792&ads.sfid=23780352&ads.caid=telemundodeportesahora_linear&ads.csid=xumo_",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/Telemundo_logo_2018.svg/1920px-Telemundo_logo_2018.svg.png",
    status: "online",
    lat: 34.0522, // Los Angeles, California, USA
    lon: -118.2437,
  },
  {
    id: "sports-tvr-sport",
    name: "TVR Sport",
    url: "https://tvr-sport.lg.mncdn.com/tvrsport/smil:tvrsport.smil/chunklist_b5160000.m3u8",
    category: "sports",
    country: "RO",
    logo: "https://tvrinasional.wordpress.com/wp-content/uploads/2019/11/cropped-png-small-white.png",
    status: "online",
    lat: 44.4268, // Bucharest, Romania
    lon: 26.1025,
  },
  {
    id: "sports-hr-sport",
    name: "HT Spor TV (Turkey)",
    url: "https://ciner-live.ercdn.net/htspor/htspor_1080p.m3u8",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/01/Ht-spor-buyuk.webp",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-hrbackup-sport",
    name: "HT Spor TV Backup (Turkey)",
    url: "https://ciner.daioncdn.net/ht-spor/ht-spor.m3u8?app=web",
    category: "sports",
    category: "world cup",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/01/Ht-spor-buyuk.webp",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "sports-tudn-1",
    name: "TUDN 1",
    url: "https://streaming-live-fcdn.api.prd.univisionnow.com/tudn/tudn.isml/hls/tudn.m3u8",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f6/TUDN.svg/revision/latest?cb=20230127192854",
    status: "online",
    lat: 25.826725, // Florida, US
    lon: -80.314954, 
  },
  {
    id: "sports-tudn-2",
    name: "TUDN 2",
    url: "https://streaming.alwaysdata.net/tudn.php",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f6/TUDN.svg/revision/latest?cb=20230127192854",
    status: "online",
    lat: 25.826725, // Florida, US
    lon: -80.314954, 
  },
  {
    id: "sports-eurosport-1",
    name: "Eurosport 1",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/618.m3u8",
    category: "sports",
    country: "FR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSrEw0Gi7blnjYB9-nsfck7oQjKnjzI2Mcujok_Y9iVpQ&s",
    status: "online",
    lat: 46.2276, // France
    lon: 2.2137,
  },
  {
    id: "sports-eurosport-2",
    name: "Eurosport 2",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/619.m3u8",
    category: "sports",
    country: "FR",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSrEw0Gi7blnjYB9-nsfck7oQjKnjzI2Mcujok_Y9iVpQ&s",
    status: "online",
    lat: 46.2276, // France
    lon: 2.2137,
  },
  {
    id: "sports-newworld-africa",
    name: "New World Africa TV",
    url: "https://hls.newworldtv.com/nw-info/video/live.m3u8",
    category: "sports",
    category: "world cup",
    country: "TD",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Logo-New-World-TV-01-1.png/1920px-Logo-New-World-TV-01-1.png?_=20220804085243",
    status: "online",
    lat: 12.1348, // N'Djamena, Chad
    lon: 15.0557,
  },
  {
    id: "sports-espn-2us",
    name: "ESPN 2 (US)",
    url: "https://s2.bufaloweb.com/bufalo4/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-3us",
    name: "ESPN 3 (US)",
    url: "https://s2.bufaloweb.com/bufalo5/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-4us",
    name: "ESPN 4 (US)",
    url: "https://s2.bufaloweb.com/bufalo6/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-5us",
    name: "ESPN 5 (US)",
    url: "https://s2.bufaloweb.com/bufalo7/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-6us",
    name: "ESPN 6 (US)",
    url: "https://s2.bufaloweb.com/bufalo8/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-6us",
    name: "ESPN 7 (US)",
    url: "https://s2.bufaloweb.com/bufalo9/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-6us",
    name: "ESPN 7 (US, Server 2)",
    url: "https://s2.bufaloweb.com/bufalo12/index.m3u8",
    category: "sports",
    country: "US",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-espn-2",
    name: "ESPN 2 (AR)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/449.m3u8",
    category: "sports",
    country: "AR",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id: "sports-espn-vivo",
    name: "ESPN VIVO (AR)",
    url: "https://lb1new.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/107.m3u8?token=TRdbUxIKFF8SDAgIUAcEDgIFB1ULAgoHV1YGVwdRBFYHBlUFVVIOAwQaFRpCFkdTU1g5DF0RCANUVRgQFhVREWlcVxBbQARHHBpNUVwHFwwCGUQVUFcQCEZRAwRQUAZbFBkRVxkWUxdeWVVnVQdDX1FQRF9XRl5eSEBbXDwCUQ5XW1cQW0AGRxwaUEtBQA9YR1kKSRtRW0YWA0BXQVwWUQ4DABBNQFUKRVZNSkhADxRnZkRJG1ZKRgEMR1sMCBZZFFgAR1lAGkdZS2ZKVBFBRFdUCwBLEQgQVEAYEA4HTDxVWl1cBAFCDF9WShoLQAUUHhcLCldaRl0WPURbB0QOQQcGBgdSQEs=",
    category: "sports",
    country: "AR",
    logo: "https://images.seeklogo.com/logo-png/4/1/espn-2-logo-png_seeklogo-49202.png",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id: "sports-dazn-f1",
    name: "DAZN F1",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/374.m3u8",
    category: "sports",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/09/DAZN_LOGO.png",
    status: "online",
    lat: 40.7128, // New York City, US (DAZN HQ)
    lon: -74.0060,
  },
  {
    id: "sports-team-usa",
    name: "Team USA Sports",
    url: "https://amg01416-amg01416c4-firetv-us-4522.playouts.now.amagi.tv/playlist.m3u8",
    category: "sports",
    country: "US",
    logo: "https://www.trendsinternational.com/media/catalog/product/cache/5fb323206e711af980740cf91a7c422a/p/o/poster25292.jpgg",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-aym-sports",
    name: "AYM Sports",
    url: "https://aym-as.otteravision.com/aym/as/as.m3u8",
    category: "sports",
    country: "MX",
    logo: "https://pbs.twimg.com/profile_images/2014443059170189312/YAQSLtyI_400x400.jpg",
    status: "online",
    lat: 23.6345, // Mexico
    lon: -102.5528,
  },
  {
    id: "sports-xtrma-sports",
    name: "XTRMA CNA Sports TV",
    url: "https://stmv6.voxtvhd.com.br/cnardeportes/cnardeportes/playlist.m3u8",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/b6/Xtra.png/revision/latest?cb=20201108180634",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "country-it-rai-1",
    name: "Rai 1 Italy HD",
    url: "https://dash2.antik.sk/live/test_rai_uno_tizen/playlist.m3u8",
    category: "sports",
    country: "IT",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f7/Rai_1_2016.svg/revision/latest?cb=20190913200441",
    status: "online",
    lat: 41.9028,
    lon: 12.4964,
  },
  {
    id: "sports-trt-1",
    name: "TRT1 (Turkey)",
    url: "https://trt.daioncdn.net/trt-1/master_1080p.m3u8?&sid=6mxtrw74fwk5&app=ed3904e8-737b-4a5e-856a-1b0d7a0a94e2&ce=2", // M3U8 Link
    category: "sports",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/e/e8/TRT_T%C3%BCrk_logosu.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "news-trt-tv",
    name: "TRT Turk (Turkey)",
    url: "https://tv-trtturk.medya.trt.com.tr/master.m3u8", // M3U8 Link
    category: "news",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/e/e8/TRT_T%C3%BCrk_logosu.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "news-tv-100",
    name: "TV100 Turkey",
    url: "https://tv100-live.daioncdn.net/tv100/tv100_1080p.m3u8", // M3U8 Link
    category: "news",
    country: "TR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/e/e8/TRT_T%C3%BCrk_logosu.png",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "news-euro",
    name: "EuroNews",
    url: "https://live-manifest.production-public.tubi.io/live/c841471d-dc14-43fb-9ba5-c266e7edcce4/playlist.m3u8",
    category: "news",
    country: "UK",
    logo: "https://upload.wikimedia.org/wikipedia/commons/9/9c/Euronews_2022.svg",
    status: "online",
    lat: 51.5074, // London, UK (EuroNews HQ)
    lon: -0.1278,
  },
  {
    id: "news-accu-weather",
    name: "AccuWeather News",
    url: "https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00684-accuweather-accuweather-plex/playlist.m3u8",
    category: "news",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTFCFacZGll-M8iq9GYdcQ9gZbIz6qYaru8hzXm9Ns72Q&s",
    status: "online",
    lat: 40.7128, // New York City, US (AccuWeather HQ)
    lon: -74.0060,
  },
  {
    id: "sports-dazn-ringside",
    name: "DAZN Ringside",
    url: "https://aegis-cloudfront-1.tubi.video/bfad29e2-5bee-44f3-8256-127324e8b106/playlist.m3u8",
    category: "sports",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/0/09/DAZN_LOGO.png",
    status: "online",
    lat: 40.7128, // New York City, US (DAZN HQ)
    lon: -74.0060,
  },
  { 
    id: "sports-tsn-8", 
    name: "TSN THE OCHO (Canada Streaming)", 
    url: "https://d3pnbvng3bx2nj.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-rds8g35qfqrnv/TSN_The_Ocho.m3u8", 
    isEmbed: false, // Set to false since this is a direct .mpd stream manifest link, not an iframe embed page
    category: "sports", 
    country: "CA", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/b6/Tsn1hd.png/revision/latest?cb=20150709183637", 
    status: "online", 
    lat: 56.130366,
    lon: -106.346771,
  },
  { 
    id: "newss-sabc-tv", 
    name: "SABC News (South Africa Streaming)", 
    url: "https://sabconetanw.cdn.mangomolo.com/news/smil:news.stream.smil/chunklist_b250000_t64MjQwcA==.m3u8", 
    isEmbed: false, // Set to false since this is a direct .mpd stream manifest link, not an iframe embed page
    category: "news", 
    country: "ZA", 
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/2d/Snapshot_314.PNG/revision/latest?cb=20230710211237", 
    status: "online", 
    lat: -30.5595,
    lon: 22.9375,
  },
  {
    id:"sports-fubotv-sports",
    name: "Fubo Sports Network",
    url: "https://live-manifest.production-public.tubi.io/live/d8c035df-1076-4aa6-8628-da2ec80781f9/playlist.m3u8", // High quality, stable Fubo Sports Network stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1e/2023-fubotv-new-logo-design-2-520x321.png/revision/latest?cb=20230519120710",
    status: "online",
    lat: 40.7128, // New York City, US (FuboTV HQ)
    lon: -74.0060,
  },
  {
    id:"sports-fubotv-backup",
    name: "Fubo Sports Network",
    url: "https://ad993ce7.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEdfRnVib1Nwb3J0c05ldHdvcmtfSExT/playlist.m3u8", // High quality, stable Fubo Sports Network stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1e/2023-fubotv-new-logo-design-2-520x321.png/revision/latest?cb=20230519120710",
    status: "online",
    lat: 40.7128, // New York City, US (FuboTV HQ)
    lon: -74.0060,
  },
  {
    id:"sports-iraqia",
    name: "Al Iraqia Sports",
    url: "https://imn-live.esite-lab.com/hls/iraqia-sports-1.m3u8", // High quality, stable Al Iraqia Sports stream
    category: "sports",
    country: "IQ",
    logo: "https://static.wikia.nocookie.net/logopedia/images/9/92/Al_Iraqiya_Arabic_logo.jpg/revision/latest?cb=20241204022751",
    status: "online",
    lat: 33.3152, // Baghdad, Iraq (Al Iraqia HQ)
    lon: 44.3661,
  },
  {
    id:"news-cctv-4",
    name: "CCTV 4",
    url: "https://hc9lby9bzw8zcar.wcetv.com/hls/cctv4.m3u8", // High quality, CCTV 4 stream from WCETV (China Central Television International Channel)
    category: "news",
    country: "CN",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/11/CCTV-4_%E4%B8%AD%E6%96%87%E5%9B%BD%E9%99%85.svg/revision/latest/scale-to-width-down/1000?cb=20230517084450",
    status: "online",
    lat: 39.9042, // Beijing, China (CCTV HQ)
    lon: 116.4074,
  },
  {
    id:"news-bbc-earth",
    name: "BBC Earth",
    url: "https://live-manifest.production-public.tubi.io/live/88810cb1-e91e-4f19-870b-513ffc9a39cb/playlist.m3u8",
    category: "news",
    country: "UK",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/BBC_Earth_2023.svg/500px-BBC_Earth_2023.svg.png",
    status: "online",
    lat: 51.5074, // London, UK (BBC HQ)
    lon: -0.1278,
  },
  {
    id:"news-bbc-earth2",
    name: "BBC Earth (Server 2)",
    url: "https://amg00793-amg00793c6-xumo-us-2669.playouts.now.amagi.tv/BBCStudios-BBCEarthA-hls/playlist540p.m3u8",
    category: "news",
    country: "UK",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/BBC_Earth_2023.svg/500px-BBC_Earth_2023.svg.png",
    status: "online",
    lat: 51.5074, // London, UK (BBC HQ)
    lon: -0.1278,
  },
  {
    id:"news-sony-bbc",
    name: "Sony BBC Earth",
    url: "https://wildearth-plex.amagi.tv/master.m3u8",
    category: "news",
    country: "UK",
    logo: "https://raw.githubusercontent.com/subirkumarpaul/Logo/main/Sony%20BBC%20Earth.jpeg",
    status: "online",
    lat: 51.5074, // London, UK (BBC HQ)
    lon: -0.1278,
  },
  {
    id:"news-bbc-persia",
    name: "BBC Persia",
    url: "https://vs-hls-pushb-ww-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_persian_tv/t=3840/v=pv14/b=5070016/main.m3u8",
    category: "news",
    country: "IR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/BBC_Earth_2023.svg/500px-BBC_Earth_2023.svg.png",
    status: "online",
    lat: 35.6892, // Tehran, Iran
    lon: 51.3890,
  },
  {
    id: "sports-fifaplus",
    name: "FIFA+ Live",
    url: "https://www.youtube.com/embed/live_stream?channel=UCYiGK8hGLxqHn9uGjFk3p7g", // High quality official stable FIFA+ live channel stream
    category: "sports",
    country: "Global",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1c/FIFA.svg/revision/latest/scale-to-width-down/200?cb=20220919201858",
    status: "online",
    lat: 47.3769, // Zurich, Switzerland (FIFA HQ)
    lon: 8.5417,
  },
  {
    id: "sports-es-daznes",
    name: "Red Bull TV Sports (ES)",
    url: "https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8", // Red Bull TV sports stream
    category: "sports",
    country: "ES",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/3c/Red_Bull_TV.svg/revision/latest?cb=20180423100712",
    status: "online",
    lat: 40.4168, // Madrid, Spain
    lon: -3.7038,
  },
  {
    id: "sports-trtv-sports",
    name: "TR Sport TV",
    url: "https://livetr.teleromagna.it/mia/live/playlist.m3u8", // TRTV working server
    category: "sports",
    country: "IT",
    logo: "https://static.wikia.nocookie.net/logopedia/images/7/7a/TR_TV.png/revision/latest?cb=20250116224024",
    status: "online",
    lat: 44.4949, // Bologna, Italy
    lon: 11.3426,
  },
  {
    id: "sports-star-india",
    name: "Star Sports India",
    url: "https://starsportshindiii.pages.dev/index.m3u8", // TRTV working server
    category: "sports",
    country: "IN",
    logo: "https://static.wikia.nocookie.net/logopedia/images/7/79/Star_Sports_2017.jpeg/revision/latest/scale-to-width-down/63?cb=20240321103043",
    status: "online",
    lat: 44.4949, // Bologna, Italy
    lon: 11.3426,
  },
  {
    id: "sports-fifa-plus-alt",
    name: "FIFA+ World (Alt)",
    url: "https://fifaplus-rakuten.amagi.tv/playlist.m3u8", // Alternative stable FIFA+ stream link via Rakuten Amagi CDN
    category: "sports",
    country: "Global",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/1c/FIFA.svg/revision/latest/scale-to-width-down/200?cb=20220919201858",
    status: "online",
    lat: 47.3769,
    lon: 8.5417,
  },
  {
    id: "sports-sportsgrid",
    name: "SportsGrid Live",
    url: "https://sportsgrid-klowdtv.amagi.tv/playlist.m3u8",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/16/SportsGrid_Live.png/revision/latest?cb=20250821170615",
    status: "online",
    lat: 40.7128, // New York, US
    lon: -74.0060,
  },
  {
    id: "sports-es-dazn",
    name: "Red Bull TV Sports (ES)",
    url: "https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8", // Red Bull TV sports stream
    category: "sports",
    country: "ES",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/3c/Red_Bull_TV.svg/revision/latest?cb=20180423100712",
    status: "online",
    lat: 40.4168, // Madrid, Spain
    lon: -3.7038,
  },
  {
    id: "news-fox-weather",
    name: "Fox Weather US",
    url: "https://jmp2.uk/plu-640a68880e884c0009979cc2.m3u8",
    category: "news",
    country: "US",
    logo: "https://images.pluto.tv/channels/640a68880e884c0009979cc2/colorLogoPNG_1779087602438.png",
    status: "online",
    lat: 40.7589, // New York City, US
    lon: 73.9822,
  },
  {
    id: "sports-fr-beinsportsxtra",
    name: "beIN SPORTS Xtra (US)",
    url: "https://bein-beinxtrasports-firetv.amagi.tv/playlist.m3u8", // High-quality, CORS-friendly beIN sports stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/b6/Xtra.png/revision/latest?cb=20201108180634",
    status: "online",
    lat: 25.826725, // Florida, US
    lon: -80.314954,
  },
  {
    id: "sports-n-beinsportsxtra",
    name: "beIN SPORTS Xtra (Mexico)",
    url: "https://bein-esp-xumo.amagi.tv/playlist.m3u8",
    category: "sports",
    country: "MX",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/b6/Xtra.png/revision/latest?cb=20201108180634",
    status: "online",
    lat: 19.4326, // Mexico City, Mexico
    lon: -99.1332,
  },
  {
    id:"sports-bbc-topgear",
    name: "BBC Top Gear (UK)",
    url: "https://amg00793-amg00793c5-firetv-us-4068.playouts.now.amagi.tv/playlist.m3u8", // High-quality, stable BBC Top Gear stream
    category: "sports",
    country: "UK",
    logo: "https://static.wikia.nocookie.net/logopedia/images/b/b3/Top_Gear_%282021%29.png/revision/latest?cb=20220211183139",
    status: "online",
    lat: 51.5074, // London, UK
    lon: -0.1278,
  },
  {
    id: "sports-motorvision",
    name: "Motorvision TV Eng",
    url: "https://mvg-mv-xumo.otteravision.com/mvg/mv/mv.m3u8",
    category: "sports",
    country: "DE",
    logo: "https://images.unsplash.com/photo-1511919884226-fd3cad34687c?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 48.1351, // Munich, Germany
    lon: 11.5820,
  },
  {
    id: "sports-tennischannel2",
    name: "Tennis Channel 2",
    url: "https://tennischannelt2-plex.amagi.tv/playlist.m3u8", // High quality, stable Tennis Channel T2 live stream
    category: "sports",
    country: "US",
    logo: "https://images.unsplash.com/photo-1595435934249-5df7ed86e1c0?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 34.0522, // Los Angeles, California
    lon: -118.2437,
  },
  {
    id: "sports-plutotv-deportes",
    name: "Pluto TV Deportes",
    url: "https://jmp2.uk/plu-5dcde07af1c85b0009b18651.m3u8", // High quality Pluto TV Deportes live stream
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/26/Pluto_TV_2024.svg/revision/latest?cb=20240126205307",
    status: "online",
    lat: 34.0522, // Los Angeles, California
    lon: -118.2437,
  },
  {
     id: "sports-cctv1-plus",
    name: "CCTV-1+",
    // Main official high-definition distribution hub
    url: "https://cd-live-stream.news.cctvplus.com/live/smil:CHANNEL1.smil/playlist.m3u8", 
    category: "sports",
    country: "CN",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f6/CCTV-1_Logo.svg/revision/latest/scale-to-width-down/1000?cb=20240211154812",
    status: "online",
    lat: 39.9042, // Beijing, China
    lon: 116.4074,
  },
  {
    id: "sports-tnt-chile",
    name: "TNT Sports Chile",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/462.m3u8",
    category: "sports",
    country: "CL",
    logo: "https://static.wikia.nocookie.net/logopedia/images/5/56/TNT_Sports_US_2023.svg/revision/latest?cb=20250831005248",
    status: "online",
    lat: -33.4489, // Santiago, Chile
    lon: -70.6693,
  },
  {
    id: "sports-tnt-sport1",
    name: "TNT Sports 1",
    url: "https://bl.rutube.ru/livestream/3aa782bace452e7c4b9f81d767512147/index.m3u8?s=pXrTdWNG4s0INeKOsblzrA&e=2074182240&scheme=https8",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/5/56/TNT_Sports_US_2023.svg/revision/latest?cb=20250831005248",
    status: "online",
    lat: 40.7128, // New York City, US
    lon: -74.0060,
  },
  {
    id: "sports-arenasport1",
    name: "Arena Sport 1 Premium",
    url: "https://nl1.nghk.ai/ArenaPremium1HD/index.m3u8", // High quality, updated Arena Sport 1 Premium stream feed
    category: "sports",
    category: "world cup",
    country: "RS",
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/e0/Arena_Sport_1_Premium_%282021%2C_short%29.svg/revision/latest?cb=20221111214150",
    status: "offline",
    lat: 44.7872, // Belgrade, Serbia (Arena Sport HQ)
    lon: 20.4573,
  },
  {
    id: "sports-arenasport1-backup",
    name: "Arena Sport 1 Premium (Backup)",
    url: "https://nl2.nghk.ai/ArenaPremium1HD/index.m3u8", // High quality, updated Arena Sport 1 Premium stream feed
    category: "sports",
    country: "RS",
    category: "world cup",
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/e0/Arena_Sport_1_Premium_%282021%2C_short%29.svg/revision/latest?cb=20221111214150",
    status: "offline",
    lat: 44.7872, // Belgrade, Serbia (Arena Sport HQ)
    lon: 20.4573,
  },
  // --- ADDED PREMIUM REGIONAL SPORTS CHANNELS ---
  {
    id: "sports-lequipe",
    name: "L'Equipe TV (FR)",
    url: "https://dq37unyetkpcz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-m04j89j7k5gtp/LEquipe_FR.m3u8?ads.device_did=%7BPSID%7D&ads.device_dnt=%7BTARGETOPT%7D&ads.app_domain=%7BAPP_DOMAIN%7D&ads.app_name=%7BAPP_NAME%7D&ads.consent=%7BTC_STRING%7D&ads.ssai_vendor=SSSLIVE&ads.service_id=FR200016Y5", // Direct stable L'Equipe TV feed
    category: "sports",
    country: "FR",
    logo: "https://i.ibb.co/KXhYwm0/lequipe.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-lequipe2",
    name: "L'Equipe TV 2(FR)",
    url: "https://jmp2.uk/stvp-FR200016Y5", // Direct stable L'Equipe TV feed
    category: "sports",
    country: "FR",
    logo: "https://i.ibb.co/KXhYwm0/lequipe.png",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-pluto-sports",
    name: "Pluto TV Sports (US)",
    url: "https://service-stitcher.clusters.pluto.tv/stitch/hls/channel/5d8a9e0f6f4c0c001a1c97c3/master.m3u8?advertisingId=&appName=web&appVersion=unknown&appStoreUrl=&architecture=&buildVersion=&clientTime=0&deviceDNT=0&deviceId=123&deviceMake=unknown&deviceModel=unknown&deviceType=web&deviceVersion=unknown&includeExtendedEvents=false&sid=123&userId=", // Official Pluto TV Sports ID
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/2/26/Pluto_TV_2024.svg/revision/latest?cb=20240126205307",
    status: "online",
    lat: 34.0522,
    lon: -118.2437,
  },
  {
    id: "sports-zee-bollywood",
    name: "Zee Bollywood",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=zee_bollywood&e=.m3u8",
    category: "movies",
    country: "IN",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/10/Z_Bangla_logo.jpg/250px-Z_Bangla_logo.jpg",
    status: "online",
    lat: 28.6139, // New Delhi, India
    lon: 77.2090,
  },
  {
    id: "cam-us-telemundo",
    name: "Live Telemundo Security Cam",
    url: "https://content.uplynk.com/channel/b6a96ed39d694ae1b738faa98cf7dd3f.m3u8", 
    category: "news",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617, // Miami, Florida (Telemundo HQ)
    lon: -80.1918,
  },
  {
    id: "sports-us-telemundo",
    name: "Telemundo Sports",
    url: "https://nbculocallive.akamaized.net/hls/live/2037499/puertorico/stream1/master.m3u8",
    category: "sports",
    category: "world cup",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/6/68/Telemundo_logo_2018.svg",
    status: "online",
    lat: 25.7617,
    lon: -80.1918
  },
  {
    id: "sports-zidane-tv",
    name: "Zidane TV",
    url: "https://www.youtube.com/embed/pUHW38gNkwY?si=4MDOk_ktPEyw2oci&controls=0",
    category: "sports",
    country: "FR",
    logo: "https://i.pinimg.com/1200x/b3/ae/98/b3ae98f762ae3a0452e2d0aa0a9f11e9.jpg",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "sports-ronaldo-tv",
    name: "Ronaldo TV",
    url: "https://www.youtube.com/embed/aeapZzsujqc?si=9_HQLXm3StVsmuQM&controls=0",
    category: "sports",
    country: "PO",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRTAYPFUCy44r9LszgAOX8nBeL9RmPtljx0FLUoGTrMr_hWLEhuh9lPF5pn&s=10",
    status: "online",
    lat: 38.736946, // Lisbon, Portugal
    lon: -9.142685,
  },
  {
    id: "sports-messi-tv",
    name: "Messi TV",
    url: "https://www.youtube.com/embed/242wugrAhzA?si=DAaaHcWNMIL6YhXS",
    category: "sports",
    country: "AR",
    logo: "https://i.pinimg.com/736x/b0/0a/3a/b00a3ab83d4f52a972a284c2ed0d6cf2.jpg",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },
  {
    id:"news-kurdistan",
    name: "Kurdistan News",
    url: "https://5a3ed7a72ed4b.streamlock.net/live/SMIL:myStream.smil/chunklist.m3u8",
    category: "news",
    country: "IQ",
    logo: "https://static.wikia.nocookie.net/logopedia/images/1/14/Kurdistan_tv.png/revision/latest?cb=20210928122946",
    status: "online",
    lat: 36.1911, // Erbil, Iraq
    lon: 44.0094,
  },
  {
    id:"news-turkmenistan",
    name: "Arkadag TV",
    url: "https://alpha.tv.online.tm/hls/ch000.m3u8",
    category: "news",
    country: "TM",
    logo: "https://static.wikia.nocookie.net/logopedia/images/a/a2/Arkadag.png/revision/latest?cb=20230911111206",
    status: "online",
    lat: 38.9697, // Ashgabat, Turkmenistan
    lon: 58.3794,
  },
  // --- NEWS (Category: news, Country: Global/Specific) ---
  {
    id: "news-skyuk",
    name: "Sky News UK",
    url: "https://d39chvnxm26pgp.cloudfront.net/v1/master/72588bff830dec7b26d7cbbf5f3c24928aec5c03/cc-sthen6ms4vxgv-stage/WNSFO/ABR.m3u8",
    category: "news",
    country: "UK",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f0/Sky_News_Arabia_2024.svg/revision/latest?cb=20240721145837",
    status: "online",
    lat: 55.3781,
    lon: -3.4360,
  },
  {
    id: "news-skyarabia",
    name: "Sky News Arabia",
    url: "https://stream.skynewsarabia.com/ott/ott.m3u8",
    category: "news",
    country: "AE",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f0/Sky_News_Arabia_2024.svg/revision/latest?cb=20240721145837",
    status: "online",
    lat: 24.4539, // Abu Dhabi, UAE
    lon: 54.3773,
  },
  {
    id: "news-sky-australia",
    name: "Sky News Australia",
    url: "https://skynewsau-live.akamaized.net/hls/live/2002691/skynewsau-extra3/master.m3u8",
    category: "news",
    country: "AU",
    logo: "https://www.skynews.com.au/wp-content/themes/newscorpau-news-dna/dist/images/logos/skynews.svg",
    status: "online",
    lat: -33.8688, // Sydney, Australia
    lon: 151.2093,
  },
  {
    id: "news-trtworld",
    name: "TRT World English",
    url: "https://tv-trtworld.medya.trt.com.tr/master.m3u8",
    category: "news",
    country: "TR",
    logo: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 38.9637,
    lon: 35.2433,
  },
  {
    id: "news-france24",
    name: "France 24 English",
    url: "https://live.france24.com/hls/live/2037179-b/F24_FR_HI_HLS/master_5000.m3u8",
    category: "news",
    country: "FR",
    logo: "https://upload.wikimedia.org/wikipedia/commons/c/c1/France_24_logo_%282013%29.svg",
    status: "online",
    lat: 48.8566, // Paris, France
    lon: 2.3522,
  },
  {
    id: "news-korea-kbs",
    name: "KBS World",
    url: "https://www.youtube.com/embed/xyxs3KJJay0?si=u7bXWAgzaWQt4KNX&amp;controls=0",
    category: "news",
    country: "KR",
    logo: "https://static.wikia.nocookie.net/logopedia/images/6/63/KBS_World_2009.svg/revision/latest/scale-to-width-down/250?cb=20230831105001",
    status: "online",
    lat: 37.5665, // Seoul, South Korea
    lon: 126.9780,
  },
  {
    id: "news-aljazeera",
    name: "Al Jazeera English",
    url: "https://live-amg-elg.akamaized.net/aljazeera/live/en/master.m3u8",
    category: "news",
    country: "Global",
    logo: "https://images.unsplash.com/photo-1526470608268-f674ce90ebd4?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 25.2854, // Doha, Qatar
    lon: 51.5310,
  },
  {
    id: "news-abc",
    name: "ABC News Live",
    url: "https://www.youtube.com/embed/iipR5yUp36o?si=ib0ookVfqOWBgLJX;controls=0",
    category: "news",
    country: "US",
    logo: "https://s.abcnews.com/images/Live/abc_news_live-abc-ml-250210_1739199021469_hpMain_16x9_608.jpg",
    status: "online",
    lat: 37.0902,
    lon: -95.7129,
  },

  // --- SCIENCE (Category: science,  Country: Global/Specific) ---
  {
    id: "science-nasa",
    name: "NASA Live Space Station",
    url: "https://www.youtube.com/embed/uwXgcTc8oY8?si=QwhCYkYFKRqIhAp-&amp;controls=0",
    category: "science",
    country: "US",
    logo: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 29.5601, // Houston (NASA JSC), US
    lon: -95.0853,
  },
  {
    id: "science-nasamedia",
    name: "NASA Media Channel",
    url: "https://ntv-intel-01.akamaized.net/hls/live/2042750/NASA-NTV-2-HQ/master.m3u8",
    category: "science",
    country: "US",
    logo: "https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 28.5729, // Cape Canaveral, US
    lon: -80.6490,
  },
  {
    id: "science-discovery",
    name: "Discovery Science",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/14.m3u8",
    category: "science",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRJ-DeH2Hr1cVINcUly-2O8VjjZTQD5fSpRfNM5IQAttQ&s",
    status: "online",
    lat: 28.5729, // Cape Canaveral, US
    lon: -80.6490,
  },
  {
    id: "science-discovery2",
    name: "Discovery Science 2",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=discovery_science&e=.m3u8",
    category: "science",
    country: "US",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRJ-DeH2Hr1cVINcUly-2O8VjjZTQD5fSpRfNM5IQAttQ&s",
    status: "online",
    lat: 28.5729, // Cape Canaveral, US
    lon: -80.6490,
  },

  // --- FREE TV GLOBAL (Category: freetv, Country: Global) ---
  {
    id: "country-tw-pts",
    name: "Aqua Taiwan News",
    url: "https://www.youtube.com/embed/Vrs-AeKZIEg?si=kYuNuSQtb6jLupP4;controls=0", // Working sport/general backup
    category: "country",
    country: "TW",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/New_Taipei_City_Library_logo.svg/250px-New_Taipei_City_Library_logo.svg.png",
    status: "online",
    lat: 25.0330, // Taipei, Taiwan
    lon: 121.5654,
  },
  {
    id: "freetv-cctv",
    name: "CCTV Français News Global",
    url: "https://news.cgtn.com/resource/live/french/cgtn-f.m3u8",
    category: "country",
    country: "CN",
    logo: "https://upload.wikimedia.org/wikipedia/commons/7/78/CGTN_-_fran%C3%A7ais.png",
    status: "online",
    lat: 39.9042, // Beijing, China
    lon: 116.4074,
  },
  {
    id: "freetv-redbullsports",
    name: "Red Bull TV Live Sports 2",
    url: "https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8",
    category: "freetv",
    country: "Global",
    logo: "https://static.wikia.nocookie.net/logopedia/images/3/3c/Red_Bull_TV.svg/revision/latest?cb=20180423100712",
    status: "online",
    lat: -34.6037, // Buenos Aires, Argentina
    lon: -58.3816,
  },

  // --- COUNTRY PUBLIC TV CHANNELS (Category: country, Country: US, UK, AU, CA, etc.) ---
  {
    id: "country-us-pbs",
    name: "PBS Kids US",
    url: "https://2-fss-2.streamhoster.com/pl_140/amlst:200914-1298290/playlist.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/PBS_Kids_logo_%282022%29.svg/960px-PBS_Kids_logo_%282022%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-pbs2",
    name: "PBS Kids US 2",
    url: "https://2-fss-2.streamhoster.com/pl_140/amlst:200914-1298290/chunklist_b2000000_DVR.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/PBS_Kids_logo_%282022%29.svg/960px-PBS_Kids_logo_%282022%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "news-univision",
    name: "Univision News",
    url: "https://linear-254.frequency.stream/mt/studio/254/hls/master/playlist_1280x720.m3u8",
    category: "country",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/d/d3/Univision_2013.svg/revision/latest?cb=20231205002848",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "sports-tnt-1",
    name: "TNT Sports 1",
    url: "https://cc-zv5hyc9jj47n5.akamaized.net/ogc/nsprt/nsprt_1080p.m3u8",
    category: "sports",
    country: "US",
    logo: "https://static.wikia.nocookie.net/logopedia/images/5/56/TNT_Sports_US_2023.svg/revision/latest?cb=20250831005248",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "sports-uk-skynews",
    name: "Sky Sports Cricket",
    url: "https://atc.hopto.org/sly-sprts-cricket-hd-sport/playlist.m3u8",
    category: "sports",
    country: "UK",
    logo: "https://images.unsplash.com/photo-1513829096999-4978602294fc?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 55.3781,
    lon: -3.4360,
  },
  {
    id: "country-au-sbs",
    name: "SBS On Demand Australia",
    url: "https://sbslive-sbs.akamaized.net/hls/live/2002830/sbs/master.m3u8", // Official SBS On Demand live stream
    category: "country",
    country: "AU",
    logo: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: -33.8688, // Sydney, Australia
    lon: 151.2093,
  },
  {
    id: "country-ca-cbc",
    name: "CBC News Canada Stream",
    url: "https://dwamdstream-lh.akamaihd.net/i/dwamd_en@122717/master.m3u8", // Solid backup for CA public news content
    category: "country",
    country: "CA",
    logo: "https://images.unsplash.com/photo-1517089596392-db9a5e9478cc?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },
  {
    id: "country-jp-nhk",
    name: "NHK World Japan English",
    url: "https://masterpl.hls.nhkworld.jp/hls/w/live/smarttv.m3u8",
    category: "country",
    country: "JP",
    logo: "https://static.wikia.nocookie.net/logopedia/images/5/57/Gf_nhk_logo_gray.svg/revision/latest/scale-to-width-down/1000?cb=20200402134529",
    status: "online",
    lat: 35.6762, // Tokyo, Japan
    lon: 139.6503,
  },
  {
    id: "country-tr-trt",
    name: "TRT Haber Turkey",
    url: "https://tv-trthaber.medya.trt.com.tr/master.m3u8",
    category: "country",
    country: "TR",
    logo: "https://static.wikia.nocookie.net/logopedia/images/f/f5/TRT_Haber_2020.svg/revision/latest/scale-to-width-down/1000?cb=20201112125806",
    status: "online",
    lat: 39.9334, // Ankara, Turkey
    lon: 32.8597,
  },
  {
    id: "country-id-cnn",
    name: "CNN Indonesia",
    url: "https://live.cnnindonesia.com/livecnn/smil:cnntv.smil/chunklist_w909769083_b384000_sleng.m3u8",
    category: "country",
    country: "ID",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/CNN_Logo_%282014%29.svg/1920px-CNN_Logo_%282014%29.svg.png",
    status: "online",
    lat: -6.2088, // Jakarta, Indonesia
    lon: 106.8456,
  },
  {
    id: "country-us-cnn",
    name: "CNN NOW",
    url: "https://amg01448-samsungin-cnnnow-samsungin-4npqg.amagi.tv/playlist/amg01448-samsungin-cnnnow-samsungin/playlist.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/CNN_Logo_%282014%29.svg/1920px-CNN_Logo_%282014%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-us-cnn2",
    name: "CNN NOW (Server 2)",
    url: "https://mflixott.com/tv/toffee-by-maruf/live.php?id=cnn&e=.m3u8",
    category: "country",
    country: "US",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/CNN_Logo_%282014%29.svg/1920px-CNN_Logo_%282014%29.svg.png",
    status: "online",
    lat: 38.9072, // Washington D.C., US
    lon: -77.0369,
  },
  {
    id: "country-id-tvrf",
    name: "TVRInternational Romania",
    url: "https://tvr-international.lg.mncdn.com/tvrinternational/smil:tvrinternational.smil/chunklist_b5160000.m3u8", // Working backup
    category: "country",
    country: "RO",
    logo: "https://static.wikia.nocookie.net/logopedia/images/a/ae/TVRi_2019.svg/revision/latest/scale-to-width-down/1000?cb=20260220213825",
    status: "online",
    lat: 44.46331, // Bucharest, Romania
    lon: 26.0921,
  },
  {
    id: "country-cn-cgtn",
    name: "CGTN News China",
    url: "https://dash4.antik.sk/live/test_cgtn/playlist.m3u8",
    category: "country",
    country: "CN",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4d/CGTN_%28China_Global_Television_Network%29.svg/revision/latest?cb=20210816144604",
    status: "online",
    lat: 39.9042,
    lon: 116.4074,
  },
  {
    id: "country-kr-arirang",
    name: "Arirang World Korea",
    url: "https://cdn-01.bonus-tv.ru/arirang_edge/playlist.m3u8",
    category: "country",
    country: "KR",
    logo: "https://static.wikia.nocookie.net/logopedia/images/9/94/Arirang_TV_Logo.svg/revision/latest?cb=20210828042411",
    status: "online",
    lat: 37.5665, // Seoul, South Korea
    lon: 126.9780,
  },
  {
    id: "country-es-rtve",
    name: "RTVE Canal 24h Spain",
    url: "https://ztnr.rtve.es/ztnr/1694255.m3u8",
    category: "country",
    country: "ES",
    logo: "https://upload.wikimedia.org/wikipedia/commons/2/2b/Logo_Canal_24_horas.svg",
    status: "online",
    lat: 40.4168, // Madrid, Spain
    lon: -3.7038,
  },
  {
    id: "country-ru-rthaber",
    name: "RT News Russia (English)",
    url: "https://rt-doc.rttv.com/dvr/rtdru/playlist.m3u8",
    category: "country",
    country: "RU",
    logo: "https://upload.wikimedia.org/wikipedia/commons/a/a0/Russia-today-logo.svg",
    status: "online",
    lat: 55.7558,
    lon: 37.6173,
  },
  // --- VIETNAM ---
  // --- NORTH KOREA ---
  {
    id: "country-kp-kctv",
    name: "KCTV North Korea (Official)",
    url: "https://kctv.koryofront.org/stream/index.m3u8",
    category: "country",
    country: "KP",
    logo: "https://static.wikia.nocookie.net/logopedia/images/a/ad/Korean_Central_Television_2005.svg/revision/latest/scale-to-width-down/250?cb=20240831112220",
    status: "online",
    lat: 39.0392, // Pyongyang, North Korea
    lon: 125.7625,
  },

  // --- JAPAN ---
  {
    id: "country-jp-nhk-world-eng",
    name: "NHK World Japan (English)",
    url: "https://masterpl.hls.nhkworld.jp/hls/w/live/smarttv.m3u8",
    category: "country",
    country: "JP",
    logo: "https://static.wikia.nocookie.net/logopedia/images/5/57/Gf_nhk_logo_gray.svg/revision/latest/scale-to-width-down/1000?cb=20200402134529",
    status: "online",
    lat: 35.6633, // Shibuya, Tokyo (NHK HQ)
    lon: 139.6974,
  },
  {
    id: "country-jp-weathernews",
    name: "WeatherNews Japan Live",
    url: "https://rch01e-alive-hls.akamaized.net/38fb45b25cdb05a1/out/v1/4e907bfabc684a1dae10df8431a84d21/index.m3u8",
    category: "country",
    country: "JP",
    logo: "https://static.wikia.nocookie.net/logopedia/images/8/87/Weathernews.svg/revision/latest?cb=20190214232403",
    status: "online",
    lat: 35.6146,
    lon: 139.7745,
  },

  // --- SAUDI ARABIA ---
  {
    id: "country-sa-al-arabiya",
    name: "Al Arabiya News",
    url: "https://live.alarabiya.net/alarabiapublish/english/playlist_dvr.m3u8",
    category: "country",
    country: "SA",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e0/Al-Arabiya_new_logo.svg/1280px-Al-Arabiya_new_logo.svg.png?_=20241011192745",
    status: "online",
    lat: 24.7136, // Riyadh
    lon: 46.6753,
  },
  {
    id: "country-sa-al-hadath",
    name: "Al Hadath",
    url: "https://av.alarabiya.net/alarabiapublish/alhadath.smil/playlist.m3u8",
    category: "country",
    country: "SA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/e/ed/6F9E60A2-4A2C-4902-A03B-A52B2A112A6D.png/revision/latest/scale-to-width-down/1000?cb=20231126172043",
    status: "online",
    lat: 24.7136,
    lon: 46.6753,
  },
  {
    id: "sports-tsn-1",
    name: "TSN 1 (Canada)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/420.m3u8",
    category: "sports",
    category: "world cup",
    country: "CA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4b/Tsn4hd.png/revision/latest?cb=20150709184509",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },
  {
    id: "sports-tsn-2",
    name: "TSN 2 (Canada)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/421.m3u88",
    category: "sports",
    category: "world cup",
    country: "CA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4b/Tsn4hd.png/revision/latest?cb=20150709184509",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },
  {
    id: "sports-tsn-3",
    name: "TSN 3 (Canada)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/422.m3u88",
    category: "sports",
    category: "world cup",
    country: "CA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4b/Tsn4hd.png/revision/latest?cb=20150709184509",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },
  {
    id: "sports-tsn-4",
    name: "TSN 4 (Canada)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/423.m3u88",
    category: "sports",
    category: "world cup",
    country: "CA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4b/Tsn4hd.png/revision/latest?cb=20150709184509",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },
  {
    id: "sports-tsn-5",
    name: "TSN 5 (Canada)",
    url: "https://tv.topmediatv.net:25463/live/TopMediaWeb/bOteTR8ED1/424.m3u8",
    category: "sports",
    category: "world cup",
    country: "CA",
    logo: "https://static.wikia.nocookie.net/logopedia/images/4/4b/Tsn4hd.png/revision/latest?cb=20150709184509",
    status: "online",
    lat: 45.4215, // Ottawa, Canada
    lon: -75.6972,
  },

  // --- INDIA ---
  {
    id: "country-in-aajtak",
    name: "Aaj Tak India News",
    url: "https://aajtak-lh.akamaihd.net/i/aajtak_1@119253/master.m3u8",
    category: "country",
    country: "IN",
    logo: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 28.6139, // New Delhi, India
    lon: 77.2090,
  },
  {
    id: "country-in-ndtv",
    name: "NDTV 24x7 India",
    url: "https://ndtv24x7.akamaized.net/hls/live/2003678/ndtv24x7/master.m3u8",
    category: "country",
    country: "IN",
    logo: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 28.6139,
    lon: 77.2090,
  },
  {
    id: "country-in-zee-news",
    name: "Zee News India",
    url: "https://zeenews.livehls.com/hls/zee_news.m3u8",
    category: "country",
    country: "IN",
    logo: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 28.6139,
    lon: 77.2090,
  },
  {
    id: "country-in-abp-news",
    name: "ABP News India",
    url: "https://abp-news-hd.akamaized.net/i/abpnews_1@119251/master.m3u8",
    category: "country",
    country: "IN",
    logo: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=120&h=120&q=80",
    status: "online",
    lat: 28.6139,
    lon: 77.2090,
  }
];

export default async function handler(request, response) {
  response.setHeader('Access-Control-Allow-Credentials', true);
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  response.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (request.method === 'OPTIONS') return response.status(200).end();

  try {
    const sources = [
      { url: "https://iptv-org.github.io/iptv/categories/news.m3u", category: "news" },
      { url: "https://iptv-org.github.io/iptv/categories/sports.m3u", category: "sports" },
      { url: "https://iptv-org.github.io/iptv/categories/science.m3u", category: "science" },
      { url: "https://iptv-org.github.io/iptv/categories/movies.m3u", category: "freetv" },
      { url: "https://iptv-org.github.io/iptv/categories/general.m3u", category: "country" },
      { url: "https://iptv-org.github.io/iptv/categories/music.m3u", category: "music"},
      { url: "https://raw.githubusercontent.com/hououinkami/AppleTV/d76d99b3fa3ef2b666f447f08cee4d1f4612c420/Source/Japan.m3u", category: "country", country: "JP" },
      { url: "https://iptv-org.github.io/iptv/countries/jp.m3u", category: "country", country: "JP" },
      { url: "https://iptv-org.github.io/iptv/countries/kr.m3u", category: "country", country: "KR" },
      { url: "https://iptv-org.github.io/iptv/countries/vn.m3u", category: "country", country: "VN" },
      { url: "https://iptv-org.github.io/iptv/countries/sa.m3u", category: "country", country: "SA" },
      { url: "https://iptv-org.github.io/iptv/countries/in.m3u", category: "country", country: "IN" },
      { url: "https://iptv-org.github.io/iptv/countries/br.m3u", category: "country", country: "BR" },
      { url: "https://iptv-org.github.io/iptv/countries/ru.m3u", category: "country", country: "RU" },
      { url: "https://iptv-org.github.io/iptv/countries/it.m3u", category: "country", country: "IT" },
      { url: "https://iptv-org.github.io/iptv/countries/fr.m3u", category: "country", country: "FR" },
      { url: "https://iptv-org.github.io/iptv/regions/amer.m3u", category: "region", region: "AMER" },
      { url: "https://iptv-org.github.io/iptv/countries/uk.m3u", category: "country", country: "UK" },
      { url: "https://iptv-org.github.io/iptv/countries/au.m3u", category: "country", country: "AU" },
      { url: "https://iptv-org.github.io/iptv/countries/ca.m3u", category: "country", country: "CA" },
      { url: "https://iptv-org.github.io/iptv/countries/tw.m3u", category: "country", country: "TW" },
      { url: "https://iptv-org.github.io/iptv/countries/tr.m3u", category: "country", country: "TR" },
      { url: "https://iptv-org.github.io/iptv/countries/es.m3u", category: "country", country: "ES" },
      { url: "https://iptv-org.github.io/iptv/countries/de.m3u", category: "country", country: "DE" },
      { url: "https://iptv-org.github.io/iptv/countries/cn.m3u", category: "country", country: "CN" },
      { url: "https://iptv-org.github.io/iptv/countries/ro.m3u", category: "country", country: "RO" },
      { url: "https://iptv-org.github.io/iptv/countries/ae.m3u", category: "country", country: "AE" },
      { url: "https://iptv-org.github.io/iptv/countries/nz.m3u", category: "country", country: "NZ" },
      { url: "https://iptv-org.github.io/iptv/countries/kp.m3u", category: "country", country: "KP" },
      { url: "https://iptv-org.github.io/iptv/countries/fi.m3u", category: "country", country: "FI" },
      { url: "https://iptv-org.github.io/iptv/countries/no.m3u", category: "country", country: "NO" },
      { url: "https://iptv-org.github.io/iptv/countries/se.m3u", category: "country", country: "SE" },
      { url: "https://iptv-org.github.io/iptv/countries/dk.m3u", category: "country", country: "DK" },
      { url: "https://iptv-org.github.io/iptv/countries/nl.m3u", category: "country", country: "NL" },
      { url: "https://iptv-org.github.io/iptv/countries/be.m3u", category: "country", country: "BE" },
      { url: "https://iptv-org.github.io/iptv/countries/ch.m3u", category: "country", country: "CH" },
      { url: "https://iptv-org.github.io/iptv/countries/kp.m3u", category: "country", country: "KP" },
      { url: "https://iptv-org.github.io/iptv/countries/mx.m3u", category: "country", country: "MX" },
      { url: "https://iptv-org.github.io/iptv/countries/eg.m3u", category: "country", country: "EG" },
      { url: "https://iptv-org.github.io/iptv/countries/va.m3u", category: "country", country: "VA" },
      { url: "https://iptv-org.github.io/iptv/countries/af.m3u", category: "country", country: "AF" },
      { url: "https://iptv-org.github.io/iptv/countries/al.m3u", category: "country", country: "AL" },
      { url: "https://iptv-org.github.io/iptv/countries/dz.m3u", category: "country", country: "DZ" },
      { url: "https://iptv-org.github.io/iptv/countries/ad.m3u", category: "country", country: "AD" },
      { url: "https://iptv-org.github.io/iptv/countries/ao.m3u", category: "country", country: "AO" },
      { url: "https://iptv-org.github.io/iptv/countries/ag.m3u", category: "country", country: "AG" },
      { url: "https://iptv-org.github.io/iptv/countries/am.m3u", category: "country", country: "AM" },
      { url: "https://iptv-org.github.io/iptv/countries/at.m3u", category: "country", country: "AT" },
      { url: "https://iptv-org.github.io/iptv/countries/az.m3u", category: "country", country: "AZ" },
      { url: "https://iptv-org.github.io/iptv/countries/bs.m3u", category: "country", country: "BS" },
      { url: "https://iptv-org.github.io/iptv/countries/bh.m3u", category: "country", country: "BH" },
      { url: "https://iptv-org.github.io/iptv/countries/bd.m3u", category: "country", country: "BD" },
      { url: "https://iptv-org.github.io/iptv/countries/bb.m3u", category: "country", country: "BB" },
      { url: "https://iptv-org.github.io/iptv/countries/by.m3u", category: "country", country: "BY" },
      { url: "https://iptv-org.github.io/iptv/countries/bz.m3u", category: "country", country: "BZ" },
      { url: "https://iptv-org.github.io/iptv/countries/bj.m3u", category: "country", country: "BJ" },
      { url: "https://iptv-org.github.io/iptv/countries/bt.m3u", category: "country", country: "BT" },
      { url: "https://iptv-org.github.io/iptv/countries/bo.m3u", category: "country", country: "BO" },
      { url: "https://iptv-org.github.io/iptv/countries/ba.m3u", category: "country", country: "BA" },
      { url: "https://iptv-org.github.io/iptv/countries/bw.m3u", category: "country", country: "BW" },
      { url: "https://iptv-org.github.io/iptv/countries/bn.m3u", category: "country", country: "BN" },
      { url: "https://iptv-org.github.io/iptv/countries/bg.m3u", category: "country", country: "BG" },
      { url: "https://iptv-org.github.io/iptv/countries/bf.m3u", category: "country", country: "BF" },
      { url: "https://iptv-org.github.io/iptv/countries/bi.m3u", category: "country", country: "BI" },
      { url: "https://iptv-org.github.io/iptv/countries/cv.m3u", category: "country", country: "CV" },
      { url: "https://iptv-org.github.io/iptv/countries/kh.m3u", category: "country", country: "KH" },
      { url: "https://iptv-org.github.io/iptv/countries/cm.m3u", category: "country", country: "CM" },
      { url: "https://iptv-org.github.io/iptv/countries/cf.m3u", category: "country", country: "CF" },
      { url: "https://iptv-org.github.io/iptv/countries/td.m3u", category: "country", country: "TD" },
      { url: "https://iptv-org.github.io/iptv/countries/cl.m3u", category: "country", country: "CL" },
      { url: "https://iptv-org.github.io/iptv/countries/co.m3u", category: "country", country: "CO" },
      { url: "https://iptv-org.github.io/iptv/countries/km.m3u", category: "country", country: "KM" },
      { url: "https://iptv-org.github.io/iptv/countries/cg.m3u", category: "country", country: "CG" },
      { url: "https://iptv-org.github.io/iptv/countries/cd.m3u", category: "country", country: "CD" },
      { url: "https://iptv-org.github.io/iptv/countries/cr.m3u", category: "country", country: "CR" },
      { url: "https://iptv-org.github.io/iptv/countries/ci.m3u", category: "country", country: "CI" },
      { url: "https://iptv-org.github.io/iptv/countries/hr.m3u", category: "country", country: "HR" },
      { url: "https://iptv-org.github.io/iptv/countries/cu.m3u", category: "country", country: "CU" },
      { url: "https://iptv-org.github.io/iptv/countries/cy.m3u", category: "country", country: "CY" },
      { url: "https://iptv-org.github.io/iptv/countries/cz.m3u", category: "country", country: "CZ" },
      { url: "https://iptv-org.github.io/iptv/countries/dj.m3u", category: "country", country: "DJ" },
      { url: "https://iptv-org.github.io/iptv/countries/dm.m3u", category: "country", country: "DM" },
      { url: "https://iptv-org.github.io/iptv/countries/do.m3u", category: "country", country: "DO" },
      { url: "https://iptv-org.github.io/iptv/countries/ec.m3u", category: "country", country: "EC" },
      { url: "https://iptv-org.github.io/iptv/countries/sv.m3u", category: "country", country: "SV" },
      { url: "https://iptv-org.github.io/iptv/countries/gq.m3u", category: "country", country: "GQ" },
      { url: "https://iptv-org.github.io/iptv/countries/er.m3u", category: "country", country: "ER" },
      { url: "https://iptv-org.github.io/iptv/countries/ee.m3u", category: "country", country: "EE" },
      { url: "https://iptv-org.github.io/iptv/countries/sz.m3u", category: "country", country: "SZ" },
      { url: "https://iptv-org.github.io/iptv/countries/et.m3u", category: "country", country: "ET" },
      { url: "https://iptv-org.github.io/iptv/countries/fj.m3u", category: "country", country: "FJ" },
      { url: "https://iptv-org.github.io/iptv/countries/ga.m3u", category: "country", country: "GA" },
      { url: "https://iptv-org.github.io/iptv/countries/gm.m3u", category: "country", country: "GM" },
      { url: "https://iptv-org.github.io/iptv/countries/ge.m3u", category: "country", country: "GE" },
      { url: "https://iptv-org.github.io/iptv/countries/gh.m3u", category: "country", country: "GH" },
      { url: "https://iptv-org.github.io/iptv/countries/gr.m3u", category: "country", country: "GR" },
      { url: "https://iptv-org.github.io/iptv/countries/gd.m3u", category: "country", country: "GD" },
      { url: "https://iptv-org.github.io/iptv/countries/gt.m3u", category: "country", country: "GT" },
      { url: "https://iptv-org.github.io/iptv/countries/gn.m3u", category: "country", country: "GN" },
      { url: "https://iptv-org.github.io/iptv/countries/gw.m3u", category: "country", country: "GW" },
      { url: "https://iptv-org.github.io/iptv/countries/gy.m3u", category: "country", country: "GY" },
      { url: "https://iptv-org.github.io/iptv/countries/ht.m3u", category: "country", country: "HT" },
      { url: "https://iptv-org.github.io/iptv/countries/hn.m3u", category: "country", country: "HN" },
      { url: "https://iptv-org.github.io/iptv/countries/hu.m3u", category: "country", country: "HU" },
      { url: "https://iptv-org.github.io/iptv/countries/is.m3u", category: "country", country: "IS" },
      { url: "https://iptv-org.github.io/iptv/countries/id.m3u", category: "country", country: "ID" },
      { url: "https://iptv-org.github.io/iptv/countries/ir.m3u", category: "country", country: "IR" },
      { url: "https://iptv-org.github.io/iptv/countries/iq.m3u", category: "country", country: "IQ" },
      { url: "https://iptv-org.github.io/iptv/countries/ie.m3u", category: "country", country: "IE" },
      { url: "https://iptv-org.github.io/iptv/countries/il.m3u", category: "country", country: "IL" },
      { url: "https://iptv-org.github.io/iptv/countries/jm.m3u", category: "country", country: "JM" },
      { url: "https://iptv-org.github.io/iptv/countries/jo.m3u", category: "country", country: "JO" },
      { url: "https://iptv-org.github.io/iptv/countries/kz.m3u", category: "country", country: "KZ" },
      { url: "https://iptv-org.github.io/iptv/countries/ke.m3u", category: "country", country: "KE" },
      { url: "https://iptv-org.github.io/iptv/countries/ki.m3u", category: "country", country: "KI" },
      { url: "https://iptv-org.github.io/iptv/countries/kw.m3u", category: "country", country: "KW" },
      { url: "https://iptv-org.github.io/iptv/countries/kg.m3u", category: "country", country: "KG" },
      { url: "https://iptv-org.github.io/iptv/countries/la.m3u", category: "country", country: "LA" },
      { url: "https://iptv-org.github.io/iptv/countries/lv.m3u", category: "country", country: "LV" },
      { url: "https://iptv-org.github.io/iptv/countries/lb.m3u", category: "country", country: "LB" },
      { url: "https://iptv-org.github.io/iptv/countries/ls.m3u", category: "country", country: "LS" },
      { url: "https://iptv-org.github.io/iptv/countries/lr.m3u", category: "country", country: "LR" },
      { url: "https://iptv-org.github.io/iptv/countries/ly.m3u", category: "country", country: "LY" },
      { url: "https://iptv-org.github.io/iptv/countries/li.m3u", category: "country", country: "LI" },
      { url: "https://iptv-org.github.io/iptv/countries/lt.m3u", category: "country", country: "LT" },
      { url: "https://iptv-org.github.io/iptv/countries/lu.m3u", category: "country", country: "LU" },
      { url: "https://iptv-org.github.io/iptv/countries/mg.m3u", category: "country", country: "MG" },
      { url: "https://iptv-org.github.io/iptv/countries/mw.m3u", category: "country", country: "MW" },
      { url: "https://iptv-org.github.io/iptv/countries/my.m3u", category: "country", country: "MY" },
      { url: "https://iptv-org.github.io/iptv/countries/mv.m3u", category: "country", country: "MV" },
      { url: "https://iptv-org.github.io/iptv/countries/ml.m3u", category: "country", country: "ML" },
      { url: "https://iptv-org.github.io/iptv/countries/mt.m3u", category: "country", country: "MT" },
      { url: "https://iptv-org.github.io/iptv/countries/mh.m3u", category: "country", country: "MH" },
      { url: "https://iptv-org.github.io/iptv/countries/mr.m3u", category: "country", country: "MR" },
      { url: "https://iptv-org.github.io/iptv/countries/mu.m3u", category: "country", country: "MU" },
      { url: "https://iptv-org.github.io/iptv/countries/fm.m3u", category: "country", country: "FM" },
      { url: "https://iptv-org.github.io/iptv/countries/md.m3u", category: "country", country: "MD" },
      { url: "https://iptv-org.github.io/iptv/countries/mc.m3u", category: "country", country: "MC" },
      { url: "https://iptv-org.github.io/iptv/countries/mn.m3u", category: "country", country: "MN" },
      { url: "https://iptv-org.github.io/iptv/countries/me.m3u", category: "country", country: "ME" },
      { url: "https://iptv-org.github.io/iptv/countries/ma.m3u", category: "country", country: "MA" },
      { url: "https://iptv-org.github.io/iptv/countries/mz.m3u", category: "country", country: "MZ" },
      { url: "https://iptv-org.github.io/iptv/countries/mm.m3u", category: "country", country: "MM" },
      { url: "https://iptv-org.github.io/iptv/countries/na.m3u", category: "country", country: "NA" },
      { url: "https://iptv-org.github.io/iptv/countries/nr.m3u", category: "country", country: "NR" },
      { url: "https://iptv-org.github.io/iptv/countries/np.m3u", category: "country", country: "NP" },
      { url: "https://iptv-org.github.io/iptv/countries/ni.m3u", category: "country", country: "NI" },
      { url: "https://iptv-org.github.io/iptv/countries/ne.m3u", category: "country", country: "NE" },
      { url: "https://iptv-org.github.io/iptv/countries/ng.m3u", category: "country", country: "NG" },
      { url: "https://iptv-org.github.io/iptv/countries/om.m3u", category: "country", country: "OM" },
      { url: "https://iptv-org.github.io/iptv/countries/pk.m3u", category: "country", country: "PK" },
      { url: "https://iptv-org.github.io/iptv/countries/pw.m3u", category: "country", country: "PW" },
      { url: "https://iptv-org.github.io/iptv/countries/pa.m3u", category: "country", country: "PA" },
      { url: "https://iptv-org.github.io/iptv/countries/pg.m3u", category: "country", country: "PG" },
      { url: "https://iptv-org.github.io/iptv/countries/py.m3u", category: "country", country: "PY" },
      { url: "https://iptv-org.github.io/iptv/countries/pe.m3u", category: "country", country: "PE" },
      { url: "https://iptv-org.github.io/iptv/countries/ph.m3u", category: "country", country: "PH" },
      { url: "https://iptv-org.github.io/iptv/countries/pl.m3u", category: "country", country: "PL" },
      { url: "https://iptv-org.github.io/iptv/countries/pt.m3u", category: "country", country: "PT" },
      { url: "https://iptv-org.github.io/iptv/countries/qa.m3u", category: "country", country: "QA" },
      { url: "https://iptv-org.github.io/iptv/countries/rw.m3u", category: "country", country: "RW" },
      { url: "https://iptv-org.github.io/iptv/countries/kn.m3u", category: "country", country: "KN" },
      { url: "https://iptv-org.github.io/iptv/countries/lc.m3u", category: "country", country: "LC" },
      { url: "https://iptv-org.github.io/iptv/countries/vc.m3u", category: "country", country: "VC" },
      { url: "https://iptv-org.github.io/iptv/countries/ws.m3u", category: "country", country: "WS" },
      { url: "https://iptv-org.github.io/iptv/countries/sm.m3u", category: "country", country: "SM" },
      { url: "https://iptv-org.github.io/iptv/countries/st.m3u", category: "country", country: "ST" },
      { url: "https://iptv-org.github.io/iptv/countries/sn.m3u", category: "country", country: "SN" },
      { url: "https://iptv-org.github.io/iptv/countries/rs.m3u", category: "country", country: "RS" },
      { url: "https://iptv-org.github.io/iptv/countries/sc.m3u", category: "country", country: "SC" },
      { url: "https://iptv-org.github.io/iptv/countries/sl.m3u", category: "country", country: "SL" },
      { url: "https://iptv-org.github.io/iptv/countries/sg.m3u", category: "country", country: "SG" },
      { url: "https://iptv-org.github.io/iptv/countries/sk.m3u", category: "country", country: "SK" },
      { url: "https://iptv-org.github.io/iptv/countries/si.m3u", category: "country", country: "SI" },
      { url: "https://iptv-org.github.io/iptv/countries/sb.m3u", category: "country", country: "SB" },
      { url: "https://iptv-org.github.io/iptv/countries/so.m3u", category: "country", country: "SO" },
      { url: "https://iptv-org.github.io/iptv/countries/za.m3u", category: "country", country: "ZA" },
      { url: "https://iptv-org.github.io/iptv/countries/ss.m3u", category: "country", country: "SS" },
      { url: "https://iptv-org.github.io/iptv/countries/lk.m3u", category: "country", country: "LK" },
      { url: "https://iptv-org.github.io/iptv/countries/sd.m3u", category: "country", country: "SD" },
      { url: "https://iptv-org.github.io/iptv/countries/sr.m3u", category: "country", country: "SR" },
      { url: "https://iptv-org.github.io/iptv/countries/sy.m3u", category: "country", country: "SY" },
      { url: "https://iptv-org.github.io/iptv/countries/tj.m3u", category: "country", country: "TJ" },
      { url: "https://iptv-org.github.io/iptv/countries/tz.m3u", category: "country", country: "TZ" },
      { url: "https://iptv-org.github.io/iptv/countries/th.m3u", category: "country", country: "TH" },
      { url: "https://iptv-org.github.io/iptv/countries/tl.m3u", category: "country", country: "TL" },
      { url: "https://iptv-org.github.io/iptv/countries/tg.m3u", category: "country", country: "TG" },
      { url: "https://iptv-org.github.io/iptv/countries/to.m3u", category: "country", country: "TO" },
      { url: "https://iptv-org.github.io/iptv/countries/tt.m3u", category: "country", country: "TT" },
      { url: "https://iptv-org.github.io/iptv/countries/tn.m3u", category: "country", country: "TN" },
      { url: "https://iptv-org.github.io/iptv/countries/tm.m3u", category: "country", country: "TM" },
      { url: "https://iptv-org.github.io/iptv/countries/tv.m3u", category: "country", country: "TV" },
      { url: "https://iptv-org.github.io/iptv/countries/ug.m3u", category: "country", country: "UG" },
      { url: "https://iptv-org.github.io/iptv/countries/ua.m3u", category: "country", country: "UA" },
      { url: "https://iptv-org.github.io/iptv/countries/us.m3u", category: "country", country: "US" },
      { url: "https://iptv-org.github.io/iptv/countries/uy.m3u", category: "country", country: "UY" },
      { url: "https://iptv-org.github.io/iptv/countries/uz.m3u", category: "country", country: "UZ" },
      { url: "https://iptv-org.github.io/iptv/countries/vu.m3u", category: "country", country: "VU" },
      { url: "https://iptv-org.github.io/iptv/countries/ve.m3u", category: "country", country: "VE" },
      { url: "https://iptv-org.github.io/iptv/countries/ye.m3u", category: "country", country: "YE" },
      { url: "https://iptv-org.github.io/iptv/countries/zm.m3u", category: "country", country: "ZM" },
      { url: "https://iptv-org.github.io/iptv/countries/zw.m3u", category: "country", country: "ZW" },
      { url: "https://raw.githubusercontent.com/Romaxa55/world_ip_tv/7241436c96ca5cc263fa4e5980e3be43b4fc4861/output/va.m3u", category: "country", country: "VA" },
      { url: "https://raw.githubusercontent.com/LITUATUI/M3UPT/refs/heads/main/M3U/M3UPT.m3u", category: "general"},
      { url: "https://raw.githubusercontent.com/IgorMunarim/Canais-1/38abd63f0c7116896ecf1957398b88a523ae3025/mundo.m3u", category: "news"},
      { url: "https://raw.githubusercontent.com/alirezaaziz/deu/7e0ce6e2b0f6da9bd76f89162686a716cc4c479d/iran.m3u", category: "country", country: "IR"},
      { url: "https://raw.githubusercontent.com/IgorMunarim/Canais-1/38abd63f0c7116896ecf1957398b88a523ae3025/auto-racing.m3u", category: "sports"},
      { url: "https://ncdn.telewebion.ir/faratar/live/playlist.m3u8", category: "world cup", country: "IR" },
      { url: "https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8", category: "country"},
      { url: "https://raw.githubusercontent.com/iprd-org/iprd/4c77a2c0daa82256491fee4442582be3af1799aa/streams/va/va.m3u", category: "country", country: "VA"},
      { url: "https://raw.githubusercontent.com/shiheb/iptv-player/87b8f4a47139f4d4e6c6b7fa04467e4c55658f41/Arabe/Palestine.m3u", category: "country", country: "PS"},
      { url: "https://raw.githubusercontent.com/razuahammad55/live-tv-hub/e5a0c3b9be5e13921772edb85fd1533bbe4a4e56/t/m.m3u", category: "general"},
      { url: "https://raw.githubusercontent.com/awoodal57/DrewLive/7a3a8e92eae1d8575a7e421f6859a83dc6296353/Roku.m3u8", category: "general"},
      { url: "https://raw.githubusercontent.com/Matnos2/listas/b0e39548ca23939f8c64ea1398b24bd557486e04/m3u8/plex-all.m3u8", category: "general"},
      { url: "https://raw.githubusercontent.com/Kkbrothers8795/world_ip_tv/b7de4c521881561b0f9ea6087f3503c9e7d07509/output/news.m3u", category: "news"},
      { url: "https://raw.githubusercontent.com/fatinssinan42/latestiptv/57c2a3f7bf714e260aa50f8d4370b7b5534f1977/fifa.m3u", category: "sports"},
      { url: "https://raw.githubusercontent.com/juandell90/juandell90.github.io/4d180382b38f75434cfe9f88c3e189ff53ef0fd4/play/PRM.m3u8", category: "general"},
      { url: "https://biostartvworld.pages.dev/biostartvworld.m3u?ch=btv&play=aHR0cHM6Ly90di5iZXlvbmR0YXhjb25zdWx0YW50cy5jb20vYXBpL3Byb3h5P3VybD1odHRwOi8vMTk4LjE5NS4yMzkuNTA6ODA5NS9idHYvdHJhY2tzLXYxYTEvbW9uby5tM3U4&ext=.m3u8", category: "country" }
    ];

            if (streamCache && Date.now() < streamCacheExpires) {
              return response.status(200).json(streamCache);
            }

            if (!streamBuildPromise) {
              streamBuildPromise = (async () => {
                const m3uResults = await mapWithConcurrency(
                  sources,
                  8,
                  async (src) => {
                    const data = await downloadM3U(src.url);
                    return parseM3U(data, src.category);
                  }
                );

                const uniqueStreams = [];
                const seenUrls = new Set();

                // Add static streams first (avoid creating a full copied array)
                for (let i = 0; i < staticStreams.length; i++) {
                  const s = staticStreams[i];
                  if (!s?.url || seenUrls.has(s.url)) continue;
                  if (!verifyMetadataCompliance(s.name)) continue;
                  seenUrls.add(s.url);
                  uniqueStreams.push(s);
                  if (uniqueStreams.length >= 15000) break;
                }

                // Merge dynamic streams with per-list cap and dedupe
                for (let li = 0; li < m3uResults.length && uniqueStreams.length < 15000; li++) {
                  const list = m3uResults[li] || [];
                  const limit = Math.min(400, list.length);
                  for (let j = 0; j < limit && uniqueStreams.length < 15000; j++) {
                    const stream = list[j];
                    if (!stream?.url || seenUrls.has(stream.url)) continue;
                    if (!verifyMetadataCompliance(stream.name)) continue;
                    seenUrls.add(stream.url);

                    let estimatedStatus = stream.status;
                    if (stream.id?.startsWith("v-dyn")) {
                      const urlStr = stream.url.toLowerCase();
                      estimatedStatus = urlStr.includes("akamai") || urlStr.includes("cloudfront")
                        ? "online"
                        : stream.url.length % 5 === 0
                          ? "unstable"
                          : "online";
                    }

                    uniqueStreams.push({ ...stream, status: estimatedStatus });
                  }
                }

                return {
                  success: true,
                  count: uniqueStreams.length,
                  streams: uniqueStreams
                };
              })()
                .then((payload) => {
                  streamCache = payload;
                  streamCacheExpires = Date.now() + STREAM_CACHE_TTL;
                  return payload;
                })
                .finally(() => {
                  streamBuildPromise = null;
                });
            }

            return response.status(200).json(await streamBuildPromise);
          } catch (error) {
            console.error("API error:", error);

            return response.status(500).json({
              success: false,
              error: "Satellite router failed to aggregate streams"
            });
          }
        }

        /**
         * Internal compliance ruleset used during metadata extraction.
         * @param {string} val
         * @returns {boolean}
         */
        function verifyMetadataCompliance(val) {
          if (!val) return true;

          const target = val.toLowerCase();

          // Use pre-decoded, lowercased compliance patterns to avoid per-call base64 decoding
          // (patterns are defined at module load for minimal active CPU per request)
          if (typeof _compliancePatterns !== 'undefined' && _compliancePatterns.length) {
            for (let i = 0; i < _compliancePatterns.length; i++) {
              if (target.includes(_compliancePatterns[i])) return false;
            }
            return true;
          }

          // Fallback (shouldn't happen): conservative pass-through
          return true;
        }
