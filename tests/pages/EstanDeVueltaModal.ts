import { Locator, Page } from '@playwright/test';

/**
 * Drawer/modal «Están de vuelta» del carro (B2C-46): productos no disponibles que recuperaron stock.
 * El botón «Entendido» trae data-testid=sf-restock-confirm (2026-12-10); el contenedor se toma como el
 * ancestro más cercano del botón que también contiene el título.
 */
export class EstanDeVueltaModal {
  constructor(private readonly page: Page) {}

  get botonEntendido(): Locator {
    return this.page.getByTestId('sf-restock-confirm');
  }

  get root(): Locator {
    return this.botonEntendido.locator("xpath=ancestor::*[.//*[contains(normalize-space(.), 'de vuelta')]][1]");
  }

  /** Cualquier rastro del modal en la página, para afirmar que NO está. */
  get rastro(): Locator {
    return this.page.getByText(/est[áa]n de vuelta|volvieron a estar disponibles/i).locator('visible=true');
  }

  get titulo(): Locator {
    return this.root.getByText(/^\s*est[áa]n de vuelta\s*$/i).first();
  }

  get subtitulo(): Locator {
    return this.root.getByText(/volvieron a estar disponibles/i).first();
  }

  get botonCerrar(): Locator {
    return this.root.getByRole('button', { name: /cerrar|close/i }).first();
  }

  /** Fila de un producto recuperado, por su nombre. */
  item(nombre: string): Locator {
    return this.root.locator('li, [role="listitem"], div').filter({ hasText: nombre }).filter({ hasNotText: /volvieron a estar disponibles/i }).last();
  }

  /** Espera a que el modal termine de entrar (se re-renderiza mientras desliza). */
  async esperarAbierto(timeout = 20000): Promise<boolean> {
    const ok = await this.botonEntendido.waitFor({ state: 'visible', timeout }).then(() => true, () => false);
    if (ok) await this.page.waitForTimeout(1200);
    return ok;
  }

  async entendido(): Promise<void> {
    for (let i = 0; i < 3 && (await this.botonEntendido.isVisible().catch(() => false)); i++) {
      await this.botonEntendido.click({ force: true, timeout: 5000 }).catch(() => {});
      await this.botonEntendido.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
  }
}
