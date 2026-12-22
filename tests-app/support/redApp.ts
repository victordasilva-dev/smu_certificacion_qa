import * as disp from './dispositivo';

/**
 * Corte de red del dispositivo para simular que una request de la app falla
 * ({HERRAMIENTA_PROXY_APP} de B2C-148: modo avión del emulador por adb). Solo Android: en iOS lanza
 * `SoloAndroidError` (el equivalente sería un proxy como Charles/Proxyman en la Mac).
 */
export async function cortarRed(): Promise<void> {
  disp.adbSoloAndroid('cmd connectivity airplane-mode enable');
  await disp.pausaMs(2500);
}

/** Restaura la red y espera a que el dispositivo vuelva a tener conexión. */
export async function restaurarRed(): Promise<void> {
  if (disp.esIos()) return;
  disp.adbShell('cmd connectivity airplane-mode disable');
  for (let i = 0; i < 20; i++) {
    await disp.pausaMs(1500);
    const s = disp.adbShell('dumpsys connectivity | grep -m1 "Active default network"').trim();
    if (/network: \d+/i.test(s) || /Active default network: \d+/.test(s)) return;
  }
}
