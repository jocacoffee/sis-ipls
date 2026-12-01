import { useEffect } from 'react';

/**
 * Acessibilidade das janelas sobrepostas (modais), num só lugar.
 *
 * Qualquer elemento com role="dialog" que aparecer na tela passa a:
 *  - receber um nome acessível (o primeiro título h1–h4 dentro dele), se não tiver;
 *  - receber o foco (primeiro campo/botão), para o leitor de tela anunciar a janela;
 *  - prender o Tab dentro da janela enquanto ela estiver aberta;
 *  - fechar com Esc (aciona o botão marcado com data-dialog-close, ou o botão "Fechar"/"Cancelar"/X);
 *  - devolver o foco ao elemento que abriu a janela, quando ela fecha.
 */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const visible = (el: Element) => {
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

function topDialog(): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')].filter(visible);
  return all[all.length - 1] || null;
}

function closeButton(d: HTMLElement): HTMLElement | null {
  const marked = d.querySelector<HTMLElement>('[data-dialog-close]');
  if (marked) return marked;
  const buttons = [...d.querySelectorAll<HTMLElement>('button')].filter(visible);
  return (
    buttons.find(b => /^(fechar|close)/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || '')) ||
    buttons.find(b => b.querySelector('svg.lucide-x') && !(b.textContent || '').trim()) ||
    buttons.find(b => /^(fechar|cancelar)$/i.test((b.textContent || '').trim())) ||
    null
  );
}

function prepare(d: HTMLElement) {
  if (d.dataset.a11yReady) return;
  d.dataset.a11yReady = '1';
  if (!d.getAttribute('aria-modal')) d.setAttribute('aria-modal', 'true');
  if (!d.getAttribute('aria-label') && !d.getAttribute('aria-labelledby')) {
    const h = d.querySelector<HTMLElement>('h1, h2, h3, h4');
    if (h) {
      if (!h.id) h.id = `dlg-title-${Math.random().toString(36).slice(2, 8)}`;
      d.setAttribute('aria-labelledby', h.id);
    }
  }
  const x = closeButton(d);
  if (x && !x.getAttribute('aria-label') && !(x.textContent || '').trim()) x.setAttribute('aria-label', 'Fechar');
  (d as any).__returnFocus = document.activeElement;
  // Foco no primeiro elemento útil (pula o botão de fechar, se houver outro)
  requestAnimationFrame(() => {
    const items = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
    const first = items.find(i => i !== x) || items[0];
    if (first) first.focus();
    else {
      d.setAttribute('tabindex', '-1');
      d.focus();
    }
  });
}

export const DialogA11yManager: React.FC = () => {
  useEffect(() => {
    const open = new Set<HTMLElement>();
    const scan = () => {
      const now = new Set([...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')]);
      now.forEach(d => {
        if (!open.has(d)) {
          open.add(d);
          prepare(d);
        }
      });
      open.forEach(d => {
        if (!now.has(d) || !d.isConnected) {
          open.delete(d);
          const back = (d as any).__returnFocus as HTMLElement | undefined;
          if (back && back.isConnected) back.focus();
        }
      });
    };
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    scan();

    const onKey = (e: KeyboardEvent) => {
      const d = topDialog();
      if (!d) return;
      if (e.key === 'Escape') {
        const x = closeButton(d);
        if (x) {
          e.preventDefault();
          x.click();
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = d.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      mo.disconnect();
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return null;
};
