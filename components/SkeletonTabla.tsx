'use client';

const ANCHOS_CELDA = ['w-20', 'w-44', 'w-24', 'w-28', 'w-16', 'w-24', 'w-20', 'w-24'];

export function SkeletonFilasTabla({
  columnas = 5,
  filas = 8,
}: {
  columnas?: number;
  filas?: number;
}) {
  return (
    <>
      {Array.from({ length: filas }).map((_, filaIdx) => (
        <tr key={`skel-row-${filaIdx}`} className="animate-pulse">
          {Array.from({ length: columnas }).map((__, colIdx) => {
            const ancho = ANCHOS_CELDA[(filaIdx + colIdx) % ANCHOS_CELDA.length];
            return (
              <td key={`skel-cell-${filaIdx}-${colIdx}`} className="py-2.5 px-3">
                <div className={`h-3.5 ${ancho} max-w-full bg-slate-200 rounded-xs`} />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

export function SkeletonListaCompacta({ filas = 5 }: { filas?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: filas }).map((_, idx) => (
        <div
          key={`skel-list-${idx}`}
          className="border border-slate-100 rounded-xs px-2.5 py-2.5 animate-pulse space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="h-3.5 w-36 bg-slate-200 rounded-xs" />
            <div className="h-4 w-16 bg-slate-200 rounded-xs" />
          </div>
          <div className="h-2.5 w-28 bg-slate-100 rounded-xs" />
        </div>
      ))}
    </div>
  );
}
