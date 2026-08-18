import { handle, ok, requireUser } from "@/lib/api";
import { buildTree } from "@/lib/tree-service";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    await requireUser();
    const tree = await buildTree();
    return ok(tree);
  });
}
