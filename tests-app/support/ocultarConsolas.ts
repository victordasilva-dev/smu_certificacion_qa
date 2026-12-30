import { syncBuiltinESMExports } from 'module';

// El objeto real del módulo (no el namespace ESM, que es de solo lectura). Node ≥ 22.3.
const cp: any = (process as any).getBuiltinModule?.('child_process') ?? require('child_process');

/**
 * En Windows, cada `adb` / `mobilecli` que lanza Node sin `windowsHide` abre una consola que
 * parpadea y le roba el foco al teclado de quien está trabajando mientras corre un caso de app.
 * El driver de mobilewright (`@mobilewright/driver-mobilecli`: `agent status`, `devices`, el
 * `server start`) no pasa esa opción, y no se puede tocar `node_modules`. Este módulo, importado
 * como efecto al inicio de `configApp.ts`, hace que `windowsHide: true` sea el valor por defecto de
 * todo `child_process` del proceso (runner y workers). Quien pase `windowsHide: false` explícito
 * lo conserva. En macOS y Linux no hace nada.
 *
 * `syncBuiltinESMExports()` propaga el cambio a los `import { spawn } from 'node:child_process'`
 * de los módulos ESM ya cargados (sus bindings son vivos).
 */
const MARCA = Symbol.for('qa.ocultarConsolas');

function conOcultar(args: unknown[], posOpciones: number): unknown[] {
  const a = [...args];
  // spawn/execFile admiten (cmd, opts) o (cmd, args, opts): si en posOpciones-1 no hay un array, las opciones van antes.
  let i = posOpciones;
  if (posOpciones === 2 && !Array.isArray(a[1])) i = 1;
  const o = a[i];
  if (typeof o === 'function' || o === undefined || o === null) a.splice(i, 0, { windowsHide: true });
  else if (typeof o === 'object' && !('windowsHide' in (o as object))) a[i] = { ...(o as object), windowsHide: true };
  return a;
}

if (process.platform === 'win32' && !cp[MARCA]) {
  const m = cp;
  const envolver = (nombre: string, posOpciones: number) => {
    const original = m[nombre];
    if (typeof original !== 'function') return;
    m[nombre] = function (this: unknown, ...args: unknown[]) {
      return original.apply(this, conOcultar(args, posOpciones));
    };
  };
  // (cmd, args?, opts?)
  envolver('spawn', 2);
  envolver('spawnSync', 2);
  envolver('execFile', 2);
  envolver('execFileSync', 2);
  // (cmd, opts?)
  envolver('exec', 1);
  envolver('execSync', 1);
  m[MARCA] = true;
  syncBuiltinESMExports();
}

export {};
