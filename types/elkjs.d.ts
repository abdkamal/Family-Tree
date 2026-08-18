// تصريح أنواع لمسار elkjs المجمّع (bundled) المستخدم في المتصفح.
declare module "elkjs/lib/elk.bundled.js" {
  export interface ElkExtendedEdge {
    id: string;
    sources: string[];
    targets: string[];
  }
  export interface ElkNode {
    id: string;
    width?: number;
    height?: number;
    x?: number;
    y?: number;
    children?: ElkNode[];
    edges?: ElkExtendedEdge[];
    layoutOptions?: Record<string, string>;
  }
  export default class ELK {
    constructor(options?: unknown);
    layout(graph: ElkNode): Promise<ElkNode>;
  }
}
