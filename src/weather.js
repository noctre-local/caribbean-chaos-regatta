// Météo réelle de Trinidad via Open-Meteo (API gratuite, sans clé).
import { TRINIDAD, clamp } from './config.js';

export function weatherLabel(code) {
  if (code === 0) return 'Ciel dégagé';
  if (code <= 2) return 'Peu nuageux';
  if (code === 3) return 'Couvert';
  if (code === 45 || code === 48) return 'Brumes tropicales';
  if (code >= 51 && code <= 55) return 'Bruine';
  if (code >= 61 && code <= 65) return 'Pluie';
  if (code >= 80 && code <= 82) return 'Averses';
  if (code >= 95) return 'Orage électrique';
  return 'Variable';
}

export async function fetchWeather() {
  const url = 'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${TRINIDAD.lat}&longitude=${TRINIDAD.lon}` +
    '&current=temperature_2m,wind_speed_10m,weather_code,precipitation' +
    '&timezone=America%2FPort_of_Spain';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
    const data = await res.json();
    const c = data.current || {};
    return {
      temp: typeof c.temperature_2m === 'number' ? c.temperature_2m : null,
      windKmh: typeof c.wind_speed_10m === 'number' ? c.wind_speed_10m : 18,
      code: typeof c.weather_code === 'number' ? c.weather_code : 0,
      precip: typeof c.precipitation === 'number' ? c.precipitation : 0
    };
  } finally {
    clearTimeout(timeout);
  }
}

// Intensité de pluie 0..1 déduite du code météo.
function rainFromCode(w) {
  if (!w) return 0;
  if (w.code >= 95) return 1;
  if (w.code >= 80) return 0.8;
  if (w.code >= 61) return 0.6;
  if (w.code >= 51) return 0.3;
  if (w.precip > 0) return 0.4;
  return 0;
}

// Transforme le choix d'ambiance (+ météo réelle) en paramètres de scène.
// sky: 'golden' | 'storm' | 'day' | 'rain'
export function effectiveSky(mode, weather) {
  const windAmp = weather ? clamp(0.65 + weather.windKmh / 80, 0.65, 1.5) : 0.9;
  if (mode === 'storm') return { sky: 'storm', rain: 1, waveAmp: windAmp * 1.35, lightning: true };
  if (mode === 'golden') return { sky: 'golden', rain: 0, waveAmp: windAmp, lightning: false };
  // Mode réel (défaut)
  if (!weather) return { sky: 'golden', rain: 0, waveAmp: 0.9, lightning: false };
  const rain = rainFromCode(weather);
  if (weather.code >= 95) return { sky: 'storm', rain, waveAmp: windAmp * 1.3, lightning: true };
  if (rain > 0) return { sky: 'rain', rain, waveAmp: windAmp, lightning: false };
  return { sky: 'day', rain: 0, waveAmp: windAmp, lightning: false };
}

export function weatherBadgeText(weather) {
  if (!weather) return '🌦 Météo Trinidad : indisponible (mode par défaut)';
  const temp = weather.temp !== null ? `${Math.round(weather.temp)}°C · ` : '';
  return `🌦 Trinidad : ${temp}vent ${Math.round(weather.windKmh)} km/h · ${weatherLabel(weather.code)}`;
}
