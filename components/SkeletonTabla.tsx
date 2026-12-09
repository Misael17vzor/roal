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
              <td key={`skel-cell-${filaIdx}-${colIdx}`} className="py-3.5 px-4">
                <div className={`h-3.5 ${ancho} max-w-full bg-neutral-200/80 rounded-md`} />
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
    <div className="space-y-2.5">
      {Array.from({ length: filas }).map((_, idx) => (
        <div
          key={`skel-list-${idx}`}
          className="border border-neutral-100 bg-[#FEFEFE] rounded-xl px-3.5 py-3 animate-pulse space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="h-3.5 w-36 bg-neutral-200/80 rounded-md" />
            <div className="h-4 w-16 bg-neutral-200/80 rounded-full" />
          </div>
          <div className="h-2.5 w-28 bg-neutral-100 rounded-md" />
        </div>
      ))}
    </div>
  );
}
