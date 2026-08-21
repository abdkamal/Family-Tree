"use client";

import { BaseEdge, type EdgeProps } from "@xyflow/react";

export interface FamilyBusEdgeData extends Record<string, unknown> {
  paths?: { x: number; y: number }[][];
}

/**
 * وصلة orthogonal محلية للأسرة. الـlayout يمرر trunk وbus الخاصين بالوالد
 * وحده؛ لا تعتمد هذه الوصلة على router عام أو على صف الجيل.
 */
export function FamilyBusEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps) {
  const supplied = (data as FamilyBusEdgeData | undefined)?.paths;
  const paths = supplied?.length ? supplied : [[{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }]];
  const path = paths.map(points => points.reduce((result, point, index) => `${result}${index ? " L" : "M"}${point.x},${point.y}`, "")).join(" ");
  // تُمرَّر هذه القيم inline لأن CSS الافتراضي لـ React Flow يفرض 1px بعد
  // stylesheet التطبيق؛ ومع تصغير الشجرة كان ذلك يجعل الوصلات تتلاشى بصريًا.
  return <BaseEdge id={id} path={path} style={{ stroke: "var(--edge)", strokeWidth: 2.25, vectorEffect: "non-scaling-stroke" }} />;
}
