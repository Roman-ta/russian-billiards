import type { CapacitorConfig } from '@capacitor/cli';

// appId нельзя поменять после первой публикации в Google Play — решить до релиза
const config: CapacitorConfig = {
  appId: 'com.romanta.russianbilliards',
  appName: 'Русский бильярд',
  webDir: 'dist'
};

export default config;
