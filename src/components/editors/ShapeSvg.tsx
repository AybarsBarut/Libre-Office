import React from "react";

export interface ShapeItemDef {
  type: string;
  label: string;
  category: "Lines & Arrows" | "Connectors" | "Basic Shapes" | "Block Arrows" | "Symbols & Callouts";
}

export const SHAPE_CATALOG: ShapeItemDef[] = [
  { type: "line", label: "Line", category: "Lines & Arrows" },
  { type: "arrow", label: "Arrow", category: "Lines & Arrows" },
  { type: "double_arrow", label: "Double Arrow", category: "Lines & Arrows" },
  { type: "connector_elbow", label: "Elbow Connector", category: "Connectors" },
  { type: "connector_curved", label: "Curved Connector", category: "Connectors" },
  { type: "rect", label: "Rectangle", category: "Basic Shapes" },
  { type: "round_rect", label: "Rounded Rect", category: "Basic Shapes" },
  { type: "ellipse", label: "Ellipse / Circle", category: "Basic Shapes" },
  { type: "triangle", label: "Triangle", category: "Basic Shapes" },
  { type: "diamond", label: "Diamond", category: "Basic Shapes" },
  { type: "pentagon", label: "Pentagon", category: "Basic Shapes" },
  { type: "hexagon", label: "Hexagon", category: "Basic Shapes" },
  { type: "octagon", label: "Octagon", category: "Basic Shapes" },
  { type: "parallelogram", label: "Parallelogram", category: "Basic Shapes" },
  { type: "cylinder", label: "Cylinder", category: "Basic Shapes" },
  { type: "cross", label: "Cross", category: "Basic Shapes" },
  { type: "right_arrow", label: "Right Arrow", category: "Block Arrows" },
  { type: "left_arrow", label: "Left Arrow", category: "Block Arrows" },
  { type: "up_arrow", label: "Up Arrow", category: "Block Arrows" },
  { type: "down_arrow", label: "Down Arrow", category: "Block Arrows" },
  { type: "chevron", label: "Chevron", category: "Block Arrows" },
  { type: "star", label: "5-Point Star", category: "Symbols & Callouts" },
  { type: "cloud", label: "Cloud", category: "Symbols & Callouts" },
  { type: "callout", label: "Callout", category: "Symbols & Callouts" },
  { type: "lightning", label: "Lightning", category: "Symbols & Callouts" },
  { type: "braces", label: "Braces", category: "Symbols & Callouts" },
];

export const ShapeSvg: React.FC<{
  shapeType: string;
  fillColor?: string | null;
  strokeColor?: string | null;
  strokeWidthPt?: number | null;
  strokeDash?: string | null;
  className?: string;
}> = ({
  shapeType,
  fillColor = "rgba(0, 113, 227, 0.14)",
  strokeColor = "#0071e3",
  strokeWidthPt = 1.75,
  strokeDash,
  className = "h-full w-full",
}) => {
  const fill = fillColor ?? "rgba(0, 113, 227, 0.14)";
  const stroke = strokeColor ?? "#0071e3";
  const sw = strokeWidthPt ?? 1.75;
  const dashArray =
    strokeDash === "dashed" ? "6,4" : strokeDash === "dotted" ? "2,3" : undefined;

  const markerId = `arr-${shapeType}-${stroke.replace(/[^a-zA-Z0-9]/g, "")}`;

  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={className}>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill={stroke} />
        </marker>
      </defs>
      {(() => {
        const st = shapeType.toLowerCase();
        const common = {
          fill,
          stroke,
          strokeWidth: sw,
          strokeDasharray: dashArray,
          vectorEffect: "non-scaling-stroke" as const,
        };
        if (st === "line") {
          return <line x1={4} y1={50} x2={96} y2={50} stroke={stroke} strokeWidth={sw} strokeDasharray={dashArray} vectorEffect="non-scaling-stroke" />;
        }
        if (st === "arrow" || st === "single_arrow") {
          return <line x1={4} y1={50} x2={92} y2={50} stroke={stroke} strokeWidth={sw} strokeDasharray={dashArray} markerEnd={`url(#${markerId})`} vectorEffect="non-scaling-stroke" />;
        }
        if (st === "double_arrow") {
          return <line x1={8} y1={50} x2={92} y2={50} stroke={stroke} strokeWidth={sw} strokeDasharray={dashArray} markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`} vectorEffect="non-scaling-stroke" />;
        }
        if (st === "connector_elbow") {
          return <path d="M 5 20 L 50 20 L 50 80 L 95 80" fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dashArray} markerEnd={`url(#${markerId})`} vectorEffect="non-scaling-stroke" />;
        }
        if (st === "connector_curved") {
          return <path d="M 5 20 C 55 20, 45 80, 95 80" fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dashArray} markerEnd={`url(#${markerId})`} vectorEffect="non-scaling-stroke" />;
        }
        if (st === "ellipse" || st === "circle") {
          return <ellipse cx={50} cy={50} rx={47} ry={47} {...common} />;
        }
        if (st === "round_rect" || st === "roundrect") {
          return <rect x={3} y={3} width={94} height={94} rx={14} ry={14} {...common} />;
        }
        if (st === "triangle") {
          return <polygon points="50,4 96,96 4,96" {...common} />;
        }
        if (st === "diamond") {
          return <polygon points="50,3 97,50 50,97 3,50" {...common} />;
        }
        if (st === "pentagon") {
          return <polygon points="50,4 96,38 78,95 22,95 4,38" {...common} />;
        }
        if (st === "hexagon") {
          return <polygon points="25,5 75,5 97,50 75,95 25,95 3,50" {...common} />;
        }
        if (st === "octagon") {
          return <polygon points="30,4 70,4 96,30 96,70 70,96 30,96 4,70 4,30" {...common} />;
        }
        if (st === "parallelogram") {
          return <polygon points="22,6 96,6 78,94 4,94" {...common} />;
        }
        if (st === "cylinder") {
          return (
            <g {...common}>
              <path d="M 8 18 L 8 82 A 42 12 0 0 0 92 82 L 92 18 Z" />
              <ellipse cx={50} cy={18} rx={42} ry={12} />
            </g>
          );
        }
        if (st === "cross") {
          return <polygon points="35,4 65,4 65,35 96,35 96,65 65,65 65,96 35,96 35,65 4,65 4,35 35,35" {...common} />;
        }
        if (st === "right_arrow" || st === "rightarrow") {
          return <polygon points="4,30 62,30 62,10 96,50 62,90 62,70 4,70" {...common} />;
        }
        if (st === "left_arrow" || st === "leftarrow") {
          return <polygon points="96,30 38,30 38,10 4,50 38,90 38,70 96,70" {...common} />;
        }
        if (st === "up_arrow" || st === "uparrow") {
          return <polygon points="30,96 30,38 10,38 50,4 90,38 70,38 70,96" {...common} />;
        }
        if (st === "down_arrow" || st === "downarrow") {
          return <polygon points="30,4 30,62 10,62 50,96 90,62 70,62 70,4" {...common} />;
        }
        if (st === "chevron") {
          return <polygon points="6,12 72,12 96,50 72,88 6,88 30,50" {...common} />;
        }
        if (st === "star" || st === "star5") {
          return <polygon points="50,4 63,36 97,36 70,58 80,94 50,73 20,94 30,58 3,36 37,36" {...common} />;
        }
        if (st === "cloud") {
          return <path d="M 25 82 C 12 82 5 72 8 60 C 5 46 16 35 28 36 C 34 18 56 14 68 28 C 82 25 94 38 92 53 C 97 66 88 82 74 82 Z" {...common} />;
        }
        if (st === "callout" || st === "wedgeroundrectcallout") {
          return <path d="M 6 12 Q 6 6 12 6 L 88 6 Q 94 6 94 12 L 94 66 Q 94 72 88 72 L 42 72 L 22 94 L 28 72 L 12 72 Q 6 72 6 66 Z" {...common} />;
        }
        if (st === "lightning") {
          return <polygon points="55,4 18,54 46,54 38,96 82,42 54,42" {...common} />;
        }
        if (st === "braces") {
          return <path d="M 32 8 C 18 8 22 44 10 50 C 22 56 18 92 32 92 M 68 8 C 82 8 78 44 90 50 C 78 56 82 92 68 92" fill="none" stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />;
        }
        return <rect x={3} y={3} width={94} height={94} {...common} />;
      })()}
    </svg>
  );
};
