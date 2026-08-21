"use client";

import { BaseEdge, type EdgeProps } from "@xyflow/react";

export interface FamilyBusEdgeData extends Record<string, unknown> {
  points?: { x: number; y: number }[];
}

/**
 * وصلة orthogonal محلية للأسرة. الـlayout يمرر trunk وbus الخاصين بالوالد
 * وحده؛ لا تعتمد هذه الوصلة على router عام أو على صف الجيل.
 */
export function FamilyBusEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps) {
  const supplied = (data as FamilyBusEdgeData | undefined)?.points ?? [];
  const points = [{ x: sourceX, y: sourceY }, ...supplied.slice(1, -1), { x: targetX, y: targetY }];
  const path = points.reduce((result, point, index) => `${result}${index ? " L" : "M"}${point.x},${point.y}`, "");
  return <BaseEdge id={id} path={path} />;
}
