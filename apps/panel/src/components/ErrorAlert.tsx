import { useState, type ReactNode } from 'react';

/** Mensaje de error desplegable — compacto por defecto. */
export function ErrorAlert({ error, children }: { error?: string | null; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!error) return null;
  return (
    <div className="error-msg" style={{ cursor: 'pointer' }} onClick={() => setOpen(!open)}>
      <b>{open ? '▾' : '▸'} Error:</b> {open ? error : 'clic para ver detalle'}
      {children}
    </div>
  );
}
