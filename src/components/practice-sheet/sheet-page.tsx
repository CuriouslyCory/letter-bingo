import { type SheetPageLayout } from "~/lib/handwriting/layout";

/** One printable page. Coordinates are in mm; on paper the SVG prints at its true size. */
export function SheetPage({ page }: { page: SheetPageLayout }) {
  return (
    <div className="sheet-page w-full max-w-[8.5in] bg-white shadow-[0_1px_3px_rgba(0,0,0,.12),0_6px_24px_rgba(0,0,0,.08)] print:max-w-none print:break-after-page print:shadow-none print:last:break-after-auto">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${page.width} ${page.height}`}
        width={`${page.width}mm`}
        height={`${page.height}mm`}
        className="block h-auto w-full"
      >
        {page.elements.map((e, i) => {
          switch (e.kind) {
            case "line":
              return (
                <line
                  key={i}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  stroke={e.stroke}
                  strokeWidth={e.width}
                  strokeDasharray={e.dash}
                />
              );
            case "text":
              return (
                <text
                  key={i}
                  x={e.x}
                  y={e.y}
                  fontFamily={e.family}
                  fontSize={e.size}
                  fill={e.fill}
                  textAnchor={e.anchor}
                  textLength={e.textLength}
                  lengthAdjust={e.textLength ? "spacingAndGlyphs" : undefined}
                  stroke={e.stroke}
                  strokeWidth={e.strokeWidth}
                  strokeDasharray={e.dash}
                >
                  {e.text}
                </text>
              );
            case "path":
              return (
                <path
                  key={i}
                  d={e.d}
                  fill="none"
                  stroke={e.stroke}
                  strokeWidth={e.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={e.dash}
                />
              );
            case "dot":
              return <circle key={i} cx={e.cx} cy={e.cy} r={e.r} fill={e.fill} />;
          }
        })}
      </svg>
    </div>
  );
}
