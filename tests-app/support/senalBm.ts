import * as fs from 'fs';

/**
 * Pasos que el TC hace en Business Manager a mitad de un caso de app ("Negocio publica en Page
 * Designer un cambio…"). El spec no puede conducir BM —pide aprobar el ingreso en el teléfono—, así
 * que el intercambio es por archivos, igual que el OTP: el spec deja
 * `.qa/run/senales/<nombre>.pedido` con lo que hace falta y espera `.qa/run/senales/<nombre>.ok`,
 * que el agente crea cuando el cambio está publicado (y la caché invalidada).
 */
const DIR = '.qa/run/senales';
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function esperarSenalBm(nombre: string, que: string, maxMs = 20 * 60000): Promise<string> {
  // En un pipeline no hay nadie que haga el paso en BM: se falla de inmediato en vez de esperar.
  if (process.env.QA_EN_CI || process.env.CI) {
    throw new Error(`PRECONDICION_NO_DISPONIBLE: el paso de Business Manager "${que}" requiere a una persona; no se puede en CI`);
  }
  fs.mkdirSync(DIR, { recursive: true });
  const ok = `${DIR}/${nombre}.ok`;
  fs.rmSync(ok, { force: true });
  fs.writeFileSync(`${DIR}/${nombre}.pedido`, JSON.stringify({ nombre, que, desde: new Date().toISOString() }));
  for (let t = 0; t < maxMs; t += 3000) {
    if (fs.existsSync(ok)) {
      const nota = fs.readFileSync(ok, 'utf-8').trim();
      fs.rmSync(ok, { force: true });
      fs.rmSync(`${DIR}/${nombre}.pedido`, { force: true });
      return nota;
    }
    await dormir(3000);
  }
  throw new Error(`PRECONDICION_NO_DISPONIBLE: el paso de Business Manager "${que}" no se completó en ${Math.round(maxMs / 60000)} min`);
}

/** Espera hasta una hora local (ISO) sin ocupar el dispositivo. */
export async function esperarHasta(iso: string): Promise<void> {
  const fin = new Date(iso).getTime();
  while (Date.now() < fin) await dormir(Math.min(15000, fin - Date.now()));
}
